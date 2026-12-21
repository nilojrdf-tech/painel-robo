#!/usr/bin/env node
/*
 * PainelRobô: o painel de vários projetos (lista no projetos.json, fora do git;
 * veja projetos.mjs).
 * Todas as páginas são geradas de novo a cada abertura (nunca ficam velhas):
 *   "/" (ou "/painel")             visão geral: um cartão por projeto e o robô. Recarrega a cada 30 s.
 *   "/p/<apelido>"                  o painel ÚTIL do projeto: o que fazer agora. Recarrega a cada 30 s.
 *                                   O git e o GitHub dela ficam guardados em memória por até 90 s (ver
 *                                   gerar_painel.mjs); "/p/<apelido>?atualizar=1" (botão "Atualizar") joga
 *                                   fora o guardado daquele projeto e volta para "/p/<apelido>".
 *   "/p/<apelido>/graficos"         a página de GRÁFICOS do projeto (campo "graficos"; "painelBonito" e
 *                                   "/implantacao" são nomes antigos que continuam valendo); pergunta
 *                                   a cada 30 s em ".../implantacao/versao" se mudou e só então recarrega.
 *   "/novo", "/novo/p/<apelido>", ".../graficos", "/novo/atividade", "/novo/robo"  a tela nova (em teste), ao lado da atual; "/novo.css" é o estilo dela.
 *   "/robo"                         a aba do robô: estado e fila lidos dos arquivos do robô, e a tela do
 *                                   app do robô num iframe quando o robô aceita esta origem.
 *   "/logo/<arquivo>"               os logos citados no projetos.json (só esses).
 *   "/marca/<arquivo>"              a marca do kit e as fontes (só painel/marca/*.svg e fontes/*.woff2).
 *   "/implantacao"                  atalho: leva aos gráficos do primeiro projeto que tem página bonita.
 *
 *   $env:PAINEL_PORTA=8777; node painel/painel-servidor.mjs     (sem PAINEL_PORTA, a porta é 8766)
 *
 * Segurança: só escuta em 127.0.0.1, confere o cabeçalho Host (403 se for outro), só aceita GET nas
 * rotas acima (o resto: 404), CSP com nonce em todo script, sem biblioteca nova (Node 18+). Endereço,
 * parâmetros e corpo do pedido não viram parâmetro de comando: o apelido só escolhe um projeto da lista.
 * Todo comando passa por leitura.mjs (só leitura). O único que escreve em .git é "git fetch origin
 * --quiet" (só baixa), que este servidor roda a cada 5 min em cada projeto do projetos.json.
 */
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ligarGanchos, desligarGanchos, guardarMensagem } from './ganchos.mjs'
import { atualizarAndamento } from '../ferramentas/andamento_auto.mjs'
import { dadosGeral, barraParaPortal, buscarOrigem, aquecerPainel, invalidarPagina } from './gerar_painel.mjs'
import { paginaImplantacao, versaoImplantacao } from './implantacao.mjs'
import { definirPausaGerente } from './gerente_auto.mjs'
import { definirPausaFila, atualizarDecisoesDaPagina } from './estado_robo.mjs'
import { enviarDoDono, estadoDaConversa, conversaValida, marcarLido, MARCA_NONCE } from './chat.mjs'
import { varrerTudo } from './chat_avisos.mjs'
import { decidirCartao } from './chat_acoes.mjs'
import { marcarResolvido, desfazerResolvido } from './avisos.mjs'
import { lerProjetos, projetosParaBuscar, arquivoLogo, ARQ_PROJETOS } from './projetos.mjs'
import { arquivoMarca } from './marca/tema.mjs'
import { VERSAO } from './versao.mjs'
import { manifesto, SERVICE_WORKER, arquivoIcone, avisosDesde } from './app.mjs'
import { vigiarEmFilho } from './vigia.mjs'
import { lerAndamento, andamentoHtml, lerGrupos, gruposDosProjetos, andamentoDoProjeto } from './andamento.mjs'
import { paginaNovoGeral, paginaNovoProjeto, paginaNovoRobo, paginaNovoAtividade, paginaNovoGraficos } from './novo.mjs'
import { postDoPainel } from './origem_post.mjs'
import { enderecosExtras, hostPermitido } from './rede_privada.mjs'
import { ehRemoto, carregarSenha, criarAcesso, cabecalhoCookie, cabecalhoCookieLimpo, paginaEntrar, voltaSegura, caminhoLivre } from './acesso_remoto.mjs'
import { agirNaProposta } from './acao_proposta.mjs'
import { pastaLocal } from '../ferramentas/pasta-local.mjs'
import { validarPedido, gravarLayout, apagarLayout, LIMITES as LIM_LAYOUT } from './cartoes.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
// Porta: PAINEL_PORTA; senão "painel.porta" do projetos.json; senão 8766.
const portaDoJson = () => { try { return Number(JSON.parse(readFileSync(ARQ_PROJETOS, 'utf8').replace(/^\uFEFF/, '')).painel?.porta) || 0 } catch { return 0 } }
const PORTA = Number(process.env.PAINEL_PORTA) || portaDoJson() || 8766
const ORIGEM = `http://127.0.0.1:${PORTA}`
const FETCH_MS = 5 * 60_000
// Rede privada (Tailscale): PAINEL_TAILSCALE_IP liga um segundo endereço de escuta; só IP da faixa do Tailscale.
const EXTRAS_PEDIDOS = enderecosExtras(process.env.PAINEL_TAILSCALE_IP)
// Acesso de fora do computador exige senha (painel/acesso_remoto.mjs). Sem senha válida, o endereço da rede privada NÃO abre (falha fechada).
let ACESSO = null
let EXTRAS = []
if (EXTRAS_PEDIDOS.length) {
  const s = carregarSenha({ arquivo: join(process.env.PAINEL_ACESSO || join(pastaLocal(), 'painel'), 'senha-rede.txt') })
  if (s.erro) console.error('[painel] acesso pela rede privada DESLIGADO: ' + s.erro)
  else {
    ACESSO = criarAcesso(s.senha); EXTRAS = EXTRAS_PEDIDOS
    console.log(s.criada ? `[painel] criei a senha do acesso remoto em ${s.origem} (leia o arquivo; ela não é mostrada aqui)` : `[painel] acesso remoto com senha (${s.origem === 'ambiente' ? 'PAINEL_SENHA_REDE' : s.origem})`)
  }
}
const hostOk = (h) => hostPermitido(h, PORTA, EXTRAS)
const BASE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' }
const csp = (nonce, extra = '') => `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'${extra}`

