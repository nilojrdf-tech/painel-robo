/*
 * A versão do painel que está rodando: um número único por versão juntada E por reinício do servidor.
 * Serve para (a) pôr ?v=<id> nos arquivos de visual (css, ícones, manifest, fontes), que então podem ficar guardados
 * para sempre sem nunca mostrar um antigo; (b) mostrar "versão DD/MM HH:MM" no rodapé; (c) a faixa "Versão nova disponível".
 * id = hash curto de (HEAD do git + data de alteração dos arquivos do painel + hora da partida). Só lê.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const partida = Date.now()
const maisNovo = (dir, prof = 0) => {
  let m = 0
  try { for (const e of readdirSync(dir, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name === 'saida') continue; const p = join(dir, e.name); m = Math.max(m, e.isDirectory() ? (prof < 2 ? maisNovo(p, prof + 1) : 0) : statSync(p).mtimeMs) } } catch { /* sem pasta */ }
  return m
}
function lerHead() {
  try { const [sha, ct] = execFileSync('git', ['-C', aqui, 'log', '-1', '--format=%H %ct'], { encoding: 'utf8', timeout: 4000, windowsHide: true }).trim().split(' '); return { sha, quando: Number(ct) * 1000 } } catch { return { sha: '', quando: 0 } }
}
export const dataHora = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}` }
export function calcularVersao() {
  const h = lerHead()
  const id = createHash('sha256').update(`${h.sha}|${Math.round(maisNovo(aqui))}|${partida}`).digest('hex').slice(0, 10)
  return { id, texto: dataHora(h.quando || partida), commit: h.sha.slice(0, 7) }
}
export const VERSAO = calcularVersao()
