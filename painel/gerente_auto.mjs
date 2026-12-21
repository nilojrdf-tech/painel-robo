/*
 * Gerente que DECIDE SOZINHO o que é de baixo risco (só nos projetos com "gerenteAuto": true no projetos.json).
 * Sem "gerenteAuto", o gerente continua só propondo (gerente_rodada.mjs).
 *
 * O que há aqui:
 *  - podeSozinho(tarefa, projeto): classificação conservadora (função pura). Na dúvida: não.
 *  - aplicarAuto(projeto, deps): põe na fila as tarefas liberadas e anota as perguntas simples no CONTROLE.md.
 *  - pausa por projeto (local/gerente/PAUSAR-<apelido>), limite de 10 tarefas por dia por projeto,
 *    "travou 2 vezes" por projeto, registro de cada decisão em local/gerente/decisoes.jsonl.
 *  - deveRodarPorFilaVazia e o bloco do painel (comAuto).
 * Quem grava na fila é a tela da fila (robo_app.mjs), que chama aplicarAuto passando as funções da fila (deps).
 * Nomes de pessoas nunca ficam no código: vêm de "gerente": { "pessoas": [...] } no projetos.json (fora do git).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync, appendFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs'
import { join, resolve, relative, isAbsolute } from 'node:path'
import { PASTA_GERENTE, lerTrabalhoDoDia, marcarProposta, descricaoParaFila, lerFontes } from './gerente_rodada.mjs'
import { resumoGerente } from './gerente.mjs'
import { ARQ_PROJETOS, absolutoNoProjeto } from './projetos.mjs'

export const MAX_POR_DIA = 10
export const MAX_RESPOSTAS_DIA = 10   // respostas gravadas sozinho no CONTROLE.md, por projeto e por dia
export const MAX_FALHAS = 2
export const TIPOS_LIVRES = ['teste', 'documentacao', 'plano', 'painel', 'conserto_pequeno']
export const TIPOS = [...TIPOS_LIVRES, 'outro']
export const MAX_ARQUIVOS_SOZINHO = 5

const hojeISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const normal = (s) => semAcento(s).replace(/[*`_]/g, '').replace(/\s+/g, ' ').trim()

/* ---------------- classificação ---------------- */

/** Famílias de palavras sensíveis (texto sem acento e em minúsculas). Achou qualquer uma: o gerente NÃO decide sozinho. */
export const FAMILIAS = {
  // "banco" sozinho NÃO trava: no código quase sempre é banco de dados ("banco de dados", "o banco também isola").
  // Mexer de verdade no banco de dados continua travado por: mexeNoBanco, escopo de banco/migração (ESCOPO_BANCO),
  // a família migracao e esta (estrutura do banco). Banco como DINHEIRO fica na família dinheiro.
  // Também em inglês e por sinônimo: outros bancos (sqlite, mysql...), comandos SQL, pasta models/ e mexer em tabela/coluna/campo.
  estruturaBanco: /\bsql\b|\bschema\b|esquema|\bddl\b|alter table|create table|drop table|\bdatabase\b|\bdb\b|\brls\b|\bpolic(?:y|ies)\b|\btriggers?\b|supabase|postgres|prisma|\bseeds?\b|truncate|\bgrant\b|sqlite|mysql|mariadb|mongo|\bredis\b|firebase|delete from|insert into|\bupdate\b.{0,30}\bset\b|(?:^|[^a-z0-9])models?[\\/]|\b(?:alterar|mudar|criar|ajustar|resetar|limpar|popular|rodar|zerar|recriar|renomear|novas?|novos?|adicionar|incluir|atualizar|editar|corrigir|remover|inserir|trocar|tirar|modificar|mexer)\b.{0,40}\b(?:banco|tabelas?|colunas?|indices?)\b|\b(?:colunas?|campos?)\b.{0,40}\btabelas?\b/,
  migracao: /migra(?:cao|coes|r)|migration/,
  seguranca: /seguranca|permiss|\bacesso|autentica|\blogin\b|\bsenha|\bchave|segredo|\btoken|\.env\b|criptograf|credencia|\bsecrets?\b|password|passwd|credential|\bo?auth\b|authenti|authoriz|\bjwt\b|api[ _-]?keys?\b|\b(?:private|secret|access)[ _-]keys?\b|variave(?:l|is) de ambiente|\bssh\b/,
  empresas: /empresa|tenant|multi-?empresa|multi-?tenant/,
  lgpd: /\blgpd\b|dados?[ _-]pessoa|privacidade|\bcpfs?\b|\bcnpjs?\b/,
  backup: /backup|restaur|\brestore|\bdumps?\b|pg_dump/,
  servidor: /servidor|producao|deploy|subida|easypanel|\br2\b|dominio|\bdns\b|\bserver|\bprod\b|production|publicar|publicacao|implant|\b(?:no|para o|pro|ao) ar\b|\bvps\b|docker|nginx|\.github\b/,
  dinheiro: /\bpagar\b|estorno|reembolso|mensalidade|assinatura|payment|invoice|billing|stripe|mercado ?pago|\bsaque|deposito|repasse|comissao|dinheiro|pagamento|cobranca|\bcobr(?:ar|a|ou|ando)\b|checkout|financeir|\bcompra|fatura|\bpreco|cartao|\bpix\b|boleto|bancari[oa]s?\b|conta[ _-]corrente|transferencia|banco.{0,40}(?:pagamento|pagar|pago|pix|boleto|cartao|transfer|conta corrente)|(?:pagamento|pagar|pix|boleto|transfer).{0,40}banco/,
  dadosReais: /clientes?[ _-](?:real|reais)|dados?[ _-](?:real|reais)|dados? d[eo]s? (?:clientes?|usuarios?)|cadastro d[eo]s? clientes?|registros? (?:antigos? )?d[eo]s? clientes?|exportar.{0,30}\bdados\b|customer data/,
  apagar: /apagar|excluir|exclusao|deletar|remover[ _-]tudo|\bdrop\b|\bdelete\b|\btruncate\b|rm -rf|\bpurge\b/,
}
const ESCOPO_BANCO = /migrations?|migracoes|migracao|alembic|\.sql\b|schema|(^|[\\/])db([\\/]|$)|banco|database|prisma|seeds?([\\/]|$)|(^|[\\/])models?([\\/]|$)|sqlite|\.db$/

