/*
 * Empurrador no painel: lê local/empurrador/empurroes.jsonl (gravado por ganchos/empurrador.mjs) e monta a
 * seção curta "Empurrador". Só lê. Ainda não está ligado no gerar_painel.mjs: é uma função pronta.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pasta = () => resolve(process.env.EMPURRADOR_DADOS || join(RAIZ, 'local', 'empurrador'))
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** Registros dos últimos `dias` dias (1 = só hoje, pelo relógio local), do mais antigo ao mais novo. */
export function lerEmpurroes({ dias = 1, projeto, agora = new Date() } = {}) {
  const arq = join(pasta(), 'empurroes.jsonl')
  if (!existsSync(arq)) return []
  const corte = new Date(agora); corte.setHours(0, 0, 0, 0); corte.setDate(corte.getDate() - (Math.max(1, dias) - 1))
  const r = []
  for (const l of readFileSync(arq, 'utf8').split('\n')) {
    if (!l.trim()) continue
    try {
      const e = JSON.parse(l)
      if (!e || typeof e !== 'object' || new Date(e.quando) < corte) continue
      if (projeto && e.projeto !== projeto) continue
      r.push(e)
    } catch { /* linha estragada: ignora */ }
  }
  return r
}

const hora = (q) => { const d = new Date(q); return isNaN(d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

/** Seção "Empurrador" de hoje; apelido = só aquele projeto, null = todos. */
export function htmlEmpurroes(apelido = null, opc = {}) {
  const r = lerEmpurroes({ dias: 1, projeto: apelido || undefined, ...opc })
  const emp = r.filter((e) => e.decisao === 'empurrou').length
  const par = r.filter((e) => e.decisao === 'deixou').length
  const linhas = r.slice(-5).reverse().map((e) =>
    `<li><b>${escH(hora(e.quando))}</b> ${escH(e.projeto)} — ${e.decisao === 'empurrou' ? 'empurrou' : 'deixou parar'}: ${escH(e.decisao === 'empurrou' ? e.item : e.motivo)}</li>`).join('')
  return `<section class="empurrador"><h2>Empurrador</h2>
<p class="nota">Hoje: ${emp} ${emp === 1 ? 'empurrão' : 'empurrões'}, ${par} ${par === 1 ? 'parada permitida' : 'paradas permitidas'}.</p>${linhas ? `<ul>${linhas}</ul>` : '<p class="nota">Nada registrado hoje.</p>'}</section>`
}
