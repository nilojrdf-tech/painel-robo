/*
 * Modo simples do painel: textos em português do dia a dia para quem não é programador.
 * Funções puras (sem ler arquivo nem rodar comando), usadas por gerar_painel.mjs e testadas em
 * simples.test.mjs. O modo técnico continua igual; a página traz as duas versões e o botão
 * "Detalhes técnicos" troca uma pela outra (a escolha fica guardada no navegador).
 */

/* Tira o prefixo técnico do título de um commit ou PR: "fix(importacao): ...", "wip(tv): ...",
   "chore(deps): ...", "feat!: ..." viram só a frase, com a primeira letra maiúscula. */
export function semPrefixo(t) {
  const s = String(t ?? '').replace(/^\s*(?:wip|fix|feat|chore|docs|ci|test|tests|build|refactor|perf|style|revert)(?:\([^)]*\))?!?:\s*/i, '').trim()
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

/* Atualização automática de biblioteca (Dependabot): "chore(deps): Bump x from 1 to 2", "Bump ...". */
export function ehAtualizacaoAutomatica(t) {
  return /^\s*(?:chore|build|fix)\((?:deps|deps-dev)\)\s*:/i.test(t || '') || /^\s*bump\s+\S+/i.test(t || '')
}

/* Troca termos técnicos por português comum, num texto livre (commits, CONTROLE.md, progresso). */
const TROCAS = [
  [/\s*\((?:migration|migrations)[^)]*\)/gi, ''],
  [/,\s*migrations?\s+\d+\b/gi, ''],
  [/\s*\((?:CR[IÍ]TICA|ALTA|M[EÉ]DIA|BAIXA)-\d+\)/gi, ''],
  [/\b(?:CR[IÍ]TICA|ALTA|M[EÉ]DIA|BAIXA)-\d+\b\s*(?:da auditoria)?\s*[:—-]?\s*/gi, ''],
  [/\bcommits? (?:local|locais)\s+[0-9a-f]{7,40}\b/gi, 'salvo só neste computador'],
  [/\bcommit local\b/gi, 'salvo só neste computador'],
  [/\b(\d+)\s+commit\(s\)\s+não enviados\b/gi, 'trabalho salvo só neste computador'],
  [/\b(\d+)\s+(?:trabalho|commit)\s*(?:salvo)?\(s\)\s+prontos?\b/gi, (m, n) => `${n} ${n === '1' ? 'trabalho salvo pronto' : 'trabalhos salvos prontos'}`],
  [/\b[Ee]st[ae] branch\b/g, (m) => m[0] === 'E' ? 'Esta ramificação' : 'esta ramificação'],
  [/\bcommit\s+[0-9a-f]{7,40}\b/gi, 'trabalho salvo'],
  [/\bcommits?\b/gi, 'trabalho salvo'],
  [/\borigin\/main\b/gi, 'versão oficial (no GitHub)'],
  [/\bna main\b/gi, 'na versão oficial'],
  [/\bà main\b/gi, 'à versão oficial'],
  [/\bda main\b/gi, 'da versão oficial'],
  [/\bmain\b/g, 'versão oficial'],
  [/\bgit fetch\b/gi, 'busca de novidades'],
  [/\bsu[ií]te(?: de testes)?(?: em PostgreSQL)?\b/gi, 'testes automáticos'],
  [/\bpytest\b/gi, 'testes automáticos'],
  [/\btestes rodando\b/gi, 'testes automáticos'],
  [/\bCI\b/g, 'testes automáticos do GitHub'],
  [/\bDocker\b/gi, 'banco de teste'],
  [/\bbancos de teste\b/gi, 'banco de teste'],
  [/\bPostgreSQL\b/gi, 'banco de teste'],
  [/\bRLS\b/g, 'separação entre empresas'],
  [/\bmigrations?\b/gi, 'mudança no banco'],
  [/\bsubagentes\b/gi, 'ajudantes do Claude'],
  [/\bsubagente\b/gi, 'ajudante do Claude'],
  [/\bganchos\b/gi, 'sessões do Claude'],
  [/\bpull requests?\b/gi, 'entrega'],
  [/\b([nd])?(o|um)\s+PR\b/gi, (m, a, b) => {
    const x = `${a ? (a.toLowerCase() === 'n' && b.toLowerCase() === 'um' ? 'numa' : a.toLowerCase() + 'a') : b.toLowerCase() === 'um' ? 'uma' : 'a'} entrega`
    return m[0] === m[0].toUpperCase() ? x[0].toUpperCase() + x.slice(1) : x
  }],
  [/\bnum PR\b/g, 'numa entrega'],
  [/\bPRs\b/g, 'entregas'],
  [/\bPR\b/g, 'entrega'],
  [/\bpush\b/gi, 'envio'],
  [/\bmerge\b/gi, 'juntar'],
  [/\bbranch(?:es)?\b/gi, 'ramificação'],
  [/\bworktrees?\b/gi, 'mesa de trabalho'],
]
export function simplificar(t) {
  let s = String(t ?? '')
  for (const [de, para] of TROCAS) s = s.replace(de, para)
  return s.replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([.,;:)])(?=\s|$)/g, '$1').trim()
}

