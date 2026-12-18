/*
 * Quanto de cada fase do plano já foi feito (só leitura, lógica pura).
 *  1. O que o PLANO marca: item com [x], "Feito.", "Já feito" ou "Feito em". Se ao menos um item da fase
 *     estiver marcado, porcentagem = itens marcados ÷ itens da fase (fonte "plano").
 *  2. Senão, o ARQUIVO DE ESTADO do projeto (campo "estado" do projetos.json): listas feito:[...] e
 *     falta:[...] da fase ("Fase N"). Porcentagem = feito ÷ (feito + falta) (fonte "estado").
 *  3. Sem nenhuma das duas: "—" (fonte "nenhuma").
 * O arquivo de estado nunca é executado: um leitor pequeno conta os elementos de nível 1 de cada lista.
 */

const MARCAS = [/\[x\]/i, /(^|[^\p{L}])feito\./iu, /j[áa]\s+feito/iu, /(^|[^\p{L}])feito\s+em(?![\p{L}])/iu]

/* O item do plano está marcado como feito? (negrito não atrapalha) */
export function itemFeito(txt) {
  const t = String(txt ?? '').replace(/\*\*|__/g, '')
  return MARCAS.some((r) => r.test(t))
}

/* Conta os elementos de nível 1 da lista que começa logo depois do "[" em texto[pos]. Respeita strings
   (aspas simples, duplas e crase, com barra de escape) e aninhamento de [] {} (). */
export function contarLista(texto, pos) {
  let depth = 0, n = 0, tem = false, aspas = null
  for (let i = pos; i < texto.length; i++) {
    const c = texto[i]
    if (aspas) { if (c === '\\') i++; else if (c === aspas) aspas = null; continue }
    if (c === '"' || c === "'" || c === '`') { aspas = c; tem = true; continue }
    if (c === '[' || c === '{' || c === '(') { depth++; tem = true; continue }
    if (c === ']' && depth === 0) return tem ? n + 1 : n
    if (c === ']' || c === '}' || c === ')') { depth--; continue }
    if (c === ',' && depth === 0) { if (tem) n++; tem = false; continue }
    if (!/\s/.test(c)) tem = true
  }
  return null   // lista não fechou
}

/* "Fase 4" -> { feito, falta } lido do arquivo de estado (n:"Fase 4" ... feito:[...] ... falta:[...]). */
export function lerEstadoFases(texto) {
  const mapa = new Map()
  if (typeof texto !== 'string') return mapa
  const inicios = [...texto.matchAll(/\bn\s*:\s*(["'])(Fase\s+\d+)\1/g)]
  inicios.forEach((m, i) => {
    const nome = m[2].replace(/\s+/g, ' ')
    if (mapa.has(nome)) return
    const fim = i + 1 < inicios.length ? inicios[i + 1].index : texto.length
    const bloco = texto.slice(m.index, fim)
    const lista = (chave) => {
      const k = new RegExp(`\\b${chave}\\s*:\\s*\\[`).exec(bloco)
      return k ? contarLista(bloco, k.index + k[0].length) : null
    }
    const feito = lista('feito'), falta = lista('falta')
    if (feito !== null || falta !== null) mapa.set(nome, { feito: feito ?? 0, falta: falta ?? 0 })
  })
  return mapa
}

/* Resultado da fase: { pct (número ou null), fonte, feitos, total, faltam }. */
export function percentualFase(fase, mapaEstado) {
  const itens = fase?.itens || []
  const marcados = itens.filter(itemFeito).length
  if (marcados > 0) return { pct: Math.round((marcados / itens.length) * 100), fonte: 'plano', feitos: marcados, total: itens.length }
  const e = mapaEstado?.get(String(fase?.n || '').replace(/\s+/g, ' '))
  if (e && e.feito + e.falta > 0) return { pct: Math.round((e.feito / (e.feito + e.falta)) * 100), fonte: 'estado', feitos: e.feito, faltam: e.falta, total: e.feito + e.falta }
  return { pct: null, fonte: 'nenhuma' }
}

/* Classe do chip (as de gerar_painel): 100% verde, parcial âmbar, 0% e "—" cinza. */
export const classePct = (pct) => (pct === null || pct === undefined || pct === 0 ? 'pen' : pct >= 100 ? 'ok' : 'and')
export const textoPct = (pct) => (pct === null || pct === undefined ? '—' : `${pct}%`)

export function detalhePct(r, caminhoEstado = '') {
  if (r.fonte === 'plano') return `Contado pelo plano: ${r.feitos} de ${r.total} itens marcados como feitos ([x], Feito., Já feito, Feito em)`
  if (r.fonte === 'estado') return `Contado pelo arquivo de estado (${caminhoEstado}): ${r.feitos} feitos, ${r.faltam} faltam`
  return 'Sem como contar: o plano não marca itens e não há arquivo de estado com esta fase'
}

export const NOTA_REGRA = 'Como a porcentagem é contada: primeiro pelo que o plano marca ([x], Feito., Já feito, Feito em; itens marcados ÷ itens da fase); se o plano não marcar nada na fase, pelo arquivo de estado do projeto (feitos ÷ feitos + faltam); sem nenhum dos dois, aparece “—”. O painel só lê esses arquivos.'