// A tela nova (em teste) tem CSS próprio, servido daqui (com cache); a CSP deixa só este arquivo e o estilo da própria página.
const cspNovo = (nonce, extra = '') => csp(nonce, extra).replace("style-src 'unsafe-inline'", "style-src 'self' 'unsafe-inline'") + "; manifest-src 'self'; worker-src 'self'; frame-src 'self'"
let cssNovo = null
// Arquivos de visual: com ?v=<versão> o navegador guarda para sempre (o endereço muda a cada versão); sem ?v=, nunca guarda.
const cacheV = (comV) => (comV ? 'public, max-age=31536000, immutable' : 'no-store')
function texto(res, codigo, t) { res.writeHead(codigo, { ...BASE, 'content-type': 'text/plain; charset=utf-8' }); res.end(t) }
// O painel do chat traz scripts com a marca MARCA_NONCE; aqui ela vira o nonce desta resposta (a CSP só deixa rodar script com ele).
function pagina(res, html, cabecalho) {
  const nonce = /script-src 'nonce-([^']+)'/.exec(cabecalho)?.[1]
  res.writeHead(200, { ...BASE, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': cabecalho }); res.end(nonce ? html.split(MARCA_NONCE).join(nonce) : html)
}

// Atende um pedido. Qualquer erro aqui dentro é apanhado por quem chama (logo abaixo): o painel nunca cai por causa de um pedido.
async function atender(req, res) {
  if (!hostOk(req.headers.host)) return texto(res, 403, 'host não permitido')
  let rota, atualizar = false, lido = false, embutido = false, comV = false
  try { const u = new URL(req.url, 'http://x'); rota = decodeURIComponent(u.pathname); atualizar = u.searchParams.get('atualizar') === '1'; lido = u.searchParams.get('lido') === '1'; embutido = u.searchParams.get('embutido') === '1'; comV = u.searchParams.get('v') === VERSAO.id } catch { rota = null }
  // Pedido de fora do computador (rede privada ou intermediário): senha primeiro, para leitura e para ações.
  if (ehRemoto(req)) {
    if (!ACESSO) return texto(res, 403, 'acesso remoto desligado: falta a senha (veja docs/REDE_PRIVADA.md)')
    const origem = req.socket.remoteAddress || '?'
    const caminho = rota ?? ''
    const htmlEntrar = (codigo, opc, extra = {}) => { res.writeHead(codigo, { ...BASE, ...extra, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" }); res.end(paginaEntrar(opc)) }
    if (caminho === '/entrar') {
      const espera = ACESSO.bloqueadoPor(origem)
      const volta = voltaSegura(new URL(req.url, 'http://x').searchParams.get('volta'))
      if (req.method === 'GET') return htmlEntrar(espera ? 429 : 200, { volta, espera, erro: espera ? `Muitas tentativas. Tente de novo em ${Math.ceil(espera / 60)} min.` : '' }, espera ? { 'retry-after': String(espera) } : {})
      if (req.method !== 'POST') return texto(res, 405, 'método não permitido')
      if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale na página de entrada do painel')
      let corpo = ''
      for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
      const p = new URLSearchParams(corpo)
      const vo = voltaSegura(p.get('volta'))
      if (espera) return htmlEntrar(429, { volta: vo, espera, erro: `Muitas tentativas. Tente de novo em ${Math.ceil(espera / 60)} min.` }, { 'retry-after': String(espera) })
      if (!ACESSO.entrar(origem, String(p.get('senha') || ''))) {
        const e2 = ACESSO.bloqueadoPor(origem)
        return htmlEntrar(e2 ? 429 : 401, { volta: vo, espera: e2, erro: e2 ? 'Muitas tentativas. Tente de novo em 15 min.' : 'Senha incorreta.' })
      }
      const s = ACESSO.novaSessao()
      res.writeHead(303, { ...BASE, location: vo, 'set-cookie': cabecalhoCookie(s.valor, s.maxAge) }); return res.end()
    }
    if (caminho === '/sair') { res.writeHead(303, { ...BASE, location: '/entrar', 'set-cookie': cabecalhoCookieLimpo() }); return res.end() }
    if (!caminhoLivre(caminho) && !ACESSO.autorizado(req.headers, origem)) {
      const espera = ACESSO.bloqueadoPor(origem)
      if (espera) return texto(res, 429, 'muitas tentativas de senha; tente de novo mais tarde')
      if (req.method === 'GET' && String(req.headers.accept || '').includes('text/html')) { res.writeHead(303, { ...BASE, location: '/entrar?volta=' + encodeURIComponent(voltaSegura(caminho)) }); return res.end() }
      res.writeHead(401, { ...BASE, 'content-type': 'text/plain; charset=utf-8', 'www-authenticate': 'Bearer realm="PainelRobo"' }); return res.end('senha necessária')
    }
  }
  // ÚNICA ação que grava (exceção à regra "o painel só lê"; ver PLANO_MESTRE.md): ligar ou desligar os
  // ganchos de atividade. Só aceita formulário vindo da própria página do painel (Origin igual, mesmo site).
  if (req.method === 'POST' && rota === '/acao/ganchos') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const acao = p.get('acao')
    const volta = voltaSegura(p.get('volta'))
    let r
    try { r = acao === 'ligar' ? ligarGanchos() : acao === 'desligar' ? desligarGanchos() : { ok: false, texto: 'ação desconhecida' } }
    catch (e) { r = { ok: false, texto: e.message } }
    guardarMensagem(r)
    res.writeHead(303, { ...BASE, location: volta }); return res.end()
  }
  // Cartões móveis da tela nova: grava só a ordem e o tamanho dos cartões de UMA página em local/painel/layouts.json
  // (ou apaga, no "Voltar ao padrão"). Corpo JSON pequeno e validado (só ids conhecidos, números limitados).
  if (req.method === 'POST' && rota === '/acao/layout') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > LIM_LAYOUT.maxCorpo) return texto(res, 413, 'pedido grande demais') }
    const v = validarPedido(corpo, lerProjetos().lista.map((x) => x.apelido))
    if (!v.ok) return texto(res, 400, v.motivo)
    let r
    try { r = v.apagar ? apagarLayout(v.pagina) : gravarLayout(v.pagina, v.layout) }
    catch (e) { return texto(res, 500, 'não consegui gravar: ' + e.message) }
    if (!r.ok) return texto(res, 400, r.motivo)
    res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8' }); return res.end('{"ok":true}')
  }
  // Segunda exceção, também só sobre o próprio PainelRobô: pausar/ligar o gerente DE UM PROJETO (cria ou apaga
  // local/gerente/PAUSAR-<apelido>). Mesma checagem de Origin da ação dos ganchos.
  if (req.method === 'POST' && rota === '/acao/gerente') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const acao = p.get('acao')
    const volta = voltaSegura(p.get('volta'))
    let r
    try { r = acao === 'pausar' || acao === 'ligar' ? definirPausaGerente(String(p.get('apelido') || ''), acao === 'pausar', lerProjetos().lista) : { ok: false, texto: 'ação desconhecida' } }
    catch (e) { r = { ok: false, texto: e.message } }
    if (!r.ok) return texto(res, 400, r.texto)
    res.writeHead(303, { ...BASE, location: volta }); return res.end()
  }
  // Pausar/ligar a FILA do robô (cria ou apaga o PAUSAR na pasta de dados dele). Mesma checagem de Origin.
  if (req.method === 'POST' && rota === '/acao/fila') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const acao = p.get('acao')
    const volta = voltaSegura(p.get('volta'))
    if (acao !== 'pausar' && acao !== 'ligar') return texto(res, 400, 'ação desconhecida')
    let rf
    try { rf = definirPausaFila(acao === 'pausar') } catch (e) { return texto(res, 500, 'não consegui: ' + e.message) }
    if (rf && rf.ok === false) return texto(res, rf.somenteTela ? 409 : 400, rf.texto)
    res.writeHead(303, { ...BASE, location: volta }); return res.end()
  }
  // Propostas do gerente: "Pôr na fila" e "Agora não" pelo painel (também no acesso remoto com senha; a porta do robô fica só local).
  // Mesma checagem de Origin; recusa em somenteTela. O clique do dono vale como confirmação, e a fila ainda aplica as regras dela.
  if (req.method === 'POST' && rota === '/acao/proposta') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 4096) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const volta = voltaSegura(p.get('volta'))
    const r = await agirNaProposta({ apelido: p.get('apelido'), titulo: p.get('titulo'), decisao: p.get('decisao') }, { lista: lerProjetos().lista })
    if (!r.ok) return texto(res, r.status || 400, r.texto)
    guardarMensagem(r)
    res.writeHead(303, { ...BASE, location: volta + '#gerente' }); return res.end()
  }
  // Quarta exceção, só em local/chat do PainelRobô: o dono manda uma mensagem ao robô (chat, etapa 1: só conversa).
  // Mesma checagem de Origin; corpo de até 8 KB; a resposta é gerada em segundo plano e a página volta com o chat aberto.
  if (req.method === 'POST' && rota === '/acao/chat') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 8192) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const volta = voltaSegura(p.get('volta'))
    const lista = lerProjetos().lista
    const conversa = String(p.get('conversa') || '')
    if (!conversaValida(conversa, lista)) return texto(res, 400, 'conversa desconhecida')
    const textoDono = String(p.get('texto') || '')
    const r = enviarDoDono(conversa, textoDono, { lista })
    if (!r.ok && r.motivo === 'mensagem vazia') return texto(res, 400, r.motivo)
    // Com script (cabeçalho x-painel-fetch: 1) a resposta é JSON: a tela só limpa o rascunho quando vem { ok: true }.
    const comScript = req.headers['x-painel-fetch'] === '1'
    const json = (codigo, o) => { res.writeHead(codigo, { ...BASE, 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)) }
    if (r.ok) {
      if (comScript) return json(200, { ok: true })
      res.writeHead(303, { ...BASE, location: volta + '#chat' }); return res.end()
    }
    // Ocupada (409) ou erro ao gravar (500): NADA foi enviado. Nunca responde como se tivesse sido.
    const codigo = r.ocupada ? 409 : 500
    const aviso = r.ocupada ? 'A conversa está ocupada: o robô ainda está respondendo. Sua mensagem NÃO foi enviada; tente de novo em instantes.' : 'Erro ao gravar: sua mensagem NÃO foi enviada. Tente de novo.'
    if (comScript) return json(codigo, { ok: false, motivo: r.ocupada ? 'ocupada' : 'erro', texto: aviso })
    const e = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    res.writeHead(codigo, { ...BASE, 'content-type': 'text/html; charset=utf-8' })
    return res.end(`<!doctype html><meta charset="utf-8"><title>Mensagem não enviada</title><h1>Mensagem não enviada</h1><p role="alert">${e(aviso)}</p><p>Seu texto (copie para não perder):</p><textarea rows="6" cols="60" readonly>${e(textoDono)}</textarea><p><a href="${e(volta)}#chat">Voltar ao painel</a></p>`)
  }
  // Quinta exceção (chat, etapa 2): o dono decide um cartão do chat ("Confirmar" ou "Cancelar"). Só vale por este botão:
  // texto digitado no chat nunca confirma nada. Mesma checagem de Origin.
  if (req.method === 'POST' && rota === '/acao/chat-cartao') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const volta = voltaSegura(p.get('volta'))
    const lista = lerProjetos().lista
    const conversa = String(p.get('conversa') || '')
    const decisao = String(p.get('decisao') || '')
    if (!conversaValida(conversa, lista)) return texto(res, 400, 'conversa desconhecida')
    if (!['confirmar', 'cancelar'].includes(decisao)) return texto(res, 400, 'decisão inválida')
    const r = await decidirCartao(conversa, String(p.get('id') || '').slice(0, 64), decisao, { lista })
    if (r.naoAchou) return texto(res, 404, r.motivo)
    res.writeHead(303, { ...BASE, location: volta + '#chat' }); return res.end()
  }
  // Terceira exceção, também só em local/painel do PainelRobô: marcar um aviso como "já resolvi" (só esconde
  // na tela; nada muda nos arquivos dos projetos) e desfazer. Mesma checagem de Origin.
  if (req.method === 'POST' && rota === '/acao/resolvido') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 4096) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const volta = voltaSegura(p.get('volta'))
    const acao = p.get('acao')
    try {
      if (acao === 'marcar') {
        const apelido = String(p.get('apelido') || '')
        if (!lerProjetos().lista.some((x) => x.apelido === apelido)) return texto(res, 400, 'projeto desconhecido')
        const titulo = String(p.get('titulo') || '').slice(0, 600)
        if (!titulo.trim()) return texto(res, 400, 'aviso vazio')
        marcarResolvido(apelido, titulo, String(p.get('texto') || '').slice(0, 1500))
      } else if (acao === 'desfazer') {
        if (!desfazerResolvido(String(p.get('chave') || '').slice(0, 400))) return texto(res, 400, 'marcação não encontrada')
      } else return texto(res, 400, 'ação desconhecida')
    } catch (e) { return texto(res, 500, 'não consegui gravar: ' + e.message) }
    res.writeHead(303, { ...BASE, location: volta }); return res.end()
  }
  if (req.method !== 'GET' || !rota) return texto(res, 404, 'não encontrado')
  const { lista } = lerProjetos()
  // Só leitura da conversa (para a tela atualizar sem recarregar): mesma origem.
  const mc = /^\/chat\/([a-z0-9-]{1,31})\.json$/.exec(rota)
  if (mc) {
    const site = req.headers['sec-fetch-site']
    if (site && site !== 'same-origin') return texto(res, 403, 'pedido recusado')
    if (!conversaValida(mc[1], lista)) return texto(res, 404, 'não encontrado')
    // ?lido=1: o dono abriu o chat; marca as mensagens do robô como lidas (só grava local/chat/lidos.json).
    if (lido) { try { marcarLido(mc[1]) } catch { /* sem como marcar */ } }
    res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify(estadoDaConversa(mc[1])))
  }
  // TELA ÚNICA (20/12/2026, pedido do dono): só a tela nova (/novo) existe. Os endereços antigos (/, /painel, /robo, /p/<apelido>,
  // /antigo, /painel-antigo, /p-antigo/<apelido>) só redirecionam para ela. A página de gráficos de um projeto (/p/<apelido>/graficos)
  // continua, porque a tela nova a mostra dentro dela.
  const ir = (destino) => { res.writeHead(302, { ...BASE, location: destino }); return res.end() }
    try {
    if (rota === '/' || rota === '/painel' || rota === '/antigo' || rota === '/antigo/' || rota === '/painel-antigo') return ir('/novo')
    if (rota === '/robo') return ir('/novo/robo')
    const mp = /^\/(?:p|antigo\/p|p-antigo)\/([a-z0-9-]+)\/?$/.exec(rota)
    if (mp && !atualizar) return ir(`/novo/p/${mp[1]}`)
    if (rota === '/app.webmanifest') {
      res.writeHead(200, { 'cache-control': cacheV(comV), 'x-content-type-options': 'nosniff', 'content-type': 'application/manifest+json; charset=utf-8' })
      return res.end(JSON.stringify(manifesto()))
    }
    if (rota === '/sw.js') {
      res.writeHead(200, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': 'text/javascript; charset=utf-8', 'service-worker-allowed': '/',
      })
      return res.end(SERVICE_WORKER)
    }
    // O navegador pede /favicon.ico sozinho; sem isto aparecia um 404 no console de toda página sem <link rel="icon">.
    if (rota === '/favicon.ico') {
      const abs = arquivoIcone('icone-192.png')
      if (!abs) return texto(res, 404, 'não encontrado')
      const dados = readFileSync(abs)
      res.writeHead(200, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': 'image/png' })
      return res.end(dados)
    }
    if (rota.startsWith('/app/icones/')) {
      const abs = arquivoIcone(rota.slice('/app/icones/'.length))
      if (!abs) return texto(res, 404, 'não encontrado')
      const dados = readFileSync(abs)
      res.writeHead(200, { 'cache-control': cacheV(comV), 'x-content-type-options': 'nosniff', 'content-type': 'image/png' })
      return res.end(dados)
    }
    // Só leitura: avisos do robô depois de ?desde=<ms>; a tela mostra como aviso do navegador (título, projeto, quando).
    if (rota === '/avisos.json') {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin') return texto(res, 403, 'pedido recusado')
      res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8' })
      return res.end(JSON.stringify(avisosDesde(new URL(req.url, 'http://x').searchParams.get('desde'), lista)))
    }
    // Só leitura: a versão que está rodando. A tela aberta consulta isto e, se mudou, mostra "Versão nova disponível".
    if (rota === '/versao.json') {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin') return texto(res, 403, 'pedido recusado')
      res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8' })
      return res.end(JSON.stringify({ versao: VERSAO.id }))
    }
    // Só leitura: o bloco "Andamento" já desenhado (a tela aberta o consulta a cada 5 s e troca só ele, sem recarregar a página).
    if (rota === '/api/andamento') {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin') return texto(res, 403, 'pedido recusado')
      const ap = String(new URL(req.url, 'http://x').searchParams.get('p') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)
      res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      const e = /^[0-9]{1,3}$/.test(String(new URL(req.url, 'http://x').searchParams.get('e') || '')) ? Number(new URL(req.url, 'http://x').searchParams.get('e')) : null
      const lista = lerProjetos().lista
      const projeto = ap ? lista.find((x) => x.apelido === ap) : null
      // Cada bloco é de um projeto só (nada de misturar): sem "p", vale o do próprio PainelRobô.
      const alvo = projeto || lista.find((x) => x.apelido === 'painelrobo')
      const html = alvo ? andamentoHtml(andamentoDoProjeto(alvo), { esperando: e, chave: alvo.apelido }) : andamentoHtml(lerAndamento(), { esperando: e, chave: 'painelrobo' })
      return res.end(JSON.stringify({ html }))
    }
    if (rota === '/novo.css') {
      cssNovo ??= Buffer.from(readFileSync(join(aqui, 'app', 'novo.css'), 'utf8').replace(/\.woff2\)/g, `.woff2?v=${VERSAO.id})`))
      res.writeHead(200, { 'cache-control': cacheV(comV), 'x-content-type-options': 'nosniff', 'content-type': 'text/css; charset=utf-8' })
      return res.end(cssNovo)
    }
    // Tela nova (em teste), ao lado da atual: só GET, mesmos dados, nada grava.
    if (rota === '/novo' || rota === '/novo/') {
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaNovoGeral({ nonce }), cspNovo(nonce, "; connect-src 'self'"))
    }
    if (rota === '/novo/atividade' || rota === '/novo/atividade/') {
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaNovoAtividade({ lista, nonce }), cspNovo(nonce, "; connect-src 'self'"))
    }
    if (rota === '/novo/robo') {
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaNovoRobo({ lista, nonce }), cspNovo(nonce, "; connect-src 'self'"))
    }
    const mn = /^\/novo\/p\/([a-z0-9-]+)(?:\/(atividade|graficos))?\/?$/.exec(rota)
    if (mn) {
      const pj = lista.find((p) => p.apelido === mn[1])
      if (!pj) return texto(res, 404, 'não encontrado')
      if (mn[2] === 'graficos') { const nonce = randomBytes(16).toString('base64'); return pagina(res, await paginaNovoGraficos(pj, { lista, nonce }), cspNovo(nonce, "; connect-src 'self'")) }
      if (mn[2]) { const nonce = randomBytes(16).toString('base64'); return pagina(res, await paginaNovoAtividade({ projeto: pj, lista, nonce }), cspNovo(nonce, "; connect-src 'self'")) }
      if (atualizar) { invalidarPagina(pj); res.writeHead(302, { ...BASE, location: `/novo/p/${pj.apelido}` }); return res.end() }
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaNovoProjeto(pj, { nonce, prontoTodas: /[?&]pronto=todas\b/.test(req.url) }), cspNovo(nonce, "; connect-src 'self'"))
    }
    if (rota.startsWith('/marca/')) {
      const a = arquivoMarca(rota.slice('/marca/'.length))
      if (!a) return texto(res, 404, 'não encontrado')
      const dados = readFileSync(a.abs)
      res.writeHead(200, { 'cache-control': cacheV(comV), 'x-content-type-options': 'nosniff', 'content-type': a.tipo,
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
      return res.end(dados)
    }
    if (rota.startsWith('/logo/')) {
      const l = arquivoLogo(rota.slice('/logo/'.length))
      if (!l) return texto(res, 404, 'não encontrado')
      const dados = readFileSync(l.abs)
      res.writeHead(200, { 'cache-control': 'max-age=300', 'x-content-type-options': 'nosniff', 'content-type': l.tipo,
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" })
      return res.end(dados)
    }
    if (rota === '/implantacao' || rota === '/graficos') {
      const p = lista.find((x) => x.painelBonito)
      if (!p) return texto(res, 404, 'nenhum projeto tem página de gráficos')
      res.writeHead(302, { ...BASE, location: `/p/${p.apelido}/graficos` }); return res.end()
    }
    const m = /^\/p(?:-antigo)?\/([a-z0-9-]+)(\/(?:graficos|implantacao)(\/versao)?)?\/?$/.exec(rota)
    const projeto = m && lista.find((p) => p.apelido === m[1])
    if (!projeto) return texto(res, 404, 'não encontrado')
    if (m[3]) return texto(res, 200, await versaoImplantacao(projeto))
    if (m[2]) {
      if (!projeto.painelBonito) return texto(res, 404, `${projeto.nome} não tem página de gráficos no projetos.json`)
      const nonce = randomBytes(16).toString('base64')
      // ?embutido=1: a mesma página, sem a barra do painel e sem o selo, para a tela nova mostrá-la dentro do layout dela (iframe da mesma origem).
      if (embutido) return pagina(res, await paginaImplantacao(projeto, nonce, null, { embutido: true }), csp(nonce, "; connect-src 'self'").replace("frame-ancestors 'none'", "frame-ancestors 'self'"))
      return pagina(res, await paginaImplantacao(projeto, nonce, barraParaPortal(lista, projeto)), csp(nonce, "; connect-src 'self'"))
    }
    // Qualquer outro endereço antigo de projeto só leva para a tela nova.
    if (atualizar) invalidarPagina(projeto)
    return ir(`/novo/p/${projeto.apelido}`)
  } catch (e) {
    if (res.headersSent) return res.destroy()
    return texto(res, 500, 'Não consegui montar a página: ' + e.message)
  }
}

const tratar = (req, res) => {
  // Cliente que fecha a conexão no meio do envio, erro de disco ao gravar, cabeçalho já enviado: responde 500 se ainda dá; senão fecha.
  atender(req, res).catch((e) => {
    try { if (res.headersSent) res.destroy(); else texto(res, 500, 'Erro no painel: ' + (e?.message || e)) } catch { /* a conexão já caiu */ }
  })
}
const servidor = http.createServer(tratar)
servidor.on('clientError', (e, soquete) => { try { soquete.destroy() } catch { /* já fechado */ } })
// Rede de segurança: erro numa tarefa de fundo (busca, avisos, vigia) fica anotado e o painel continua no ar.
process.on('unhandledRejection', (e) => { console.error('[painel] erro não tratado:', e?.message || e) })
// Um servidor a mais por IP do Tailscale (mesma porta, mesmo tratamento, mesma checagem de Host). Só esses IPs: nunca 0.0.0.0.
for (const ip of EXTRAS) {
  const extra = http.createServer(tratar)
  extra.on('clientError', (e, soquete) => { try { soquete.destroy() } catch { /* já fechado */ } })
  extra.on('error', (e) => console.error(`[painel] não consegui escutar em ${ip}:${PORTA}: ${e.message}`))
  extra.listen(PORTA, ip, () => console.log(`PainelRobô também em http://${ip}:${PORTA}/ (rede privada do Tailscale)`))
}
servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`PainelRobô em ${ORIGEM}/  (Ctrl+C para desligar)`)
  // git fetch a cada 5 min em cada projeto do projetos.json (lido de novo a cada rodada), um por vez.
  // Projetos com "buscarNovidades": false (pasta particular) ficam de fora. Depois de cada fetch, o
  // guardado da página daquele projeto é jogado fora e lido de novo por trás (pré-aquecimento), um
  // projeto por vez; os comandos passam pela fila de leitura.mjs (no máximo PAINEL_PARALELO juntos).
  const rodada = async () => {
    for (const p of projetosParaBuscar(lerProjetos().lista)) {
      await buscarOrigem(p)
      try { await aquecerPainel(p) } catch { /* a página lê de novo quando for aberta */ }
    }
  }
  setTimeout(rodada, 5_000)
  // Visão geral sempre quente: a cada 45 s relê os resumos por trás (assíncrono), para a página abrir na hora e não esperar o gh/git.
  const aquecerGeral = () => { dadosGeral().catch(() => {}) }
  setTimeout(aquecerGeral, 1_000)
  setInterval(aquecerGeral, 45_000).unref()
// Decisões que só existem na página de gráficos entram na contagem do "esperando você": relidas a cada 60 s.
const decisoesPagina = () => { atualizarDecisoesDaPagina().catch(() => {}) }
setTimeout(decisoesPagina, 2_000)
setInterval(decisoesPagina, 60_000).unref()
// Andamento (painel lateral e barra do painel): a fila do robô e as tarefas à mão viram o painel.json sozinhas, a cada 30 s.
const andamentoAuto = () => { try { atualizarAndamento() } catch {} }
andamentoAuto()
setInterval(andamentoAuto, 30_000).unref()
  setInterval(rodada, FETCH_MS)
  // Avisos do robô no chat: confere a cada minuto, com ou sem página aberta (ver painel/chat_avisos.mjs).
  const avisos = async () => { try { await varrerTudo() } catch { /* o próximo minuto tenta de novo */ } }
  setTimeout(avisos, 15_000)
  setInterval(avisos, 60_000)
  // Vigia do painel: confere os defeitos a cada 1 hora (e ao abrir uma página, se o resultado tiver mais de 10 min).
  const vigia = () => { vigiarEmFilho() }
  setTimeout(vigia, 45_000)
  setInterval(vigia, 3_600_000)
})