/** O escopo aponta para banco, migração ou modelos? (mesma regra do podeSozinho; o empurrador também usa) */
export const escopoDeBanco = (escopo) => [].concat(escopo || []).filter(Boolean).some((e) => ESCOPO_BANCO.test(semAcento(String(e))))

const contem = (texto, palavra) => {
  const p = semAcento(palavra).trim()
  return !!p && semAcento(texto).includes(p)
}
const comoPalavra = (texto, nome) => {
  const p = semAcento(nome).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return !!p && new RegExp(`(^|[^a-z0-9])${p}([^a-z0-9]|$)`).test(semAcento(texto))
}

/** Primeira palavra sensível do texto (família ou nome) ou null. extras: { pessoas, bloqueia }. */
export function achaSensivel(texto, { pessoas = [], bloqueia = [] } = {}) {
  const t = semAcento(texto)
  for (const [nome, re] of Object.entries(FAMILIAS)) { const m = re.exec(t); if (m) return `${nome} (“${m[0]}”)` }
  for (const b of bloqueia) if (contem(texto, b)) return `bloqueado neste projeto (“${b}”)`
  for (const n of pessoas) if (comoPalavra(texto, n)) return 'assunto de uma pessoa que só o dono conhece'
  return null
}

/** Pode o gerente pôr esta tarefa na fila sem esperar clique? Função pura. Na dúvida: ok false. */
export function podeSozinho(t, projeto = {}, { pessoas = [] } = {}) {
  if (!t || typeof t !== 'object') return { ok: false, motivo: 'tarefa inválida' }
  if (!TIPOS_LIVRES.includes(t.tipo)) return { ok: false, motivo: `tipo “${t.tipo || 'não informado'}” não é de baixo risco` }
  if (t.mexeNoBanco !== false) return { ok: false, motivo: 'não ficou claro que não mexe no banco' }
  const max = Number(t.maxArquivos)
  if (!Number.isFinite(max) || max < 1 || max > MAX_ARQUIVOS_SOZINHO) return { ok: false, motivo: `mexe em mais de ${MAX_ARQUIVOS_SOZINHO} arquivos` }
  const escopo = (Array.isArray(t.escopo) ? t.escopo : [t.escopo]).filter(Boolean).map(String)
  if (!escopo.length) return { ok: false, motivo: 'sem escopo' }
  for (const e of escopo) if (ESCOPO_BANCO.test(semAcento(e))) return { ok: false, motivo: `o escopo (“${e}”) aponta para banco ou migração` }
  const texto = [t.titulo, t.item, t.porque, t.mudar, t.teste, ...escopo].join(' \n ')
  const bloqueia = Array.isArray(projeto.gerenteBloqueia) ? projeto.gerenteBloqueia.map(String) : []
  const s = achaSensivel(texto, { pessoas, bloqueia })
  if (s) return { ok: false, motivo: `assunto sensível: ${s}` }
  return { ok: true, motivo: `${t.tipo}, até ${max} arquivo(s), sem assunto sensível` }
}

