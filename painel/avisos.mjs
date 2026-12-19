/*
 * Avisos antigos do "Esperando por você" e do "Trabalhando agora".
 * O painel só ESCONDE na tela o aviso que já não vale; nunca altera o CONTROLE.md nem outro arquivo
 * dos projetos. A única gravação é a marcação "Já resolvi", em local/painel/resolvidos.json do PainelRobô
 * (pasta trocável por PAINEL_RESOLVIDOS nos testes).
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
export const pastaResolvidos = () => resolve(process.env.PAINEL_RESOLVIDOS || join(RAIZ, 'local', 'painel'))
const arquivo = () => join(pastaResolvidos(), 'resolvidos.json')
export const DIA_MS = 86_400_000
export const DIAS_VELHO = 3
const MAX_MARCAS = 500

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/* Data escrita no texto ("18/12", "18/12/2026", com "às 14:30" opcional). Sem hora, vale o fim do dia
   (assim um aviso do próprio dia só some em reinício feito depois dele, no dia seguinte). */
export function dataDoTexto(texto, agora = Date.now()) {
  const m = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/.exec(String(texto ?? ''))
  if (!m) return null
  // "Fase 7/8", "etapa 2/3", "itens 3/5" são contagens, não datas: palavra de contagem logo antes, ou "N/M feitos" logo depois.
  const antes = String(texto).slice(Math.max(0, m.index - 14), m.index), depois = String(texto).slice(m.index + m[0].length, m.index + m[0].length + 12)
  if (!m[3] && (/(fases?|etapas?|passos?|itens?|partes?|tarefas?|n[ºo°]|#)\s*$/i.test(antes) || /^\s*(feit|conclu|pront|ok\b)/i.test(depois))) return null
  const dia = Number(m[1]), mes = Number(m[2])
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null
  const hoje = new Date(agora)
  let ano = m[3] ? Number(m[3]) : hoje.getFullYear()
  if (ano < 100) ano += 2000
  const hm = /(?:às|as|,|\s)\s*(\d{1,2})[:h](\d{2})\b/i.exec(String(texto).slice(m.index + m[0].length, m.index + m[0].length + 14))
  const mk = (a) => hm ? new Date(a, mes - 1, dia, Number(hm[1]), Number(hm[2]), 0, 0) : new Date(a, mes - 1, dia, 23, 59, 59, 999)
  let d = mk(ano)
  if (!m[3] && d.getTime() > agora + DIA_MS) d = mk(ano - 1)
  return Number.isNaN(d.getTime()) ? null : d.getTime()
}

export const chaveAviso = (apelido, titulo, texto = '') =>
  `${apelido}|${semAcento(`${titulo} ${texto}`).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 240)}`

/* Entregas que o aviso pede para juntar (todas as que aparecem depois de "juntar"). */
export function prsParaJuntar(texto) {
  const t = String(texto ?? '')
  if (!/\bjuntar\b/i.test(t)) return []
  const r = []
  for (const m of t.matchAll(/\b(?:PR|entrega|pull request)s?\s*#?\s*(\d+)/gi)) r.push(Number(m[1]))
  return r
}
export const pedeReiniciarPainel = (texto) => /\breiniciar\b[^.]*\bpainel\b/i.test(String(texto ?? ''))

/* ctx: { agora, juntados: Set|null (null = sem GitHub: não esconde), inicioPainel, mtime }.
   Devolve { esconder: motivo|null, velha: boolean }. */
export function avaliarAviso(aviso, ctx) {
  const agora = ctx.agora ?? Date.now()
  const todo = `${aviso.titulo || ''} ${aviso.texto || ''}`
  const dataTexto = dataDoTexto(todo, agora)
  const dataAviso = dataTexto ?? ctx.mtime ?? null
  let esconder = null
  const prs = prsParaJuntar(todo)
  if (prs.length && ctx.juntados && prs.every((n) => ctx.juntados.has(n))) esconder = `entrega ${prs.join(', ')} já juntada`
  else if (pedeReiniciarPainel(todo) && ctx.inicioPainel && dataAviso && ctx.inicioPainel > dataAviso) esconder = 'painel já reiniciado depois do aviso'
  const idade = dataTexto != null ? Math.floor((agora - dataTexto) / DIA_MS) : null
  const velha = (idade != null && idade >= DIAS_VELHO) || (aviso.parada != null && aviso.parada >= DIAS_VELHO)
  return { esconder, velha }
}

/* Tarefa de "## Trabalhando agora" de um dia que já passou. */
export function tarefaDeOutroDia(t, agora = Date.now()) {
  const ini0 = new Date(agora); ini0.setHours(0, 0, 0, 0)
  if (t.inicio && t.inicio < ini0.getTime()) return true
  const dt = dataDoTexto(`${t.pasta || ''} ${t.oque || ''}`, agora)
  return dt != null && dt < ini0.getTime()
}

/* ---------- marcação "Já resolvi" ---------- */
export function lerResolvidos() {
  try { const j = JSON.parse(readFileSync(arquivo(), 'utf8').replace(/^\uFEFF/, '')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {} } catch { return {} }
}
function gravar(obj) {
  mkdirSync(pastaResolvidos(), { recursive: true })
  const chaves = Object.keys(obj)
  if (chaves.length > MAX_MARCAS) for (const k of chaves.sort((a, b) => (obj[a].quando || 0) - (obj[b].quando || 0)).slice(0, chaves.length - MAX_MARCAS)) delete obj[k]
  const tmp = arquivo() + '.tmp'
  writeFileSync(tmp, JSON.stringify(obj, null, 2)); renameSync(tmp, arquivo())
}
export function marcarResolvido(apelido, titulo, texto, agora = Date.now()) {
  const chave = chaveAviso(apelido, titulo, texto)
  const o = lerResolvidos()
  o[chave] = { projeto: apelido, titulo: String(titulo).slice(0, 200), quando: agora, data: new Date(agora).toISOString() }
  gravar(o)
  return chave
}
export function desfazerResolvido(chave) {
  const o = lerResolvidos()
  if (!(chave in o)) return false
  delete o[chave]; gravar(o); return true
}
