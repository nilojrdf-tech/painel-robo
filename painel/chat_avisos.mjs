/*
 * Chat com o robô, ETAPA 3 de 3: PUXAR CONVERSA. O robô escreve sozinho no chat do projeto (mensagem "aviso" ou "robo")
 * quando: (1) terminou algo importante, (2) algo travou, (3) uma sessão parou, (4) precisa do dono.
 * Custo zero: não chama o Claude; os textos são montados aqui, curtos e com o que fazer.
 *
 * ONDE RODA: no painel-servidor.mjs, num setInterval de 60 s (varrerTudo). Fica no servidor e não na tela da fila de
 * propósito: o servidor é o que fica ligado o tempo todo e roda mesmo sem nenhuma página aberta.
 *
 * Regras:
 *  - cada evento tem uma chave ("fila:T12:x", "empurrao:<sessão>:<quando>"...) guardada em local/chat/avisados.json:
 *    nunca avisa duas vezes a mesma coisa;
 *  - primeira passada (ainda não existe avisados.json): eventos com mais de 12 h, e os que não têm hora (estado atual da
 *    fila, itens do CONTROLE.md), só viram "já visto", sem aviso, para não inundar o chat ao ligar;
 *  - os avisos novos de cada projeto viram UMA mensagem só por passada: um aviso sai como está; vários saem juntos,
 *    numa lista curta (uma linha cada). No máximo 10 mensagens por projeto por hora; passado o limite, os avisos
 *    esperam (não são marcados como vistos) e entram juntos na próxima mensagem;
 *  - cada aviso fica em local/chat/registro.jsonl: { evento: "aviso", chave, motivo };
 *  - INTERRUPTOR: o arquivo local/chat/AVISOS-DESLIGADOS (pode estar vazio) desliga tudo; apague para ligar.
 * Erros do próprio chat já viram aviso na conversa (chat.mjs), por isso não são repetidos aqui.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { lerProjetos, absolutoNoProjeto } from './projetos.mjs'
import { lerControle } from './gerente.mjs'
import { PASTA_GERENTE, lerTrabalhoDoDia } from './gerente_rodada.mjs'
import { lerDecisoes } from './gerente_auto.mjs'
import { pastasRobo } from './robo.mjs'
import { gh } from './leitura.mjs'
import { lerEmpurroes } from './empurroes.mjs'
import { lerAtividade, doProjeto } from './atividade.mjs'
import { pastaChat, guardarMensagem, registrar, tarefasDoProjeto, lerCartoes, estadoDoCartao, conversaValida } from './chat.mjs'

export const MAX_POR_HORA = 10
export const IDADE_MAX_PRIMEIRA_MS = 12 * 3600 * 1000
export const CARTAO_LEMBRAR_MS = 2 * 3600 * 1000
export const INTERRUPTOR = 'AVISOS-DESLIGADOS'
const GUARDAR_DIAS = 30

const corta = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t }
const hash = (s) => createHash('sha1').update(String(s ?? '')).digest('hex').slice(0, 8)
const lerTexto = (arq) => { try { return existsSync(arq) ? readFileSync(arq, 'utf8') : '' } catch { return '' } }
const ms = (v) => { const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? t : null }
const duracaoTxt = (m) => { const min = Math.max(1, Math.round(m / 60000)); return min < 60 ? `${min} min` : `${Math.round(min / 60)} h` }

export const arquivoAvisados = (pasta) => join(pasta || pastaChat(), 'avisados.json')
export const lerAvisados = (pasta) => { try { const j = JSON.parse(lerTexto(arquivoAvisados(pasta))); return j && typeof j.chaves === 'object' ? j : null } catch { return null } }
function gravarAvisados(pasta, estado) {
  mkdirSync(pasta, { recursive: true })
  const a = arquivoAvisados(pasta)
  writeFileSync(a + '.tmp', JSON.stringify(estado, null, 2)); renameSync(a + '.tmp', a)
}
export const avisosDesligados = (pasta) => existsSync(join(pasta || pastaChat(), INTERRUPTOR))

/* ---------------- os eventos (cada um: { chave, conversa, tipo, texto, quando (ms ou null), motivo }) ---------------- */

