#!/usr/bin/env node
/*
 * Andamento a partir de arquivos de progresso (genérico, sem dependências, Node 20+).
 * Junta (a) tarefas AUTOMÁTICAS (<pasta de progresso>/<nome>.txt, última linha "etapa N de M | texto") com
 * (b) tarefas À MÃO (andamento-fonte.json), calcula o caminho crítico (PERT/CPM) e grava o painel.json
 * (arquivo temporário + renomear). Pasta de progresso: --progresso, ou a variável PROGRESSO_DIR, ou local/progresso.
 * Uso: node ferramentas/andamento_progresso.mjs [--loop] [--so-calcular] [--fonte arq] [--saida arq] [--progresso pasta]
 */
import { readFileSync, writeFileSync, renameSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, dirname, basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PROGRESSO_PADRAO = () => resolve(process.env.PROGRESSO_DIR || join(process.cwd(), 'local', 'progresso'))
export const VELHO_MIN = 45
const TOTAL_PADRAO = 60

const p2 = (n) => String(n).padStart(2, '0')
export const tempo = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`)

function lerJson(arq, padrao) {
  try { return JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, '')) } catch { return padrao }
}

/** Tarefas automáticas: uma por arquivo .txt da pasta de progresso. */
export function lerAutomaticas({ dirProgresso, config = {}, agora = Date.now() }) {
  const lista = []
  let arquivos = []
  try { arquivos = readdirSync(dirProgresso).filter((f) => f.endsWith('.txt')) } catch { /* sem pasta */ }
  for (const f of arquivos) {
    const id = basename(f, '.txt')
    const cfg = config[id] || {}
    if (cfg.ignorar) continue
    const arq = join(dirProgresso, f)
    let texto = '', mtime = agora
    try { texto = readFileSync(arq, 'utf8'); mtime = statSync(arq).mtimeMs } catch { continue }
    const ultima = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() || ''
    const m = ultima.match(/^etapa\s+(\d+)\s+de\s+(\d+)\s*\|\s*(.*)$/i)
    if (!m) continue
    const N = Number(m[1]), M = Math.max(1, Number(m[2])), msg = m[3].trim()
    const total = Number(cfg.duracao_total) || TOTAL_PADRAO
    const nome = cfg.nome || id
    const dep = [...(cfg.depende_de || [])]
    if (/\b(pronto|conclu[ií]d[oa])\b/i.test(msg) && !/travou|bloquead/i.test(msg)) continue // pronto: sai da lista
    const parado = Math.max(0, Math.round((agora - mtime) / 60000))
    const base = { id, nome, depende_de: dep, auto: true }
    const falta = Math.max(1, Math.round((1 - Math.min(N, M) / M) * total))
    if (/travou|bloquead/i.test(msg)) { lista.push({ ...base, situacao: 'dono', percentual: 0, estado: msg, duracao: falta, previsao: 'travada: precisa de você' }); continue }
    if (parado > VELHO_MIN) { lista.push({ ...base, situacao: 'dono', percentual: 0, estado: `sem novidade há ${parado} min: ajudante pode ter travado`, duracao: falta, previsao: 'confira o ajudante' }); continue }
    lista.push({ ...base, situacao: 'trabalhando', percentual: Math.min(90, Math.round((Math.min(N, M) / M) * 100)), estado: msg, duracao: falta })
  }
  return lista
}

/** Tira ligações  return lista
}

/** Tira ligações a ids inexistentes e ciclos. Devolve { tarefas, avisos }. */
export function limparLigacoes(tarefas, silenciosos = new Set()) {
  const avisos = []
  const ids = new Set(tarefas.map((t) => t.id))
  const lista = tarefas.map((t) => ({ ...t, depende_de: [...new Set(t.depende_de || [])].filter((d) => {
    if (d === t.id) { avisos.push(`${t.id} depende de si mesma (ligação ignorada)`); return false }
    if (!ids.has(d)) { if (!silenciosos.has(d)) avisos.push(`${t.id} depende de "${d}", que não existe (ligação ignorada)`); return false }
    return true
  }) }))
  const porId = new Map(lista.map((t) => [t.id, t]))
  const estado = new Map()
  const visitar = (id) => {
    estado.set(id, 1)
    const t = porId.get(id)
    t.depende_de = t.depende_de.filter((d) => {
      if (estado.get(d) === 1) { avisos.push(`círculo entre ${id} e ${d} (ligação ${id} -> ${d} ignorada)`); return false }
      if (!estado.get(d)) visitar(d)
      return true
    })
    estado.set(id, 2)
  }
  for (const id of porId.keys()) if (!estado.get(id)) visitar(id)
  return { tarefas: lista, avisos }
}

/** PERT/CPM. duracao = minutos que faltam. Adiada fica fora do prazo final. */
export function calcularPert(tarefas) {
  const porId = new Map(tarefas.map((t) => [t.id, { ...t, duracao: Math.max(0, Math.round(Number(t.duracao) || 0)), depende_de: [...t.depende_de] }]))
  const ordem = [], visto = new Set()
  const visitar = (id) => { if (visto.has(id)) return; visto.add(id); for (const d of porId.get(id).depende_de) visitar(d); ordem.push(id) }
  for (const id of porId.keys()) visitar(id)
  for (const id of ordem) {
    const t = porId.get(id)
    t.ES = Math.max(0, ...t.depende_de.map((d) => porId.get(d).EF))
    t.EF = t.ES + t.duracao
  }
  const T = Math.max(0, ...[...porId.values()].filter((t) => !t.adiada).map((t) => t.EF))
  const suc = new Map([...porId.keys()].map((id) => [id, []]))
  for (const t of porId.values()) for (const d of t.depende_de) suc.get(d).push(t.id)
  for (const id of [...ordem].reverse()) {
    const t = porId.get(id)
    const s = suc.get(id).map((x) => porId.get(x)).filter((x) => !x.adiada)
    t.LF = s.length ? Math.min(...s.map((x) => x.LS)) : T
    t.LS = t.LF - t.duracao
    t.folga = t.adiada ? null : t.LS - t.ES
    t.critica = !t.adiada && t.folga === 0 && t.duracao > 0
    t.libera = suc.get(id).length
  }
  return { tarefas: [...porId.values()], T }
}

const grupo = (t) => (t.adiada ? 3 : t.critica ? 0 : t.libera ? 1 : 2)

/** Monta o objeto do painel.json (formato fixo lido pelo painel lateral). */
export function montarPainel(tarefasBrutas, { agora = new Date(), avisos = [], silenciosos = new Set(), concluidas = 0 } = {}) {
  const limpo = limparLigacoes(tarefasBrutas, silenciosos)
  const { tarefas, T } = calcularPert(limpo.tarefas)
  const porId = new Map(tarefas.map((t) => [t.id, t]))
  const lista = tarefas.filter((t) => t.situacao !== 'pronto' && !(Number(t.percentual) >= 100))
    .sort((a, b) => grupo(a) - grupo(b) || a.ES - b.ES || (a.folga ?? 0) - (b.folga ?? 0) || String(a.id).localeCompare(String(b.id)))
  const numero = new Map(lista.map((t, i) => [t.id, i + 1]))
  const off = -agora.getTimezoneOffset(), sinal = off >= 0 ? '+' : '-'
  const referencia = `${agora.getFullYear()}-${p2(agora.getMonth() + 1)}-${p2(agora.getDate())}T${p2(agora.getHours())}:${p2(agora.getMinutes())}:00${sinal}${p2(Math.floor(Math.abs(off) / 60))}:${p2(Math.abs(off) % 60)}`
  const marcos = []
  marcos.push({ nome: 'Tudo pronto — hora final', minutos: T })
  const decisoes = lista.filter((t) => t.situacao === 'dono' && t.critica).map((t) => t.id)
  const partes = []
  if (decisoes.length) partes.push(`Assume que você responde logo: ${decisoes.join(', ')}`)
  if (limpo.avisos.length || avisos.length) partes.push(`Atenção: ${[...avisos, ...limpo.avisos].join('; ')}`)
  // Geral = (concluídas×100 + soma dos percentuais visíveis) ÷ (concluídas + visíveis): tarefa pronta sai da lista mas continua contando.
  const visiveis = lista.map((t) => (t.situacao === 'dono' ? 0 : Math.max(0, Math.min(99, Math.round(Number(t.percentual) || 0)))))
  const geral = concluidas + visiveis.length ? Math.round((concluidas * 100 + visiveis.reduce((x, y) => x + y, 0)) / (concluidas + visiveis.length)) : 100
  return {
    concluidas,
    geral,
    atualizado: `${p2(agora.getDate())}/${p2(agora.getMonth() + 1)} ${p2(agora.getHours())}:${p2(agora.getMinutes())}`,
    referencia,
    marcos,
    aviso: partes.join('. '),
    tarefas: lista.map((t) => {
      const deps = t.depende_de.filter((d) => numero.has(d)).map((d) => numero.get(d))
      const dono = t.situacao === 'dono'
      const semFolga = t.adiada || t.critica || dono || t.situacao === 'trabalhando'
      const extra = semFolga ? '' : ` · ${deps.length ? '' : 'pode começar já · '}folga de ${tempo(t.folga)}`
      const previsao = t.previsao || (t.adiada ? 'adiado até você pedir'
        : dono ? 'responda e libera'
        : t.situacao === 'trabalhando' ? (t.duracao > 0 ? `falta ~${tempo(t.duracao)}` : 'em andamento')
        : deps.length ? `~${tempo(t.duracao)} depois do item ${deps.join(', ')}` : `~${tempo(t.duracao)}`)
      return {
        nome: `${numero.get(t.id)}. ${t.critica ? '⚡ ' : ''}${t.nome}`,
        percentual: dono ? 0 : Math.max(0, Math.min(99, Math.round(Number(t.percentual) || 0))),
        situacao: ['trabalhando', 'fila', 'dono', 'pronto'].includes(t.situacao) ? t.situacao : 'fila',
        estado: `${t.estado || ''}${extra}`.replace(/^ · /, ''),
        previsao,
        ...(t.critica ? { critica: true } : {}),
        ...(deps.length ? { depende_de: deps } : {}),
      }
    }),
  }
}

/** Lê tudo e devolve o painel (sem gravar). */
export function gerarPainel({ dirProgresso = PROGRESSO_PADRAO(), fonteArq, agora = new Date() } = {}) {
  fonteArq = fonteArq || join(dirProgresso, 'andamento-fonte.json')
  const fonte = lerJson(fonteArq, null)
  const avisos = []
  if (!fonte) avisos.push(`não consegui ler ${basename(fonteArq)} (só automáticas)`)
  const config = fonte?.automaticas || {}
  const auto = lerAutomaticas({ dirProgresso, config, agora: agora.getTime() })
  const manuais = (fonte?.tarefas || []).filter((t) => t && t.id && t.situacao !== 'pronto').map((t) => ({
    id: String(t.id), nome: t.nome || t.id, situacao: t.situacao || 'fila', duracao: Number(t.duracao) || 0,
    depende_de: t.depende_de || [], estado: t.estado || '', percentual: t.percentual, adiada: !!t.adiada, previsao: t.previsao,
  }))
  const idsAuto = new Set(auto.map((t) => t.id))
  const manuaisSemRepetir = manuais.filter((t) => { if (idsAuto.has(t.id)) { avisos.push(`id repetido "${t.id}" (valeu a automática)`); return false } return true })
  // ids de pastas conhecidas que já terminaram não geram aviso
  const silenciosos = new Set([...Object.keys(config), ...(fonte?.tarefas || []).map((t) => t.id)])
  const todas = [...auto, ...manuaisSemRepetir].map((t) => ({ ...t, depende_de: t.depende_de || [] }))
  const concluidas = (Number(fonte?.concluidas_base) || 0) + (fonte?.tarefas || []).filter((t) => t && t.situacao === 'pronto').length
  return montarPainel(todas, { agora, avisos, silenciosos, concluidas })
}

/** Grava em temporário e renomeia. */
export function gravarAtomico(arq, obj) {
  const tmp = `${arq}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(obj, null, 2))
  renameSync(tmp, arq)
}

function argValor(args, nome) { const i = args.indexOf(nome); return i >= 0 ? args[i + 1] : undefined }

function principal(args) {
  const dirProgresso = argValor(args, '--progresso') ? resolve(argValor(args, '--progresso')) : PROGRESSO_PADRAO()
  const fonteArq = argValor(args, '--fonte') ? resolve(argValor(args, '--fonte')) : undefined
  const saida = argValor(args, '--saida') ? resolve(argValor(args, '--saida')) : join(dirProgresso, 'painel.json')
  const soCalcular = args.includes('--so-calcular')
  const uma = () => {
    try {
      const painel = gerarPainel({ dirProgresso, fonteArq })
      if (soCalcular) console.log(JSON.stringify(painel, null, 2))
      else { gravarAtomico(saida, painel); console.log(`${painel.atualizado} painel gravado: ${painel.tarefas.length} tarefas`) }
    } catch (e) { console.error(`erro (segue no próximo ciclo): ${e.message}`) }
  }
  uma()
  if (args.includes('--loop') && !soCalcular) setInterval(uma, 30000)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) principal(process.argv.slice(2))
