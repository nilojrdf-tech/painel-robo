/*
 * A lista de projetos do seletor: local/projetos.json na raiz do PainelRobô
 * (pasta local, fora do git; outro lugar com a variável PAINEL_PROJETOS). Lida de novo a cada pedido: acrescentar um projeto não
 * exige reiniciar o painel. Só lê.
 *
 * Cada campo é conferido antes de ser usado: o apelido vira endereço (/p/<apelido>), a pasta vira
 * "cwd" dos comandos de leitura e o "github" vira "-R dono/repo" do gh. Projeto com campo inválido
 * não entra no seletor; o motivo aparece na visão geral.
 */
import { readFileSync, existsSync, statSync } from 'node:fs'
import { join, dirname, resolve, relative, isAbsolute, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
export const ARQ_PROJETOS = resolve(process.env.PAINEL_PROJETOS || join(aqui, '..', 'local', 'projetos.json'))
export const PASTA_PAINEL = dirname(ARQ_PROJETOS)   // onde ficam os logos (logos/...)

const APELIDO = /^[a-z0-9][a-z0-9-]{0,30}$/
// Nomes que o painel usa para si: "geral" é a conversa geral do chat; "registro" e "mensagens" são arquivos internos de local/chat
// (um projeto com esse apelido misturaria a conversa dele com esses arquivos).
const RESERVADOS = new Set(['geral', 'registro', 'mensagens'])
const REPO = /^[\w.-]+\/[\w.-]+$/
const COR = /^#[0-9a-fA-F]{3,8}$/
const TIPOS_LOGO = { '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }

/* Caminho de logo relativo à pasta do projetos.json, sem sair dela. */
function logoOk(rel) {
  if (!rel) return null
  if (typeof rel !== 'string' || isAbsolute(rel) || !TIPOS_LOGO[extname(rel).toLowerCase()]) return undefined
  const abs = resolve(PASTA_PAINEL, rel)
  const r = relative(PASTA_PAINEL, abs)
  if (!r || r.startsWith('..') || isAbsolute(r)) return undefined
  return existsSync(abs) ? r.replace(/\\/g, '/') : undefined
}

/* O logo já traz o nome escrito? Logo bem mais largo que alto (2,2 por 1 ou mais) é logo com nome.
   Lê só o tamanho: cabeçalho do PNG, ou viewBox/width/height do SVG. Sem saber, responde false. */
import { fracaoPrincipal } from './logo-corte.mjs'
const guardadoLogo = new Map()   // caminho → { marca: mtime|tamanho, valor }
export function logoTemNome(rel) {
  if (!rel) return false
  try {
    const abs = resolve(PASTA_PAINEL, rel)
    const st = statSync(abs), marca = `${st.mtimeMs}|${st.size}`
    const g = guardadoLogo.get(abs)
    if (g && g.marca === marca) return g.valor
    const valor = medirLogo(abs, rel)
    guardadoLogo.set(abs, { marca, valor })
    return valor
  } catch { return false }
}
function medirLogo(abs, rel) {
  try {
    const b = readFileSync(abs)
    let w = 0, h = 0
    if (b.length > 24 && b.toString('latin1', 1, 4) === 'PNG') { w = b.readUInt32BE(16); h = b.readUInt32BE(20) }
    else if (/\.svg$/i.test(rel)) {
      const t = b.toString('utf8', 0, 4000)
      const vb = /viewBox\s*=\s*"\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(t)
      if (vb) { w = +vb[1]; h = +vb[2] }
      else { w = parseFloat(/\swidth\s*=\s*"([\d.]+)/.exec(t)?.[1]); h = parseFloat(/\sheight\s*=\s*"([\d.]+)/.exec(t)?.[1]) }
    }
    return w > 0 && h > 0 && w / h >= 2.2
  } catch { return false }
}

export function lerProjetos() {
  let bruto
  try { bruto = JSON.parse(readFileSync(ARQ_PROJETOS, 'utf8').replace(/^\uFEFF/, '')) }
  catch (e) {
    // Primeira vez (clone novo, sem local/): diz o que fazer, em vez de um erro técnico.
    if (e?.code === 'ENOENT') return { erro: 'Ainda não há projetos. No terminal, na pasta do PainelRobô, rode "node ferramentas/preparar.mjs" (cria o local/projetos.json de exemplo) e troque os exemplos pelos seus projetos. Passo a passo: docs/COMECAR.md.', lista: [], recusados: [] }
    return { erro: `não consegui ler ${ARQ_PROJETOS}: ${e.message}`, lista: [], recusados: [] }
  }
  const lista = [], recusados = []
  for (const p of Array.isArray(bruto?.projetos) ? bruto.projetos : []) {
    const nome = typeof p?.nome === 'string' ? p.nome.trim() : ''
    const motivo = !nome ? 'sem nome'
      : !APELIDO.test(p.apelido || '') || RESERVADOS.has(p.apelido) ? `apelido inválido (“${p.apelido}”)`
      : lista.some((x) => x.apelido === p.apelido) ? `apelido repetido (“${p.apelido}”)`
      : typeof p.pasta !== 'string' || !isAbsolute(p.pasta) ? 'pasta precisa ser um caminho completo'
      : p.github && !REPO.test(p.github) ? `github inválido (“${p.github}”; use dono/repositorio)`
      : p.buscarNovidades !== undefined && typeof p.buscarNovidades !== 'boolean' ? `buscarNovidades precisa ser true ou false (“${p.buscarNovidades}”)`
      : logoOk(p.logo) === undefined ? `logo não encontrado ou fora de ${PASTA_PAINEL} (“${p.logo}”)`
      : logoOk(p.logoEscuro) === undefined ? `logoEscuro não encontrado ou fora de ${PASTA_PAINEL} (“${p.logoEscuro}”)`
      : null
    if (motivo) { recusados.push({ nome: nome || '(sem nome)', motivo }); continue }
    const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '')
    lista.push({
      nome, apelido: p.apelido, pasta: resolve(p.pasta), github: texto(p.github),
      controle: texto(p.controle), plano: texto(p.plano), estado: texto(p.estado), progresso: texto(p.progresso), painelBonito: texto(p.graficos || p.painelBonito).replace(/\\/g, '/'),
      logo: logoOk(p.logo), logoEscuro: logoOk(p.logoEscuro) || logoOk(p.logo),
      // O nome escrito ao lado do logo some quando o logo já traz o nome (em cada tema, pelo logo daquele
      // tema). "logoComNome": true ou false no projetos.json manda mais que a conta automática.
      nomeNoLogo: typeof p.logoComNome === 'boolean' ? { claro: p.logoComNome, escuro: p.logoComNome }
        : { claro: logoTemNome(logoOk(p.logo)), escuro: logoTemNome(logoOk(p.logoEscuro) || logoOk(p.logo)) },
      // Parte principal do logo (sem o subtítulo pequeno de baixo), em fração da altura, para o seletor.
      corte: {
        claro: logoOk(p.logo) ? fracaoPrincipal(resolve(PASTA_PAINEL, logoOk(p.logo))) : 1,
        escuro: logoOk(p.logoEscuro) || logoOk(p.logo) ? fracaoPrincipal(resolve(PASTA_PAINEL, logoOk(p.logoEscuro) || logoOk(p.logo))) : 1,
      },
      cor: COR.test(p.cor || '') ? p.cor : '#5b6778',
      // false: pasta particular. O servidor não roda "git fetch" nela e a página não compara a pasta
      // com o GitHub (PRs e CI do "github" são de outro repositório, o público). Padrão: true.
      buscarNovidades: p.buscarNovidades !== false,
      // true: o gerente de projeto (painel/gerente_rodada.mjs) propõe o trabalho do dia. Padrão: desligado.
      gerente: p.gerente === true,
      // true: o empurrador (ganchos/empurrador.mjs) não deixa a sessão parar enquanto houver item na fila. Padrão: desligado.
      empurrador: p.empurrador === true,
      // true (e "gerente": true): o gerente também decide sozinho o que é de baixo risco (gerente_auto.mjs). Padrão: desligado.
      gerenteAuto: p.gerente === true && p.gerenteAuto === true,
      // Palavras extras que impedem o gerente de decidir sozinho neste projeto.
      // Palavra que o painel.json deste projeto usa em "situacao" para "precisa de você" (quando o arquivo não diz em palavra_dono).
      palavraDono: typeof p.palavraDono === 'string' && /^[\w-]{2,20}$/.test(p.palavraDono.trim()) ? p.palavraDono.trim().toLowerCase() : '',
      gerenteBloqueia: Array.isArray(p.gerenteBloqueia) ? p.gerenteBloqueia.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : [],
    })
  }
  return { lista, recusados }
}

/* Projetos em que o servidor roda "git fetch origin": todos, menos os com "buscarNovidades": false. */
export const projetosParaBuscar = (lista) => lista.filter((p) => p.buscarNovidades !== false)

/* Os arquivos de logo que podem ser servidos em /logos/...: só os citados no projetos.json. */
export function arquivoLogo(rel) {
  const { lista } = lerProjetos()
  if (!lista.some((p) => p.logo === rel || p.logoEscuro === rel)) return null
  return { abs: resolve(PASTA_PAINEL, rel), tipo: TIPOS_LOGO[extname(rel).toLowerCase()] }
}

/* Caminho "rel" de um arquivo dentro da pasta do projeto (para ler da origin/main), ou null. */
export function relativoAoProjeto(projeto, caminho) {
  if (!caminho) return null
  const abs = isAbsolute(caminho) ? resolve(caminho) : resolve(projeto.pasta, caminho)
  const r = relative(projeto.pasta, abs)
  return !r || r.startsWith('..') || isAbsolute(r) ? null : r.replace(/\\/g, '/')
}
export const absolutoNoProjeto = (projeto, caminho) => (!caminho ? null : isAbsolute(caminho) ? resolve(caminho) : resolve(projeto.pasta, caminho))