export function coletarEventos(p, { agora, dados, pastaGerente, deps }) {
  const ev = []
  const add = (chave, tipo, texto, quando, motivo) => ev.push({ chave, conversa: p.apelido, tipo, texto, quando: ms(quando), motivo })

  // fila: concluída (1), travou (2), pronta para revisar (4)
  const fila = deps.fila ? deps.fila(p) : tarefasDoProjeto(p, { dados })
  for (const t of fila) {
    const o = corta(t.descricao, 110)
    if (t.status === 'concluída') add(`fila:${t.id}:x`, 'robo', `Terminei a tarefa ${t.id}${o ? `: ${o}` : ''}. Veja na fila.`, null, 'tarefa da fila concluída')
    else if (t.status === 'travou') add(`fila:${t.id}:!:${hash(t.motivo)}`, 'aviso', `A tarefa ${t.id} travou${t.motivo ? `: ${corta(t.motivo, 200)}` : ''}. Veja na fila.`, null, 'tarefa da fila travou')
    else if (t.status === 'aguardando você') add(`fila:${t.id}:~`, 'aviso', `A tarefa ${t.id} está pronta e espera a sua revisão. Veja na fila.`, null, 'tarefa da fila esperando o dono')
  }

  // rodada do gerente: terminou com tarefas postas (1), deu erro (2), perguntas (4)
  const r = (deps.rodada || lerTrabalhoDoDia)(p.apelido, { pasta: pastaGerente, agora })
  if (r && r.quando) {
    if (r.ok === false) add(`rodadaerro:${p.apelido}:${r.quando}`, 'aviso', `A rodada do gerente deu erro: ${corta(r.aviso || 'motivo desconhecido', 200)}. Veja no painel.`, r.quando, 'erro na rodada do gerente')
    else {
      const postas = (r.tarefas || []).filter((t) => t.estado === 'na fila').length
      if (postas > 0) add(`rodada:${p.apelido}:${r.quando}`, 'robo', `O gerente terminou a rodada e pôs ${postas} ${postas === 1 ? 'tarefa' : 'tarefas'} na fila. Veja na fila.`, r.quando, 'rodada do gerente com tarefas na fila')
    }
    for (const q of r.perguntas || []) add(`pergunta:${p.apelido}:${hash(q.texto)}`, 'aviso', `O gerente tem uma pergunta para você: ${corta(q.texto, 220)}. Responda aqui.`, r.quando, 'pergunta do gerente')
  }

  // gerente parou: limite do dia ou "travou 2 vezes" (2)
  for (const d of deps.decisoes ? deps.decisoes(p) : lerDecisoes({ pasta: pastaGerente })) {
    if (d.projeto !== p.apelido || d.decisao !== 'não pôs' || !/^limite do dia|travou \d+ vezes/.test(d.motivo || '')) continue
    add(`gerente:${p.apelido}:${d.quando}:${hash(d.item)}`, 'aviso', `O gerente parou: ${corta(d.motivo, 160)}${d.item ? ` (${corta(d.item, 80)})` : ''}. Veja na fila.`, d.quando, 'gerente parou')
  }

  // sessões paradas (3): o empurrador deixou parar por depender do dono ou por limite; sessão sem resposta
  const emp = deps.empurroes ? deps.empurroes(p) : lerEmpurroes({ dias: 2, projeto: p.apelido, agora })
  for (const e of emp) {
    if (e.decisao !== 'deixou') continue
    const curta = String(e.sessao || '').slice(0, 8)
    if (e.motivo === 'o que resta depende do dono') add(`empurrao:${e.sessao}:${e.quando}`, 'aviso', `Uma sessão (${curta}) parou porque o que resta depende de você. Responda aqui.`, e.quando, 'sessão parou: depende do dono')
    else if (e.motivo === 'limite') add(`empurrao:${e.sessao}:${e.quando}`, 'aviso', `Uma sessão (${curta}) parou: já foi empurrada muitas vezes e o limite foi atingido. Veja no painel.`, e.quando, 'sessão parou: limite')
  }
  for (const f of deps.fantasmas ? deps.fantasmas(p) : fantasmasDe(p, agora)) {
    const ultimo = f.ultimo ?? (ms(agora) - (f.semEventoMs || 0))
    add(`sessao:${f.sessao}:${f.desc ? hash(f.desc) + ':' : ''}${ultimo}`, 'aviso', `Uma sessão${f.tipo === 'subagente' ? ' (ajudante)' : ''} do projeto parou de responder há ${duracaoTxt(f.semEventoMs || 0)}. Veja em "Sessões do Claude" no painel.`, ultimo, 'sessão sem resposta')
  }

  // precisa do dono (4): itens do CONTROLE.md
  const ctl = deps.esperando ? deps.esperando(p) : (() => { try { return lerControle(lerTexto(absolutoNoProjeto(p, p.controle))).esperando } catch { return [] } })()
  for (const item of ctl) add(`espera:${p.apelido}:${hash(item)}`, 'aviso', `Tem uma coisa esperando você: ${corta(item, 220)}. Veja no painel.`, null, 'item novo em "Esperando por você"')

  // PR juntado (1)
  for (const pr of (deps.prs && deps.prs[p.apelido]) || []) add(`pr:${p.apelido}:${pr.numero}`, 'robo', `O PR #${pr.numero} foi juntado: ${corta(pr.titulo, 120)}.`, pr.mergedAt, 'PR juntado')
  return ev
}

