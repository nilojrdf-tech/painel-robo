/*
 * Agenda do gerente: quando rodar, "nada novo" (sem IA) e intervalo de 60 min por limite de uso.
 * Arquivo sem importar o gerente_rodada.mjs (ele roda pela linha de comando; ciclo de importação trava a rodada).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { lerModelos, lerGasto } from '../robo/modelos.mjs'

export const INTERVALO_MIN = 30
export const INTERVALO_LIMITE_MIN = 60
export const MAX_RODADAS_DIA = 24

const hojeISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const paraMs = (x) => x instanceof Date ? x.getTime() : typeof x === 'number' ? x : Date.parse(x)

/** De novo a cada `minutos` (30), em qualquer dia e hora, contando da última conferência/rodada. Sem última: false. */
export function deveRodarDeNovo(agora, ultima, { minutos = INTERVALO_MIN } = {}) {
  if (ultima == null || ultima === '') return false
  const t = paraMs(ultima)
  if (!Number.isFinite(t)) return false
  return agora.getTime() - t >= minutos * 60000
}

// Depois de lançar a rodada de um projeto, espera no mínimo este tempo antes de lançar a dele de novo, mesmo que o
// arquivo do dia não mude (rodada que morre sem gravar era relançada a cada minuto, sem teto, e tirava a vez dos outros).
export const ESPERA_RELANCAR_MIN = 10
// Rodada que não termina (processo pendurado): depois deste tempo a fila mata o processo e libera o gerente.
export const MAX_RODADA_MIN = 15
/** Pode lançar a rodada deste projeto agora? `lancados` é um Map apelido → hora (ms) do último lançamento, em memória. */
export function podeLancar(lancados, apelido, agora = new Date(), { minutos = ESPERA_RELANCAR_MIN } = {}) {
  const t = lancados?.get?.(apelido)
  return !(Number.isFinite(t) && agora.getTime() - t < minutos * 60000)
}

/** Última vez que o gerente olhou o projeto: a maior entre a rodada (quando) e a conferência sem IA (conferidoEm). */
export function ultimaConferencia(r) {
  const ts = [r?.quando, r?.conferidoEm].map((x) => (x ? Date.parse(x) : NaN)).filter(Number.isFinite)
  return ts.length ? new Date(Math.max(...ts)).toISOString() : null
}

/** Impressão digital (função pura) do que o gerente olha: commit da main, plano, CONTROLE.md, perguntas e fila. */
export function impressaoDigital({ commit = '', plano = '', controle = '', perguntas = '', fila = '' } = {}) {
  const h = createHash('sha1')
  for (const p of [commit, plano, controle, perguntas, fila]) h.update(String(p).replace(/\r\n/g, '\n')).update('\u0000')
  return h.digest('hex')
}

/** Resumo da fila de um projeto para a digital: "id:estado" de cada tarefa (e a que está rodando). */
export const filaParaDigital = (tarefas = [], rodandoId = '') => tarefas.map((t) => `${t.id}:${t.status}`).sort().join(',') + (rodandoId ? `|rodando:${rodandoId}` : '')

/** Nada novo = já existe digital guardada e é igual à atual. */
export const nadaNovo = (anterior, atual) => !!anterior && !!atual && anterior === atual

/* ---- arquivos em local/gerente ---- */
export const arquivoDigital = (apelido, pasta) => join(pasta, `DIGITAL-${apelido}.txt`)
export const lerDigital = (apelido, pasta) => { try { return readFileSync(arquivoDigital(apelido, pasta), 'utf8').trim() } catch { return '' } }
export const gravarDigital = (apelido, pasta, d) => { mkdirSync(pasta, { recursive: true }); writeFileSync(arquivoDigital(apelido, pasta), d) }
export const registrarLog = (pasta, linha, agora = new Date()) => { try { mkdirSync(pasta, { recursive: true }); appendFileSync(join(pasta, 'rodadas.log'), `${agora.toLocaleString('pt-BR')} ${linha}\n`) } catch { /* só informação */ } }

/* ---- limite de uso ---- */
export const arquivoIntervalo60 = (pasta) => join(pasta, 'INTERVALO-60')
export const ehErroDeLimite = (t) => /rate.?limit|usage.?limit|limit reached|\b429\b|overloaded/i.test(String(t || ''))

/** Gasto de hoje passou de 80% da meta diária (local/modelos.json)? Meta 0 = sem meta. */
export function gastoPassouDe80({ agora = new Date(), modelos = lerModelos(), gasto = lerGasto() } = {}) {
  const meta = Number(modelos?.metaDiariaUSD) || 0
  if (meta <= 0) return false
  const hoje = hojeISO(agora)
  const total = gasto.filter((g) => hojeISO(new Date(g.quando)) === hoje).reduce((s, g) => s + (Number(g.custoUSD) || 0), 0)
  return total > meta * 0.8
}

export function marcarIntervalo60(pasta, motivo, agora = new Date()) {
  mkdirSync(pasta, { recursive: true })
  writeFileSync(arquivoIntervalo60(pasta), JSON.stringify({ dia: hojeISO(agora), motivo: String(motivo).slice(0, 200), quando: agora.toISOString() }))
}
/** { minutos, motivo }: 60 até o fim do dia em que o limite apareceu; depois volta a 30 (o arquivo velho é apagado). */
export function intervaloAtual(pasta, agora = new Date()) {
  const a = arquivoIntervalo60(pasta)
  if (!existsSync(a)) return { minutos: INTERVALO_MIN, motivo: '' }
  try {
    const j = JSON.parse(readFileSync(a, 'utf8'))
    if (j.dia === hojeISO(agora)) return { minutos: INTERVALO_LIMITE_MIN, motivo: String(j.motivo || '') }
    rmSync(a, { force: true })
  } catch { /* arquivo ruim: ignora */ }
  return { minutos: INTERVALO_MIN, motivo: '' }
}

/** Textos para o painel: "Última ronda às HH:MM (conferido às HH:MM: nada novo)", "Próxima por volta das HH:MM", aviso de 60 min. */
export function textosAgenda(r, pasta, agora = new Date()) {
  const hm = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
  const iv = intervaloAtual(pasta, agora)
  const ult = ultimaConferencia(r)
  let ultima = 'Ainda não rodou hoje'
  if (r?.quando) {
    ultima = `Última ronda às ${hm(r.quando)}`
    if (r.conferidoSemIA && r.conferidoEm && Date.parse(r.conferidoEm) > Date.parse(r.quando)) ultima += ` (conferido às ${hm(r.conferidoEm)}: nada novo)`
  }
  const proxima = ult ? `Próxima por volta das ${hm(new Date(Date.parse(ult) + iv.minutos * 60000).toISOString())}` : 'Próxima: assim que o robô conferir'
  const limite = iv.minutos === INTERVALO_LIMITE_MIN ? `intervalo de ${INTERVALO_LIMITE_MIN} min por causa do limite de uso${iv.motivo ? ` (${iv.motivo})` : ''}` : ''
  return { ultima, proxima, limite }
}
