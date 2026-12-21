/**
 * Acesso ao painel por fora do computador (rede privada, PAINEL_TAILSCALE_IP): senha de verdade.
 *
 * Estar na rede privada, ter o Host certo ou a Origin certa NÃO prova quem é você: qualquer aparelho ou programa da sua
 * rede privada chegaria. Por isso todo pedido que entra pelo endereço da rede privada exige uma senha:
 *  - uma página /entrar pede a senha uma vez e dá um cookie de sessão (HttpOnly, SameSite=Strict, 12 h);
 *  - quem usa script pode mandar "Authorization: Bearer <senha>" em cada pedido;
 *  - erros de senha são limitados (5 erros por origem em 15 minutos bloqueiam essa origem por 15 minutos);
 *  - sem senha configurada o painel NÃO abre o endereço da rede privada (falha fechada).
 * Pedido pelo 127.0.0.1 (este computador) segue como sempre, sem senha. Pedido local que traga cabeçalho de
 * intermediário (X-Forwarded-For, Forwarded, Tailscale-User-Login...) é tratado como remoto: um proxy que repassa
 * a rede privada para o 127.0.0.1 não pode furar a senha.
 *
 * A senha vem de PAINEL_SENHA_REDE ou do arquivo local/painel/senha-rede.txt (criado sozinho na primeira vez, com uma
 * senha aleatória; fora do git). Mínimo de 12 caracteres. O cookie é derivado da senha: trocar a senha encerra as sessões.
 */
import { createHmac, createHash, timingSafeEqual, randomBytes, scryptSync } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'

export const MIN_SENHA = 12
export const SESSAO_MS = 12 * 3_600_000
export const NOME_COOKIE = 'painel_sessao'
const MAX_ERROS = 5
const JANELA_MS = 15 * 60_000
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const CABECALHOS_DE_PROXY = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'forwarded', 'via', 'tailscale-user-login', 'tailscale-user-name']

/** O pedido veio de fora deste computador (ou de um intermediário)? */
export function ehRemoto(req) {
  const local = req.socket?.localAddress
  if (!LOOPBACK.has(local)) return true                       // entrou pelo endereço da rede privada
  if (!LOOPBACK.has(req.socket?.remoteAddress)) return true   // por garantia: de quem chegou
  return CABECALHOS_DE_PROXY.some((c) => req.headers?.[c] !== undefined)
}

const igual = (a, b) => timingSafeEqual(createHash('sha256').update(String(a)).digest(), createHash('sha256').update(String(b)).digest())

/** Acha a senha: ambiente, ou arquivo (criando com uma senha aleatória se não existir). Devolve { senha } ou { erro }. */
export function carregarSenha({ env = process.env, arquivo }) {
  const doEnv = String(env.PAINEL_SENHA_REDE || '').trim()
  if (doEnv) return doEnv.length >= MIN_SENHA ? { senha: doEnv, origem: 'ambiente' } : { erro: `PAINEL_SENHA_REDE tem menos de ${MIN_SENHA} caracteres` }
  try {
    if (existsSync(arquivo)) {
      const s = readFileSync(arquivo, 'utf8').trim()
      return s.length >= MIN_SENHA ? { senha: s, origem: arquivo } : { erro: `a senha em ${arquivo} tem menos de ${MIN_SENHA} caracteres (apague o arquivo para gerar outra)` }
    }
    mkdirSync(dirname(arquivo), { recursive: true })
    const nova = randomBytes(24).toString('base64url')
    writeFileSync(arquivo, nova + '\n', { mode: 0o600, flag: 'wx' })
    return { senha: nova, origem: arquivo, criada: true }
  } catch (e) { return { erro: `não consegui ler ou criar a senha: ${e.message}` } }
}