/** Uma resposta a pergunta simples só vale sozinha se a pergunta e a resposta não tocam assunto sensível. */
export function respostaPodeSozinha(r, projeto = {}, { pessoas = [] } = {}) {
  if (!r || r.simples !== true) return { ok: false, motivo: 'não marcada como simples' }
  const bloqueia = Array.isArray(projeto.gerenteBloqueia) ? projeto.gerenteBloqueia.map(String) : []
  const s = achaSensivel(`${r.pergunta} ${r.resposta} ${r.porque || ''}`, { pessoas, bloqueia })
  return s ? { ok: false, motivo: `assunto sensível: ${s}` } : { ok: true, motivo: String(r.porque || 'resposta segura e fácil de desfazer') }
}

/** Nomes de pessoas (chave de topo "gerente": { "pessoas": [...] } do projetos.json). */
export function lerPessoas(arq = ARQ_PROJETOS) {
  try {
    const j = JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, ''))
    return Array.isArray(j?.gerente?.pessoas) ? j.gerente.pessoas.map(String).filter(Boolean) : []
  } catch { return [] }
}

/* ---------------- pausa por projeto ---------------- */

const APELIDO = /^[a-z0-9][a-z0-9-]{0,30}$/
export const arquivoPausa = (apelido, pasta = PASTA_GERENTE) => join(pasta, `PAUSAR-${apelido}`)
export const gerentePausado = (apelido, { pasta = PASTA_GERENTE } = {}) => APELIDO.test(apelido || '') && existsSync(arquivoPausa(apelido, pasta))

/** Pausa ou liga o gerente de UM projeto. O apelido precisa ser de um projeto com "gerente": true. */
export function definirPausaGerente(apelido, pausar, lista, { pasta = PASTA_GERENTE } = {}) {
  const pj = (lista || []).find((p) => p.gerente && p.apelido === apelido)
  if (!APELIDO.test(apelido || '') || !pj) return { ok: false, texto: 'projeto sem gerente ligado' }
  mkdirSync(pasta, { recursive: true })
  if (pausar) writeFileSync(arquivoPausa(apelido, pasta), `pausado em ${new Date().toLocaleString('pt-BR')}\n`)
  else if (existsSync(arquivoPausa(apelido, pasta))) unlinkSync(arquivoPausa(apelido, pasta))
  return { ok: true, texto: pausar ? `Gerente de ${pj.nome} pausado.` : `Gerente de ${pj.nome} ligado.` }
}

/* ---------------- registro de decisões ---------------- */

export const arquivoDecisoes = (pasta = PASTA_GERENTE) => join(pasta, 'decisoes.jsonl')

export function lerDecisoes({ pasta = PASTA_GERENTE } = {}) {
  const a = arquivoDecisoes(pasta)
  if (!existsSync(a)) return []
  return readFileSync(a, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
}

/** Como o item (título) fica guardado no registro: uma linha só, até 120 letras. */
export const itemDecisao = (item) => String(item || '').replace(/\s+/g, ' ').slice(0, 120)

/** Uma linha por decisão. unica: não repete a mesma decisão (projeto, decisão, motivo, item) no mesmo dia. */
export function registrarDecisao({ projeto, decisao, motivo, item }, { pasta = PASTA_GERENTE, agora = new Date(), unica = false } = {}) {
  const reg = { quando: agora.toISOString(), projeto, decisao, motivo: String(motivo || '').slice(0, 300), item: itemDecisao(item) }
  if (unica && lerDecisoes({ pasta }).some((d) => d.projeto === projeto && d.decisao === decisao && d.motivo === reg.motivo && d.item === reg.item && hojeISO(new Date(d.quando)) === hojeISO(agora))) return false
  mkdirSync(pasta, { recursive: true })
  appendFileSync(arquivoDecisoes(pasta), JSON.stringify(reg) + '\n')
  return true
}

const doDia = (apelido, decisao, { pasta = PASTA_GERENTE, agora = new Date() } = {}) =>
  lerDecisoes({ pasta }).filter((d) => d.projeto === apelido && d.decisao === decisao && hojeISO(new Date(d.quando)) === hojeISO(agora))
export const postasHoje = (apelido, opc) => doDia(apelido, 'pôs na fila', opc).length + doDia(apelido, 'pôs na fila (chat)', opc).length
export const respondidasHoje = (apelido, opc) => doDia(apelido, 'respondeu', opc).length
/** Títulos (como no registro) das propostas que o gerente segurou hoje ("só propôs"): ninguém as faz sem o dono,
    nem a fila nem uma sessão empurrada pelo gancho de parada (ganchos/empurrador.mjs). */
export const seguradasHoje = (apelido, opc) => new Set(doDia(apelido, 'só propôs', opc).map((d) => d.item))

/* ---------------- pasta livre ---------------- */

const pastaDaTarefa = (t) => (t.projeto ? `${t.projeto}/${t.pasta}` : t.pasta)

/** Pasta de trabalho do projeto que nenhuma tarefa "[ ]", "[~]" ou "[!]" usa. Nunca devolve a pasta principal do projeto:
    só vale pasta dentro de <projeto>/.trabalho. caminhoDe(pasta) dá o caminho completo.
    Só pastas reservadas ao gerente (nome começando com "gerente", ex.: .trabalho/gerente-1): as outras mesas
    de .trabalho/ são das sessões e dos ajudantes, e o gerente nunca trabalha nelas. */
export const PREFIXO_PASTA_GERENTE = 'gerente'
export const ehPastaDoGerente = (p) => String(p).split('/').pop().toLowerCase().startsWith(PREFIXO_PASTA_GERENTE)
/** A pasta de trabalho não tem nada próprio: sem mudança solta e com tudo já na versão oficial (origin/main). Só leitura. */
export function pastaJaNaMain(caminho) {
  if (!caminho || !existsSync(caminho)) return false
  try {
    const g = (args) => spawnSync('git', ['-C', caminho, ...args], { encoding: 'utf8', windowsHide: true, timeout: 10000 })
    const st = g(['status', '--porcelain'])
    if (st.status !== 0 || st.stdout.trim()) return false
    return g(['merge-base', '--is-ancestor', 'HEAD', 'origin/main']).status === 0
  } catch { return false }
}

/* Tarefa travada ([!]) ou esperando juntar ([~]) só segura a pasta enquanto houver trabalho dela fora da main. */
export function escolherPastaLivre(pastas, tarefasFila, { projeto, caminhoDe, jaNaMain = pastaJaNaMain } = {}) {
  const pend = new Set(tarefasFila.filter((t) => t.status === ' ').map(pastaDaTarefa))
  const presas = new Set(tarefasFila.filter((t) => ['~', '!'].includes(t.status)).map(pastaDaTarefa))
  const emUso = new Set([...pend, ...[...presas].filter((p) => !(caminhoDe && jaNaMain(caminhoDe(p))))])
  for (const p of pastas || []) {
    if (emUso.has(p)) continue
    if (!ehPastaDoGerente(p)) continue
    if (projeto && caminhoDe) {
      const c = caminhoDe(p)
      if (!c) continue
      const rel = relative(resolve(projeto.pasta), resolve(c)).replace(/\\/g, '/')
      if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split('/')[0].toLowerCase() !== '.trabalho' || rel.split('/').length < 2) continue
    }
    return p
  }
  return null
}