function fantasmasDe(p, agora) {
  try {
    const r = lerAtividade({ agora })
    if (!r || r.ausente || r.erro) return []
    const meu = doProjeto(p)
    return r.fantasmas.filter(meu)
  } catch { return [] }
}

/** Cartões que continuam esperando o dono depois de 2 h (4). Um por cartão. */
function eventosDeCartoes(lista, { pasta, agora }) {
  const ev = []
  const cartoes = lerCartoes(pasta)
  for (const [id, c] of Object.entries(cartoes)) {
    if (estadoDoCartao(c, agora) !== 'aguardando' || !conversaValida(c.conversa, lista)) continue
    const criado = ms(c.criado)
    if (criado == null || ms(agora) - criado < CARTAO_LEMBRAR_MS) continue
    ev.push({ chave: `cartao:${id}`, conversa: c.conversa, tipo: 'aviso', quando: criado, motivo: 'cartão esperando decisão',
      texto: `O cartão “${corta(c.descricao, 140)}” espera a sua decisão há ${duracaoTxt(ms(agora) - criado)}. Confirme ou cancele aqui.` })
  }
  return ev
}

/* ---------------- a varredura ---------------- */

/**
 * Uma passada. Pura sobre as pastas dadas (os testes passam pastas temporárias e funções falsas em `deps`):
 *   deps: { lista, dados, pastaGerente, pasta (do chat), fila(p), rodada(apelido, opc), decisoes(p), empurroes(p),
 *           fantasmas(p), esperando(p), prs: { apelido: [{ numero, titulo, mergedAt }] } }
 * Devolve { desligado } ou { enviados, extras, primeira }.
 */
