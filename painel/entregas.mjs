/*
 * Entregas juntadas na versão oficial de um projeto (git log origin/main, só leitura).
 * Fica num arquivo próprio, sem importar nada do gerente: assim o gerente_rodada.mjs pode usar sem ciclo
 * (gerente_rodada -> pergunta_feita -> gerente_auto -> gerente_rodada travava a rodada chamada pela linha de comando).
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const memo = new Map()
/** Assuntos dos commits que entraram em origin/main do projeto desde `desde` (ms). Guardado 10 min (lê o git de forma síncrona). */
export function entregasDoProjeto(pasta, desde) {
  if (!pasta || !existsSync(pasta)) return []
  const chave = `${pasta}|${Math.floor(desde / 60000)}`
  const m = memo.get(chave)
  if (m && Date.now() - m.t < 10 * 60_000) return m.v
  let v = []
  try {
    const out = execFileSync('git', ['-C', pasta, 'log', 'origin/main', `--since=${new Date(desde).toISOString()}`, '--format=%ct%x09%s', '-n', '200'], { encoding: 'utf8', timeout: 5000, windowsHide: true })
    v = out.split('\n').filter(Boolean).map((l) => { const [t, ...s] = l.split('\t'); return { quando: Number(t) * 1000, titulo: s.join('\t') } })
  } catch { v = [] }
  memo.set(chave, { t: Date.now(), v })
  return v
}
