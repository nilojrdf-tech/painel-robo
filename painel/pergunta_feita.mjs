/**
 * Pergunta do gerente que a sessão do projeto JÁ FEZ sai sozinha de "Esperando por você".
 *
 * Regra: depois da hora da pergunta, se entrou na versão oficial (origin/main do projeto, que o painel já busca
 * a cada 5 min) uma entrega cujo título cobre o pedido da pergunta, a pergunta é dada como feita.
 * "Cobre" = pelo menos 3 palavras importantes da pergunta (sem as palavras comuns) aparecem no título, e elas são
 * pelo menos 60% das palavras importantes da pergunta. Compara pelo começo da palavra (5 letras), sem acento.
 * Nunca tira sozinha: pergunta de assunto sensível (achaSensivel: banco, segurança, dinheiro, servidor, apagar...)
 * nem pergunta sem hora conhecida. Só lê o git do projeto (git log); nunca altera nada nele.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { achaSensivel } from './gerente_auto.mjs'

const COMUNS = new Set(('posso pode podemos devo deve vamos fazer feito faco quer queremos preciso precisa agora ainda tambem sobre para pela pelo pelos pelas como onde quando qual quais isso esse essa este esta estes estas aquele aquela tudo todos todas mais menos muito pouco outro outra outros outras entre depois antes desde seria sera sendo sido estar estou esta estao fica ficar deixar coisa coisas algo alguma algum nada nenhum nossa nosso minha meu sua seu dele dela eles elas voce voces nele nela ainda entao porque porem mesmo mesma cada docs feat chore'.split(' ')))
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export const palavras = (s) => [...new Set(semAcento(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !COMUNS.has(w)).map((w) => w.slice(0, 5)))]

/** Devolve a entrega que cobre a pergunta, ou null. entregas: [{ titulo, quando(ms) }]; desde: ms da pergunta. */
export function entregaQueCobre(pergunta, entregas, desde = 0) {
  const pq = palavras(pergunta)
  if (pq.length < 3) return null
  for (const e of entregas) {
    if (desde && e.quando && e.quando < desde) continue
    const pe = new Set(palavras(e.titulo))
    const n = pq.filter((w) => pe.has(w)).length
    if (n >= 3 && n / pq.length >= 0.6) return e
  }
  return null
}

const memo = new Map()
/** Assuntos dos commits que entraram em origin/main do projeto desde `desde` (ms). Guardado 60 s. */
export function entregasDoProjeto(pasta, desde) {
  if (!pasta || !existsSync(pasta)) return []
  const chave = `${pasta}|${Math.floor(desde / 60000)}`
  const m = memo.get(chave)
  if (m && Date.now() - m.t < 60_000) return m.v
  let v = []
  try {
    const out = execFileSync('git', ['-C', pasta, 'log', 'origin/main', `--since=${new Date(desde).toISOString()}`, '--format=%ct%x09%s', '-n', '200'], { encoding: 'utf8', timeout: 5000, windowsHide: true })
    v = out.split('\n').filter(Boolean).map((l) => { const [t, ...s] = l.split('\t'); return { quando: Number(t) * 1000, titulo: s.join('\t') } })
  } catch { v = [] }
  memo.set(chave, { t: Date.now(), v })
  return v
}

/** Tira as perguntas já feitas. perguntas: [{texto}]; quando: hora da rodada do gerente (ISO ou ms). */
export function perguntasPendentes(perguntas, projeto, quando, { entregas } = {}) {
  const desde = typeof quando === 'number' ? quando : Date.parse(quando || '') || 0
  if (!desde) return perguntas || []
  const lista = entregas || entregasDoProjeto(projeto?.pasta, desde)
  return (perguntas || []).filter((q) => !desde || achaSensivel(q.texto) || !entregaQueCobre(q.texto, lista, desde))
}
