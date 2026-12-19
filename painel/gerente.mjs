/*
 * Gerente de projeto (v1.5), passo G1: leitor do plano e do controle, SEM IA.
 * Transforma o texto do plano (PLANO_MESTRE.md ou outro) e do CONTROLE.md num resumo que o gerente vai
 * usar para propor o plano do dia (G2). Só lê texto; não roda nada, não grava nada, não chama ninguém.
 *
 * Plano: fases "### Fase N — título[: situação]"; dentro delas, itens "- [ ] ...", "- [x] ...",
 *   "1. ...", linhas com FALTA ou [ALTA]. "depende de ..." no item vira dependência.
 * Controle: seções "## Esperando ..." (perguntas, não tarefas), "## Já decidido" (regras a respeitar)
 *   e "## Trabalhando agora" (o que não deve ser repetido).
 * Desenho completo: local/desenhos/ROBO_GERENTE.md (fora do git).
 */

const FASE = /^###\s+Fase\s+(\d+)\s*[—–-]\s*(.+?)\s*$/

function situacaoDaFase(titulo) {
  const m = /^(.*?):\s*([^:]+)$/.exec(titulo)
  if (!m) return { titulo, situacao: '' }
  return { titulo: m[1].trim(), situacao: m[2].trim() }
}

function faseFeita(situacao) {
  return /^(feit[ao]|conclu[ií]d[ao]|pronta|no ar)\b/i.test(situacao) && !/esperando/i.test(situacao)
}

/** Lê o plano. Devolve { fases: [{ n, titulo, situacao, feita, itens: [{ texto, feito, alta, depende }] }], aviso }. */
export function lerPlano(texto = '') {
  const fases = []
  let f = null
  for (const bruta of String(texto).replace(/\r\n/g, '\n').split('\n')) {
    const l = bruta.trimEnd()
    const m = FASE.exec(l)
    if (m) {
      const s = situacaoDaFase(m[2])
      f = { n: Number(m[1]), titulo: s.titulo, situacao: s.situacao, feita: faseFeita(s.situacao), itens: [] }
      fases.push(f); continue
    }
    if (/^#{1,3}\s/.test(l)) { f = null; continue }
    if (!f) continue
    const caixa = /^\s*[-*]\s+\[( |x|X)\]\s+(.+)$/.exec(l)
    const numero = /^\s*\d+\.\s+(.+)$/.exec(l)
    const marcado = !caixa && !numero && /\bFALTA\b|\[ALTA\]/.test(l) ? /^\s*(?:[-*]\s+)?(.+)$/.exec(l) : null
    const corpo = caixa ? caixa[2] : numero ? numero[1] : marcado ? marcado[1] : null
    if (!corpo) continue
    const feito = caixa ? caixa[1] !== ' ' : /\*\*Feit[oa]\.?\*\*|\(feit[oa]\)/i.test(corpo) && !/\bFALTA\b/.test(corpo)
    const dep = /depende d[eao]s?\s+([^.;)]+)/i.exec(corpo)
    f.itens.push({ texto: corpo.trim(), feito, alta: /\[ALTA\]/.test(corpo), depende: dep ? dep[1].trim() : '' })
  }
  return { fases, aviso: fases.length ? '' : 'plano sem fases no formato "### Fase N — título"' }
}

/** Lê o CONTROLE.md. Devolve { esperando: [], decidido: [], trabalhando: [] } (linhas de lista, sem o "- "). */
export function lerControle(texto = '') {
  const r = { esperando: [], decidido: [], trabalhando: [] }
  let alvo = null
  for (const l of String(texto).replace(/\r\n/g, '\n').split('\n')) {
    const h = /^##\s+(.+?)\s*$/.exec(l)
    if (h) {
      const t = h[1].toLowerCase()
      alvo = t.startsWith('esperando') ? 'esperando' : t.startsWith('já decidido') || t.startsWith('ja decidido') ? 'decidido'
        : t.startsWith('trabalhando') ? 'trabalhando' : null
      continue
    }
    if (/^#\s/.test(l)) { alvo = null; continue }
    const item = /^\s*[-*]\s+(.+)$/.exec(l)
    if (alvo && item && !/^\(?\s*(nada|nenhum[ao]?)\b[^.]*\)?\.?$/i.test(item[1].trim())) r[alvo].push(item[1].trim())
  }
  return r
}

/** Junta plano e controle no resumo que o gerente recebe: só o que falta, nas fases não feitas. */
export function resumoGerente({ plano = '', controle = '' } = {}) {
  const p = lerPlano(plano)
  const c = lerControle(controle)
  const pendentes = []
  for (const f of p.fases) {
    if (f.feita) continue
    for (const i of f.itens) if (!i.feito) pendentes.push({ fase: f.n, faseTitulo: f.titulo, ...i })
  }
  const feitos = []
  for (const f of p.fases) for (const i of f.itens) if (f.feita || i.feito) feitos.push({ fase: f.n, texto: i.texto })
  pendentes.sort((a, b) => (b.alta - a.alta) || (a.fase - b.fase))
  return {
    aviso: p.aviso,
    fases: p.fases.map((f) => ({ n: f.n, titulo: f.titulo, situacao: f.situacao, feita: f.feita,
      faltam: f.itens.filter((i) => !i.feito).length, total: f.itens.length })),
    pendentes,
    feitos,
    perguntas: c.esperando,
    decidido: c.decidido,
    trabalhando: c.trabalhando,
  }
}