/**
 * Onde pôr a tarefa: a pasta livre; sem pasta livre, a 1ª pasta do gerente, esperando (Depende) as tarefas
 * que ainda a ocupam. Assim a tarefa espera na fila em vez de ser recusada. Sem pasta do gerente: null.
 */
export function pastaParaTarefa(pastas, tarefasFila, opc = {}) {
  const livre = escolherPastaLivre(pastas, tarefasFila, opc)
  if (livre) return { pasta: livre, depende: [] }
  const dele = (pastas || []).filter(ehPastaDoGerente)
  for (const p of dele) {
    if (opc.projeto && opc.caminhoDe && !opc.caminhoDe(p)) continue
    const ocupam = tarefasFila.filter((t) => [' ', '~', '!'].includes(t.status) && pastaDaTarefa(t) === p)
    if (ocupam.length) return { pasta: p, depende: [ocupam[ocupam.length - 1].id] }
  }
  return null
}

/* ---------------- CONTROLE.md ---------------- */

export const ARQ_RESPONDIDAS = (pasta) => join(pasta, 'respondidas.json')
export const lerJson = (a, padrao) => { try { return JSON.parse(readFileSync(a, 'utf8')) } catch { return padrao } }
export function gravarAtomico(arq, texto) {
  const tmp = `${arq}.tmp-${process.pid}-${Date.now()}`
  try {
    writeFileSync(tmp, texto)
    renameSync(tmp, arq)
  } catch (e) {
    // A troca falhou (arquivo aberto, só leitura...): não deixa o temporário para trás na pasta do projeto.
    try { unlinkSync(tmp) } catch { /* não chegou a existir */ }
    throw e
  }
}