/* Frase curta para a lista "Pronto": sem prefixo, sem termos técnicos e sem "(#52)" no fim. */
export function frasePronto(t) {
  const s = simplificar(semPrefixo(t).replace(/\s*\(#\d+\)\s*$/, ''))
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

/* ---------- decisões repetidas (CONTROLE.md + lista DECISOES da página de gráficos) ---------- */
const PALAVRAS_VAZIAS = new Set(['para', 'pela', 'pelo', 'pelas', 'pelos', 'como', 'cada', 'qual', 'quais', 'quando', 'onde',
  'mais', 'menos', 'muito', 'sobre', 'entre', 'esta', 'este', 'isso', 'isto', 'trava', 'fase', 'fases', 'vai', 'ainda', 'dele', 'dela', 'deles'])
const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/* Raízes das palavras (4 primeiras letras das palavras de 4 letras ou mais, sem as palavras vazias). */
export function raizes(t) {
  const r = new Set()
  for (const p of semAcento(t).split(/[^a-z0-9]+/)) if (p.length >= 4 && !PALAVRAS_VAZIAS.has(p)) r.add(p.slice(0, 4))
  return r
}
/* Quanto do título de A aparece no texto inteiro de B (0 a 1). */
function cobre(tituloA, todoB) {
  const a = raizes(tituloA)
  if (a.size < 1) return 0
  const b = raizes(todoB)
  let n = 0
  for (const x of a) if (b.has(x)) n++
  return a.size >= 2 && n < 2 ? 0 : n / a.size
}
export function mesmaDecisao(x, y) {
  const tx = `${x.titulo} ${x.texto || ''}`, ty = `${y.titulo} ${y.texto || ''}`
  return Math.max(cobre(x.titulo, ty), cobre(y.titulo, tx))
}
/* Junta as decisões das duas fontes: cada decisão aparece uma vez, com o texto mais completo, e
   guarda de onde veio o "parada há" e o "trava" (só a página de gráficos tem). */
export function juntarDecisoes(doControle = [], daPagina = [], limite = 0.75) {
  const pagina = daPagina.map((p) => ({ ...p, usada: false }))
  const r = []
  for (const c of doControle) {
    let melhor = null, nota = 0
    for (const p of pagina) {
      if (p.usada) continue
      const s = mesmaDecisao(c, p)
      if (s > nota) { nota = s; melhor = p }
    }
    if (melhor && nota >= limite) {
      melhor.usada = true
      const tamC = `${c.titulo} ${c.texto || ''}`.length, tamP = `${melhor.titulo} ${melhor.texto || ''}`.length
      const base = tamP >= tamC ? melhor : c
      r.push({ ...c, titulo: base.titulo, texto: base.texto || '', parada: melhor.parada, trava: melhor.trava, desde: melhor.desde, juntada: true })
    } else r.push({ ...c })
  }
  for (const p of pagina) if (!p.usada) { const { usada, ...resto } = p; r.push(resto) }
  return r
}

/* Tarefa parada: o próprio texto diz "parado/parada", ou o progresso não muda há muito tempo. */
export function tarefaParada({ oque = '', progressoTexto = '', progressoQuando = null, agora = Date.now(), minSemNovidade = 30 } = {}) {
  if (/\bparad[oa]s?\b/i.test(oque) || /\bparad[oa]s?\b/i.test(progressoTexto)) return true
  return !!(progressoQuando && agora - progressoQuando > minSemNovidade * 60_000)
}

/* Situação de uma pasta (chips da tabela "Em andamento") em português comum. */
export function situacaoSimples(t) {
  const s = String(t ?? '')
  let m
  if ((m = /^(\d+) commit\(s\) não enviados$/.exec(s))) return 'trabalho salvo só neste computador'
  if ((m = /^(\d+) arquivo\(s\) sem commit$/.exec(s))) return `${m[1]} arquivo(s) mudado(s), ainda não salvo(s)`
  if (/^limpa, nada pendente$/.test(s)) return 'tudo em dia'
  if (/^tudo já está na main/.test(s) || /^já na main/.test(s)) return 'já está na versão oficial; esta mesa de trabalho pode ser removida'
  if (/^trabalho começando/.test(s)) return 'trabalho começando, nada salvo ainda'
  if ((m = /^PR (\d+): (.*)$/.exec(s))) {
    const est = { 'CI verde': 'testes aprovados', 'CI vermelho': 'testes reprovados', 'CI rodando': 'testes rodando', 'sem CI': 'sem testes automáticos', 'em conflito': 'em conflito com a versão oficial', 'já na main (aberto no GitHub)': 'já está na versão oficial' }[m[2]] || simplificar(m[2])
    return `entrega ${m[1]}: ${est}`
  }
  return simplificar(s)
}

/* Primeira frase de cada seção: se a pessoa precisa fazer algo. */
export function fraseAcao(n, coisa = 'coisa') {
  return n > 0 ? `Precisa de você: ${n} ${coisa}${n === 1 ? '' : 's'}.` : 'Nada para você fazer aqui.'
}