export function varrer({ agora = new Date(), deps = {} } = {}) {
  const pasta = deps.pasta || pastaChat()
  if (avisosDesligados(pasta)) return { desligado: true, enviados: 0 }
  const lista = deps.lista || lerProjetos().lista
  const dados = deps.dados || pastasRobo().dados
  const pastaGerente = deps.pastaGerente || PASTA_GERENTE
  const t0 = ms(agora)
  const estado = lerAvisados(pasta) || { iniciado: null, chaves: {} }
  const primeira = !estado.iniciado
  if (primeira) estado.iniciado = new Date(t0).toISOString()

  let eventos = []
  for (const p of lista) { try { eventos.push(...coletarEventos(p, { agora: new Date(t0), dados, pastaGerente, deps })) } catch { /* um projeto com problema não trava os outros */ } }
  try { eventos.push(...eventosDeCartoes(lista, { pasta, agora: new Date(t0) })) } catch { /* sem cartões */ }

  const novos = []
  const vistos = new Set()
  for (const e of eventos) {
    if (estado.chaves[e.chave] || vistos.has(e.chave)) continue
    vistos.add(e.chave)
    // primeira passada: velho (mais de 12 h) ou sem hora = só marca como visto
    if (primeira && (e.quando == null || t0 - e.quando > IDADE_MAX_PRIMEIRA_MS)) { estado.chaves[e.chave] = new Date(t0).toISOString(); continue }
    novos.push(e)
  }
  novos.sort((a, b) => (a.quando ?? t0) - (b.quando ?? t0))

  // limite por projeto por hora (conta os avisos já registrados na última hora)
  const naHora = {}
  const vistasMsg = new Set() // avisos gravados no mesmo instante saíram na mesma mensagem
  for (const l of lerTexto(join(pasta, 'registro.jsonl')).split('\n')) {
    if (!l.includes('"aviso"')) continue
    try { const r = JSON.parse(l); if (r.evento === 'aviso' && t0 - Date.parse(r.quando) < 3600_000) { const k = r.conversa + '|' + r.quando; if (!vistasMsg.has(k)) { vistasMsg.add(k); naHora[r.conversa] = (naHora[r.conversa] || 0) + 1 } } } catch { /* linha ruim */ }
  }
  let enviados = 0, extras = 0, mensagens = 0
  const porConversa = new Map()
  for (const e of novos) { if (!porConversa.has(e.conversa)) porConversa.set(e.conversa, []); porConversa.get(e.conversa).push(e) }
  for (const [conversa, evs] of porConversa) {
    // passou do limite de mensagens na hora: espera (sem marcar como visto) e entra na próxima mensagem
    if ((naHora[conversa] || 0) >= MAX_POR_HORA) { extras += evs.length; continue }
    for (const e of evs) estado.chaves[e.chave] = new Date(t0).toISOString()
    const curto = (s) => { const x = String(s).replace(/\s+/g, ' ').trim(); return x.length > 110 ? x.slice(0, 107) + '…' : x }
    const msg = evs.length === 1 ? { tipo: evs[0].tipo, texto: evs[0].texto }
      : { tipo: 'aviso', texto: `${evs.length} avisos:\n${evs.map((e) => '• ' + curto(e.texto)).join('\n')}` }
    guardarMensagem(conversa, msg, { pasta, agora: new Date(t0) })
    for (const e of evs) registrar(conversa, 'aviso', { chave: e.chave, motivo: e.motivo }, { pasta, agora: new Date(t0) })
    naHora[conversa] = (naHora[conversa] || 0) + 1
    enviados += evs.length; mensagens++
  }

  // esquece chaves antigas (mais de 30 dias)
  for (const [k, q] of Object.entries(estado.chaves)) if (t0 - Date.parse(q) > GUARDAR_DIAS * 86400_000) delete estado.chaves[k]
  gravarAvisados(pasta, estado)
  return { enviados, extras, mensagens, primeira }
}

/* ---------------- a chamada do servidor (a cada minuto) ---------------- */

const ultimoPr = new Map()
const PR_A_CADA_MS = 10 * 60_000
/** PRs juntados (gh, no máximo a cada 10 min por projeto; só projetos que buscam novidades). Falhou: lista vazia. */
async function prsJuntados(lista, agora) {
  const saida = {}
  for (const p of lista) {
    if (!p.github || p.buscarNovidades === false) continue
    const c = ultimoPr.get(p.apelido)
    if (c && agora - c.quando < PR_A_CADA_MS) { saida[p.apelido] = c.prs; continue }
    let prs = []
    try {
      const r = await gh(['pr', 'list', '--state', 'merged', '--limit', '5', '--json', 'number,title,mergedAt'], p.github, 6000)
      if (r.ok) prs = JSON.parse(r.saida || '[]').map((x) => ({ numero: x.number, titulo: x.title, mergedAt: x.mergedAt }))
    } catch { /* sem gh: segue sem */ }
    ultimoPr.set(p.apelido, { quando: agora, prs })
    saida[p.apelido] = prs
  }
  return saida
}

export async function varrerTudo({ agora = new Date() } = {}) {
  if (avisosDesligados()) return { desligado: true, enviados: 0 }
  const lista = lerProjetos().lista
  return varrer({ agora, deps: { lista, prs: await prsJuntados(lista, agora.getTime()) } })
}