/** Acrescenta UMA linha na seção "## Já decidido" (cria no fim se faltar). Não mexe em mais nada, byte a byte. */
export function acrescentarDecidido(arquivo, linha) {
  const texto = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : ''
  const eol = texto.includes('\r\n') ? '\r\n' : '\n'
  const nova = `- ${linha.replace(/\s+/g, ' ').trim()}`
  const partes = texto.split('\n')              // cada parte guarda o seu \r, se houver
  const cabeca = partes.findIndex((l) => /^##\s+j[áa]\s+decidido/i.test(l.replace(/\r$/, '')))
  let novo
  if (cabeca < 0) {
    const base = texto === '' || texto.endsWith('\n') ? texto : texto + eol
    novo = `${base}${base === '' || /\n\r?\n$/.test(base) ? '' : eol}## Já decidido${eol}${nova}${eol}`
  } else {
    let fim = partes.length
    for (let i = cabeca + 1; i < partes.length; i++) if (/^#{1,2}\s/.test(partes[i])) { fim = i; break }
    let ult = cabeca
    for (let i = cabeca + 1; i < fim; i++) if (partes[i].replace(/\r$/, '').trim() !== '') ult = i
    const r = eol === '\r\n' ? '\r' : ''
    if (ult === partes.length - 1) partes[ult] = partes[ult] + eol + nova       // seção termina no fim sem quebra de linha
    else partes.splice(ult + 1, 0, nova + r)
    novo = partes.join('\n')
  }
  gravarAtomico(arquivo, novo)
}

export const chavePergunta = (s) => normal(s).slice(0, 200)

/** Perguntas que estão mesmo esperando o dono: os itens de "## Esperando" do CONTROLE.md e as linhas do local/PERGUNTAS.md. */
export function perguntasPendentes(pj) {
  const fontes = lerFontes(pj)
  const doControle = resumoGerente({ plano: fontes.plano, controle: fontes.controle }).perguntas || []
  const doArquivo = String(fontes.perguntas || '').split('\n').map((l) => l.replace(/^[\s#>*\-\d.)]+/, '').trim()).filter((l) => l.length >= 8)
  return [...doControle, ...doArquivo].map(String)
}
const palavrasDe = (s) => new Set(normal(s).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter((w) => w.length >= 4))
/** A pergunta respondida é uma das pendentes? Vale o texto de uma dentro da outra (12 letras ou mais) ou 60% das palavras em comum. */
export function casaComPendente(pergunta, pendentes) {
  const p = normal(pergunta), wp = palavrasDe(pergunta)
  return (pendentes || []).some((x) => {
    const n = normal(x)
    if (!n || !p) return false
    if ((p.includes(n) && n.length >= 12) || (n.includes(p) && p.length >= 12)) return true
    const wx = palavrasDe(x), menor = Math.min(wp.size, wx.size)
    if (menor < 2) return false
    let comuns = 0
    for (const w of wp) if (wx.has(w)) comuns++
    return comuns / menor >= 0.6
  })
}

/* ---------------- fila: travou 2 vezes ---------------- */

const chaveTarefa = (t) => normal(String(t.item || t.titulo || '').replace(/\|/g, '/')).slice(0, 80)
export const bate = (descricao, t) => normal(descricao).includes(normal(t.titulo).slice(0, 60))

/** Quantas tarefas "[!]" da fila (já vistas, mesmo que saiam da fila) são desta mesma tarefa. Por projeto. */
function contarTravadas(apelido, t, tarefasFila, pasta) {
  const arq = join(pasta, 'travadas.json')
  const todo = lerJson(arq, {})
  const mapa = (todo[apelido] ||= {})
  const chave = chaveTarefa(t)
  const ids = new Set(mapa[chave] || [])
  const antes = ids.size
  for (const f of tarefasFila) if (f.status === '!' && bate(f.descricao, t)) ids.add(f.id)
  if (ids.size !== antes) { mapa[chave] = [...ids]; mkdirSync(pasta, { recursive: true }); gravarAtomico(arq, JSON.stringify(todo, null, 2)) }
  return ids.size
}

/** Acrescenta uma pergunta para o dono no resultado do dia (aparece em "Esperando por você"), sem repetir. */
function anotarPergunta(apelido, pergunta, { pasta, agora }) {
  const r = lerTrabalhoDoDia(apelido, { pasta, agora })
  if (!r?.ok) return
  r.perguntas = Array.isArray(r.perguntas) ? r.perguntas : []
  if (r.perguntas.some((p) => p.texto === pergunta.texto)) return
  r.perguntas.push(pergunta)
  writeFileSync(join(pasta, hojeISO(agora), `${apelido}.json`), JSON.stringify(r, null, 2))
}

/** Área da fila a partir do 1º caminho do escopo. Sempre no formato que a fila aceita (começa com letra ou número;
    só minúsculas, números, - e _; até 30): "__tests__/x" vira "tests__", ".github/x" vira "github". */
export const areaDoEscopo = (escopo) => (String(escopo?.[0] || 'geral').split(/[\\/]/)[0].toLowerCase().replace(/[^a-z0-9_-]/g, '').replace(/^[^a-z0-9]+/, '') || 'geral').slice(0, 30)
/** Caminhos do escopo que não existem na pasta do projeto. Curingas (* ? [) são ignorados; sem pasta do projeto, não confere. */
export function arquivosFaltando(pj, escopo) {
  if (!pj?.pasta) return []
  return [].concat(escopo || []).map((e) => String(e || '').trim()).filter((e) => e && !/[*?[]/.test(e))
    .filter((e) => !existsSync(absolutoNoProjeto(pj, e)))
}

/** Começo do motivo quando a fila recusou a tarefa (erro ao gravar). Com ele registrado, a tarefa não é tentada de novo no dia. */
export const ERRO_FILA = 'a fila recusou: '

/**
 * Aplica o que o gerente pode decidir sozinho no resultado de hoje de UM projeto com "gerenteAuto".
 * deps (vem da tela da fila): { filaAtiva: bool, tarefasFila(): [...], pastas: ["Projeto/pasta"], caminhoDe(pasta), adicionar({prioridade, area, pasta, descricao, escopo, maxArquivos}) -> id }
 * Devolve { postas, respondidas } ou { pulou: motivo }.
 */
export function aplicarAuto(pj, deps, { pasta = PASTA_GERENTE, agora = new Date(), pessoas = [] } = {}) {
  if (!pj?.gerenteAuto || !pj.gerente) return { pulou: 'gerenteAuto desligado' }
  if (gerentePausado(pj.apelido, { pasta })) return { pulou: 'gerente pausado' }
  const r = lerTrabalhoDoDia(pj.apelido, { pasta, agora })
  if (!r?.ok) return { pulou: 'sem resultado de hoje' }
  const opc = { pasta, agora }
  const reg = (decisao, motivo, item, unica = true) => registrarDecisao({ projeto: pj.apelido, decisao, motivo, item }, { ...opc, unica })
  let respondidas = 0, postas = 0

  // 1) perguntas simples -> CONTROLE.md
  const controle = absolutoNoProjeto(pj, pj.controle)
  const arqResp = ARQ_RESPONDIDAS(pasta)
  let pendentes = null
  for (const x of r.respostas || []) {
    try {
    const v = respostaPodeSozinha(x, pj, { pessoas })
    if (!v.ok || !controle) continue
    const todo = lerJson(arqResp, {})
    const mapa = (todo[pj.apelido] ||= {})
    const chave = chavePergunta(x.pergunta)
    if (mapa[chave]) continue
    // Só responde pergunta que está mesmo esperando o dono (CONTROLE.md ou local/PERGUNTAS.md): a IA não inventa a pergunta.
    pendentes ??= perguntasPendentes(pj)
    if (!casaComPendente(x.pergunta, pendentes)) { reg('não respondeu', 'a pergunta não está entre as pendentes (CONTROLE.md ou local/PERGUNTAS.md)', x.pergunta); continue }
    if (respondidasHoje(pj.apelido, opc) >= MAX_RESPOSTAS_DIA) { reg('não respondeu', `limite do dia (${MAX_RESPOSTAS_DIA} respostas sozinho)`, x.pergunta); break }
    acrescentarDecidido(controle, `${hojeISO(agora)} (decidido pelo gerente): ${String(x.pergunta).trim()} → ${String(x.resposta).trim()}. Motivo: ${v.motivo.replace(/[.\s]+$/, '')}`)
    mapa[chave] = { quando: agora.toISOString() }
    mkdirSync(pasta, { recursive: true })
    gravarAtomico(arqResp, JSON.stringify(todo, null, 2))
    reg('respondeu', v.motivo, x.pergunta, false)
    respondidas++
    } catch (e) { reg('não respondeu', `não consegui gravar no CONTROLE.md: ${String(e?.message || e).slice(0, 200)}`, x?.pergunta) }
  }

  // 2) tarefas -> fila. Uma tarefa que dá erro não derruba as outras: fica registrada ("não pôs") e não é tentada de novo hoje.
  const tarefas = r.tarefas || []
  const comErro = new Set(doDia(pj.apelido, 'não pôs', opc).filter((d) => String(d.motivo).startsWith(ERRO_FILA)).map((d) => d.item))
  for (let i = 0; i < tarefas.length; i++) {
    const t = tarefas[i]
    if (t.estado || comErro.has(itemDecisao(t.titulo))) continue
    try {
    const v = podeSozinho(t, pj, { pessoas })
    if (!v.ok) { reg('só propôs', v.motivo, t.titulo); continue }
    if (!deps.filaAtiva) continue                       // fila pausada: não põe nada (sem barulho)
    if (postasHoje(pj.apelido, opc) >= MAX_POR_DIA) { reg('não pôs', `limite do dia (${MAX_POR_DIA} tarefas sozinho)`, t.titulo); break }
    const faltam = arquivosFaltando(pj, t.escopo)
    if (faltam.length) {
      const lista = faltam.join(', ')
      reg('não pôs', `arquivo que não existe: ${lista}`, t.titulo)
      anotarPergunta(pj.apelido, { texto: `A tarefa “${t.titulo}” cita arquivo que não existe: ${lista}. Não pus na fila.`,
        mensagem: `Gerente: a tarefa “${t.titulo}” cita arquivo que não existe (${lista}). Qual é o caminho certo?`, sugestao: 'Corrigir o caminho no plano ou na tarefa.' }, opc)
      continue
    }
    const fila = deps.tarefasFila()
    const igual = fila.filter((f) => bate(f.descricao, t))
    const travou = contarTravadas(pj.apelido, t, fila, pasta)
    if (travou >= MAX_FALHAS) {
      reg('não pôs', `a mesma tarefa travou ${travou} vezes; parei de insistir`, t.titulo)
      anotarPergunta(pj.apelido, { texto: `A tarefa “${t.titulo}” travou ${travou} vezes e o gerente parou de insistir.`,
        mensagem: `Gerente: a tarefa “${t.titulo}” falhou ${travou} vezes na fila. Pode olhar o que travou e dizer como seguir?`, sugestao: 'Olhar o motivo do travamento na tela da fila e ajustar a tarefa.' }, opc)
      continue
    }
    if (igual.some((f) => [' ', '~', 'x'].includes(f.status))) { reg('não pôs', `já está na fila (${igual[0].id})`, t.titulo); continue }
    const onde = pastaParaTarefa(deps.pastas, fila, { projeto: pj, caminhoDe: deps.caminhoDe })
    const livre = onde?.pasta
    if (!livre) {
      reg('não pôs', 'sem pasta de trabalho livre', t.titulo)
      anotarPergunta(pj.apelido, { texto: 'Prepare uma pasta de trabalho para o gerente', mensagem: `Sessão do projeto ${pj.nome}: crie uma mesa de trabalho só para o gerente, em .trabalho/gerente-1 (git worktree a partir da main). O gerente só usa pastas com nome começando em "gerente".`, sugestao: 'Pedir à sessão do projeto para criar .trabalho/gerente-1.' }, opc)
      continue
    }
    const id = deps.adicionar({ prioridade: t.prioridade, area: areaDoEscopo(t.escopo), pasta: livre, depende: onde.depende, descricao: descricaoParaFila(t), escopo: t.escopo.join(', '), maxArquivos: String(t.maxArquivos || '') })
    // Já entrou na fila: o registro (que conta no limite do dia) não pode depender de conseguir marcar a proposta.
    try { marcarProposta(pj.apelido, i, 'na fila', { filaId: id, sozinho: true }, opc) } catch { /* a checagem "já está na fila" segura a repetição */ }
    reg('pôs na fila', `${v.motivo}; pasta ${livre}; tarefa ${id}`, t.titulo, false)
    postas++
    } catch (e) { reg('não pôs', `${ERRO_FILA}${String(e?.message || e).slice(0, 200)}`, t.titulo) }
  }
  return { postas, respondidas }
}

/* ---------------- quando rodar ---------------- */

/** Fila do projeto vazia, em qualquer dia e hora, no mínimo 30 minutos depois da última rodada ou conferência. */
export function deveRodarPorFilaVazia(agora, ultimaRodada, filaVazia, { minutos = 30 } = {}) {
  if (!filaVazia) return false
  if (ultimaRodada == null || ultimaRodada === '') return true
  const t = ultimaRodada instanceof Date ? ultimaRodada.getTime() : typeof ultimaRodada === 'number' ? ultimaRodada : Date.parse(ultimaRodada)
  if (!Number.isFinite(t)) return true
  return agora.getTime() - t >= minutos * 60000
}

/* ---------------- bloco do painel ---------------- */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const hm = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

/** Números do dia de um projeto (para o painel e os testes). */
export function resumoDoDia(pj, { pasta = PASTA_GERENTE, agora = new Date() } = {}) {
  const r = lerTrabalhoDoDia(pj.apelido, { pasta, agora })
  const todas = lerDecisoes({ pasta }).filter((d) => d.projeto === pj.apelido)
  return {
    pausado: gerentePausado(pj.apelido, { pasta }),
    postas: postasHoje(pj.apelido, { pasta, agora }), limite: MAX_POR_DIA,
    respondidas: respondidasHoje(pj.apelido, { pasta, agora }),
    custoUSD: r?.custoDiaUSD ?? r?.custoUSD ?? 0,
    ultimas: todas.slice(-5).reverse(),
  }
}

/** Dias do piloto de um projeto (mais antigo primeiro, até `dias` dias): custo e o que foi proposto em cada dia.
    Lê só local/gerente/AAAA-MM-DD/<apelido>.json e o decisoes.jsonl; não altera nada. */
export function resumoDoPiloto(pj, { pasta = PASTA_GERENTE, dias = 3 } = {}) {
  if (!pj?.apelido || !existsSync(pasta)) return []
  const decisoes = lerDecisoes({ pasta }).filter((d) => d.projeto === pj.apelido)
  return readdirSync(pasta).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().map((dia) => {
    const r = lerJson(join(pasta, dia, `${pj.apelido}.json`), null)
    if (!r) return null
    const tarefas = Array.isArray(r.tarefas) ? r.tarefas : []
    const doDiaDec = decisoes.filter((d) => hojeISO(new Date(d.quando)) === dia)
    return {
      dia, ok: !!r.ok, aviso: r.ok ? '' : String(r.aviso || ''),
      custoUSD: Number(r.custoDiaUSD ?? r.custoUSD ?? 0) || 0, rodadas: r.rodadas || 1,
      propostas: tarefas.map((t) => ({ titulo: String(t.titulo || ''), prioridade: String(t.prioridade || ''), estado: String(t.estado || '') })),
      naFila: tarefas.filter((t) => t.estado === 'na fila').length,
      agoraNao: tarefas.filter((t) => t.estado === 'agora não').length,
      respostas: Array.isArray(r.respostas) ? r.respostas.length : 0,
      perguntas: Array.isArray(r.perguntas) ? r.perguntas.length : 0,
      postasSozinho: doDiaDec.filter((d) => d.decisao === 'pôs na fila').length,
      respondidasSozinho: doDiaDec.filter((d) => d.decisao === 'respondeu').length,
    }
  }).filter(Boolean).slice(-dias)
}

/** HTML da tabela "Dias do piloto": um dia por coluna, custo e resultado lado a lado. Vazio se não há dias. */
export function blocoPiloto(pj, opc = {}) {
  const dias = resumoDoPiloto(pj, opc)
  if (!dias.length) return ''
  const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
  const total = dias.reduce((s, d) => s + d.custoUSD, 0)
  const lista = (d) => !d.ok ? `<small>Sem proposta: ${esc(d.aviso)}</small>`
    : d.propostas.length ? `<ul>${d.propostas.map((t) => `<li><small>${esc(t.titulo)}${t.prioridade ? ` <span class="chip">${esc(t.prioridade)}</span>` : ''}${t.estado ? ` — ${esc(t.estado)}` : ''}</small></li>`).join('')}</ul>`
      : '<small>Nenhuma tarefa proposta.</small>'
  const linha = (nome, f) => `<tr><th>${nome}</th>${dias.map((d) => `<td>${f(d)}</td>`).join('')}</tr>`
  return `<p><b>Dias do piloto</b> <small>(custo e resultado de cada dia; total US$ ${total.toFixed(2)})</small></p>
<div class="rolar"><table><thead><tr><th></th>${dias.map((d) => `<th>${dm(d.dia)}</th>`).join('')}</tr></thead><tbody>
${linha('Custo', (d) => `US$ ${d.custoUSD.toFixed(2)}${d.rodadas > 1 ? ` <small>(${d.rodadas} rodadas)</small>` : ''}`)}
${linha('Propostas', (d) => `${d.propostas.length}`)}
${linha('Resultado', (d) => `${d.naFila} na fila${d.postasSozinho ? ` (${d.postasSozinho} sozinho)` : ''} · ${d.agoraNao} agora não · ${d.respostas} resposta(s)${d.respondidasSozinho ? ` (${d.respondidasSozinho} decidida(s) sozinho)` : ''} · ${d.perguntas} pergunta(s) para você`)}
${linha('O que foi proposto', lista)}
</tbody></table></div>`
}

/** HTML do bloco automático do gerente (estado, botão, números do dia e últimas decisões). */
export function blocoAuto(pj, opc = {}) {
  const s = resumoDoDia(pj, opc)
  const botao = `<form method="post" action="/acao/gerente" style="display:inline"><input type="hidden" name="apelido" value="${esc(pj.apelido)}"><input type="hidden" name="acao" value="${s.pausado ? 'ligar' : 'pausar'}"><input type="hidden" name="volta" value="/p/${esc(pj.apelido)}"><button class="mini">${s.pausado ? 'Ligar gerente' : 'Pausar gerente'}</button></form>`
  const decisoes = s.ultimas.length
    ? `<ul>${s.ultimas.map((d) => `<li><small>${esc(hm(d.quando))} · <b>${esc(d.decisao)}</b>: ${esc(d.item)} — ${esc(d.motivo)}</small></li>`).join('')}</ul>`
    : '<p class="nota">Nenhuma decisão registrada ainda.</p>'
  return `<p class="acao">Gerente: <b>${s.pausado ? 'pausado' : 'ligado'}</b> ${botao}<br>Hoje: ${s.postas} de ${s.limite} tarefas postas sozinho · ${s.respondidas} pergunta(s) respondida(s) · custo estimado US$ ${Number(s.custoUSD).toFixed(2)}</p>
<p><b>Últimas decisões</b></p>${decisoes}`
}

/** Encaixa o bloco automático no HTML do bloco do gerente (só em projeto com "gerenteAuto"). */
export function comAuto(pj, html, opc = {}) {
  if (!pj?.gerenteAuto || !html) return html
  const bloco = blocoAuto(pj, opc)
  return html.replace(/<p class="acao">Piloto:[^<]*<\/p>/, '')
    .replace(/(<section id="gerente"><h2>[^<]*<\/h2>)/, `$1${bloco}`)
}

