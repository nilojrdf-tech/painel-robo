/*
 * Liga cada linha de "## Trabalhando agora" (e avisos de PR) ao que existe de verdade no git do projeto,
 * para o painel não confiar cegamente no que a sessão escreveu no CONTROLE.md. SÓ LÊ (git log, rev-parse,
 * merge-base, status; sem rede). Nunca altera arquivos de nenhum projeto.
 *
 * Uma linha "- pasta | o que faz | HH:MM" conta como FEITA (vai para "Pronto") somente quando está ligada a algo real:
 *   (1) PR citado no texto ("PR 77", "#77", ".../pull/77") e TODOS os citados já juntados na origin/main
 *       (commit "(#77)" ou "Merge pull request #77");
 *   (2) pasta de trabalho .trabalho/<pasta> existente, limpa, com a branch já dentro da origin/main e com commit
 *       feito depois da hora de início da linha (worktree recém-criada, ainda na main, não conta);
 *   (3) sem PR citado: o nome da pasta (ex.: "calculadora-10-1") aparece em PR já juntado depois da hora de
 *       início (assunto de commit com número de PR, ou nome da branch no "Merge pull request"). Só vale para
 *       nome com hífen ou "_" (nome de pasta de trabalho); nome de projeto solto não é ligação.
 * Linha sem ligação identificável NUNCA some por chute.
 */
import { join } from 'node:path'
import { existsSync } from 'node:fs'

export function numerosPR(texto) {
  const t = String(texto ?? '')
  const r = new Set()
  for (const m of t.matchAll(/\b(?:PRs?|pull request|entrega)s?\s*#?\s*(\d+)/gi)) r.add(Number(m[1]))
  for (const m of t.matchAll(/(?:^|[^\w&])#(\d+)\b/g)) r.add(Number(m[1]))
  for (const m of t.matchAll(/\/pull\/(\d+)/g)) r.add(Number(m[1]))
  return [...r]
}

const plano = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

/* Saída de "git log origin/main --format=%ct<TAB>%s": PRs juntados (número, hora, assunto normalizado). */
export function prsJuntadosDoLog(saida) {
  const lista = []
  for (const l of String(saida || '').split('\n')) {
    const i = l.indexOf('\t'); if (i < 0) continue
    const ct = Number(l.slice(0, i)) * 1000, assunto = l.slice(i + 1)
    const m = /^Merge pull request #(\d+)\b/.exec(assunto) || /\(#(\d+)\)\s*$/.exec(assunto)
    if (m) lista.push({ numero: Number(m[1]), quando: ct, assunto, plano: plano(assunto) })
  }
  return lista
}

/** Chave de uma linha (pasta + texto): duas linhas da mesma pasta não decidem uma pela outra. */
export const chaveLinha = (t) => `${t?.pasta ?? ''}\u0000${t?.oque ?? ''}`

/* tarefas: [{ pasta, oque, inicio }]; opc.git(args, cwd) => Promise<{ ok, saida }>, opc.existe(caminho). */
export async function lerLigacoes(tarefas, pastaProjeto, opc = {}) {
  const git = opc.git, existe = opc.existe || existsSync
  const r = new Map()
  if (!git || !pastaProjeto) return { porPasta: r, prsJuntados: new Set() }
  const log = await git(['log', 'origin/main', '-n', '800', '--format=%ct%x09%s'], pastaProjeto)
  const juntados = log.ok ? prsJuntadosDoLog(log.saida) : []
  const nums = new Set(juntados.map((p) => p.numero))
  // qualquer commit da main que cita um PR já juntado ("... (PR 77)"): também liga o nome da pasta ao PR
  const citam = log.ok ? String(log.saida).split('\n').map((l) => { const i = l.indexOf('\t'); const a = l.slice(i + 1); return { quando: Number(l.slice(0, i)) * 1000, plano: plano(a), numero: numerosPR(a).find((n) => nums.has(n)) } }).filter((x) => x.numero) : []
  for (const t of tarefas || []) {
    const prs = numerosPR(`${t.pasta} ${t.oque}`)
    const seguro = t.pasta && !/[\\/]|\.\./.test(t.pasta)
    const wt = seguro ? join(pastaProjeto, '.trabalho', t.pasta) : null
    const pastaExiste = wt ? existe(wt) : null
    let feito = false, motivo = ''
    if (prs.length) {
      // só vale PR juntado DEPOIS do início da linha ("item #2" não casa com um PR 2 antigo); sem hora na linha, não some
      if (log.ok && Number.isFinite(t.inicio) && prs.every((n) => juntados.some((p) => p.numero === n && p.quando >= t.inicio))) { feito = true; motivo = `PR ${prs.join(', ')} já juntado` }
    }
    if (!feito && pastaExiste && log.ok && Number.isFinite(t.inicio)) {
      const [ehAnc, limpo, ct, cabeca, ponta] = await Promise.all([
        git(['merge-base', '--is-ancestor', 'HEAD', 'origin/main'], wt),
        git(['status', '--porcelain'], wt),
        git(['log', '-1', '--format=%ct', 'HEAD'], wt),
        git(['rev-parse', 'HEAD'], wt), git(['rev-parse', 'origin/main'], wt)])
      // HEAD na própria ponta da main = worktree recém-criada (ou sem trabalho próprio): não prova nada
      if (ehAnc.ok && limpo.ok && !limpo.saida.trim() && cabeca.saida && cabeca.saida !== ponta.saida && Number(ct.saida) * 1000 >= t.inicio) { feito = true; motivo = 'branch já está na main' }
    }
    if (!feito && !prs.length && log.ok && Number.isFinite(t.inicio) && /[-_]/.test(t.pasta || '')) {
      const nome = plano(t.pasta)
      const p = nome.length >= 5 && [...juntados, ...citam].find((x) => x.quando >= t.inicio && (` ${x.plano} `).includes(` ${nome.replace(/ (\d+) (\d+)$/, ' $1 $2')} `))
      if (p) { feito = true; motivo = `PR ${p.numero} já juntado` }
    }
    r.set(chaveLinha(t), { feito, motivo, pastaExiste, prs })
  }
  return { porPasta: r, prsJuntados: nums }
}