export function criarAcesso(senha, { agora = () => Date.now() } = {}) {
  if (typeof senha !== 'string' || senha.length < MIN_SENHA) throw new Error('senha curta demais')
  // scrypt (lento de propósito): quem pegar um cookie não consegue testar senhas fora do painel em alta velocidade.
  const chave = scryptSync(senha, 'painel-sessao-v1', 32)
  const assinar = (exp) => createHmac('sha256', chave).update(String(exp)).digest('base64url')
  const erros = new Map() // origem -> { n, desde, ate }

  const bloqueio = (origem) => {
    const e = erros.get(origem)
    if (!e) return 0
    if (e.ate && agora() < e.ate) return Math.ceil((e.ate - agora()) / 1000)
    if (agora() - e.desde > JANELA_MS) erros.delete(origem)
    return 0
  }
  const cookieDe = (cabecalho) => {
    for (const parte of String(cabecalho || '').split(';')) {
      const i = parte.indexOf('=')
      if (i > 0 && parte.slice(0, i).trim() === NOME_COOKIE) return parte.slice(i + 1).trim()
    }
    return ''
  }
  /** Confere a senha digitada e conta o erro (vale para o formulário e para o Bearer: sem tentativas ilimitadas). */
  const conferir = (origem, digitada) => {
    if (bloqueio(origem)) return false
    if (igual(digitada, senha)) { erros.delete(origem); return true }
    const e = erros.get(origem) || { n: 0, desde: agora(), ate: 0 }
    if (agora() - e.desde > JANELA_MS) { e.n = 0; e.desde = agora() }
    e.n++
    if (e.n >= MAX_ERROS) e.ate = agora() + JANELA_MS
    erros.set(origem, e)
    if (erros.size > 500) for (const [k, v] of erros) if (!v.ate && agora() - v.desde > JANELA_MS) erros.delete(k)
    return false
  }
  return {
    /** Segundos de bloqueio restantes para esta origem (0 = livre). */
    bloqueadoPor: bloqueio,
    entrar: conferir,
    novaSessao() {
      const exp = agora() + SESSAO_MS
      return { valor: `${exp}.${assinar(exp)}`, maxAge: Math.floor(SESSAO_MS / 1000) }
    },
    /** O pedido traz um cookie de sessão válido ou "Authorization: Bearer <senha>"? */
    autorizado(headers = {}, origem = '') {
      const bearer = /^Bearer (.+)$/i.exec(String(headers.authorization || ''))
      if (bearer) return conferir(origem, bearer[1].trim())
      const c = cookieDe(headers.cookie)
      const m = /^(\d{10,15})\.([\w-]{43})$/.exec(c)
      if (!m || Number(m[1]) < agora()) return false
      return igual(m[2], assinar(m[1]))
    },
  }
}

export const cabecalhoCookie = (valor, maxAge) => `${NOME_COOKIE}=${valor}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`
export const cabecalhoCookieLimpo = () => `${NOME_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** Página de entrada: sem script, com o seu próprio estilo. */
export function paginaEntrar({ erro = '', volta = '/novo', espera = 0 } = {}) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Entrar no PainelRobô</title>
<style>body{font:16px system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#101418;color:#eef2f6}main{width:min(92vw,360px)}h1{font-size:20px;margin:0 0 6px}p{color:#aab4bf;margin:0 0 16px;font-size:14px}input,button{width:100%;box-sizing:border-box;font:inherit;padding:12px;border-radius:8px;border:1px solid #3a4652}input{background:#1a2128;color:inherit;margin-bottom:10px}button{background:#2f7dd1;color:#fff;border-color:#2f7dd1;cursor:pointer}.erro{color:#ff9b9b;margin:0 0 10px}</style></head>
<body><main><h1>PainelRobô</h1><p>Este endereço é de fora do computador do painel. Digite a senha de acesso remoto.</p>${erro ? `<p class="erro" role="alert">${esc(erro)}</p>` : ''}
<form method="post" action="/entrar" autocomplete="off"><input type="hidden" name="volta" value="${esc(volta)}"><input type="password" name="senha" aria-label="Senha" required autofocus${espera ? ' disabled' : ''}><button${espera ? ' disabled' : ''}>Entrar</button></form></main></body></html>`
}

/** Só caminhos do próprio painel (nada de endereço de fora) voltam depois do login. */
export const voltaSegura = (v) => (/^\/[\w\/.-]{0,80}$/.test(String(v || '')) && !String(v).startsWith('//') ? String(v) : '/novo')

/** Caminhos públicos de fora (conteúdo estático e sem dados): o app instalável precisa deles antes de entrar. */
export const caminhoLivre = (rota) => rota === '/app.webmanifest' || rota === '/sw.js' || rota === '/favicon.ico' || rota.startsWith('/app/icones/')
