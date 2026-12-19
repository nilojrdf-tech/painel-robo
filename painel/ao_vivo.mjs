/* "Trabalhando agora" de verdade: pastas de trabalho com arquivo mudando ou commit recente, sessões do Claude
   ativas (ganchos) e, no estado do robô, a fila rodando. Só leitura (git worktree list / log / status). */
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { basename, join } from 'node:path'

export const MIN_VIVO = 15
const MIN = 60_000
const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
// Só leitura de verdade: sem GIT_OPTIONAL_LOCKS=0 o `git status` regrava o índice e pega o index.lock da pasta
// (um commit de uma sessão na mesma hora falharia); sem GIT_TERMINAL_PROMPT=0 um git que pede senha ficaria parado.
const AMBIENTE_GIT = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }
const git = (pasta, args) => execFileSync('git', ['-C', pasta, ...args], { encoding: 'utf8', timeout: 4000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: AMBIENTE_GIT })

/* Lê as pastas de trabalho de um projeto: [{ nome, caminho, branch, commitQuando, commitAssunto, mudouQuando }]. */
export function lerPastasGit(pastaProjeto) {
  const r = []
  let lista = ''
  try { lista = git(pastaProjeto, ['worktree', 'list', '--porcelain']) } catch { return r }
  for (const bloco of lista.split(/\r?\n\r?\n/)) {
    const caminho = /^worktree (.+)$/m.exec(bloco)?.[1]
    if (!caminho || /^prunable/m.test(bloco)) continue
    const branch = /^branch refs\/heads\/(.+)$/m.exec(bloco)?.[1] || ''
    const w = { nome: basename(caminho), caminho, branch, commitQuando: 0, commitAssunto: '', mudouQuando: 0 }
    try { const [t, ...s] = git(caminho, ['log', '-1', '--format=%ct%x09%s']).trim().split('\t'); w.commitQuando = Number(t) * 1000 || 0; w.commitAssunto = s.join('\t') } catch { /* sem commit */ }
    // commit que já está na main não é trabalho desta pasta (pasta recém-criada da main)
    if (w.commitQuando && w.branch && !/^(main|master)$/.test(w.branch)) { try { git(caminho, ['merge-base', '--is-ancestor', 'HEAD', 'main']); w.commitQuando = 0 } catch { /* fora da main */ } }
    try {
      for (const l of git(caminho, ['status', '--porcelain']).split(/\r?\n/)) {
        if (!l.trim()) continue
        const rel = l.slice(3).split(' -> ').pop().replace(/^"(.*)"$/, '$1').replace(/\/+$/, '')
        try { w.mudouQuando = Math.max(w.mudouQuando, statSync(join(caminho, rel)).mtimeMs) } catch { /* sumiu */ }
      }
    } catch { /* sem status */ }
    r.push(w)
  }
  return r
}

const cache = new Map()
/* Com cache curto (o painel pergunta a cada página). */
export function pastasGitComCache(pastaProjeto, { ms = 20_000, agora = Date.now() } = {}) {
  const c = cache.get(pastaProjeto)
  if (c && agora - c.t < ms) return c.v
  const v = lerPastasGit(pastaProjeto)
  cache.set(pastaProjeto, { t: agora, v })
  return v
}

/* Linhas ativas (sem duplicar: mesma pasta = uma linha só). pastas: de lerPastasGit; sessoes: de atividade.trabalhando
   ({ pasta, projeto, inicio, ultimo }). Devolve [{ pasta, texto, desde, origem }] da mais antiga para a mais nova. */
export function linhasAoVivo({ pastas = [], sessoes = [], agora = Date.now(), min = MIN_VIVO } = {}) {
  const limite = agora - min * MIN
  const linhas = new Map()
  const poe = (nome, t, texto, origem) => {
    const k = String(nome).toLowerCase()
    const l = linhas.get(k) || { pasta: nome, texto: '', desde: t, origem, prio: 9 }
    const prio = { commit: 0, arquivos: 1, sessao: 2 }[origem]
    if (prio < l.prio) { l.texto = texto; l.prio = prio }
    l.desde = Math.min(l.desde, t)
    linhas.set(k, l)
  }
  const sessoesRecentes = sessoes.filter((s) => (s.ultimo || 0) >= limite)
  const usadas = new Set()
  for (const w of pastas) {
    const principal = /^(main|master)$/.test(w.branch)
    if (!principal && w.commitQuando >= limite) poe(w.nome, w.commitQuando, w.commitAssunto || 'commit recente', 'commit')
    if (w.mudouQuando >= limite) poe(w.nome, w.mudouQuando, 'arquivos mudando', 'arquivos')
    for (const s of sessoesRecentes) {
      const sp = norm(s.pasta), wp = norm(w.caminho)
      if (sp && (sp === wp || sp.startsWith(wp + '/')) && !(principal && sp !== wp)) { usadas.add(s); poe(w.nome, s.inicio || s.ultimo, 'sessão ativa', 'sessao') }
    }
  }
  for (const s of sessoesRecentes) if (!usadas.has(s)) poe(basename(String(s.pasta || '').replace(/[\\/]+$/, '')) || s.projeto || 'sessão', s.inicio || s.ultimo, 'sessão ativa', 'sessao')
  return [...linhas.values()].sort((a, b) => a.desde - b.desde).map(({ pasta, texto, desde, origem }) => ({ pasta, texto, desde, origem }))
}

/* Quantas linhas ativas em todos os projetos (para o logo). lista: projetos do projetos.json. */
export function contarAoVivo({ lista = [], atividade = null, agora = Date.now(), pastasDe = (p) => pastasGitComCache(p.pasta, { agora }) } = {}) {
  if (process.env.PAINEL_AO_VIVO === '0') return 0   // testes que precisam de um estado fixo
  const sess = atividade && Array.isArray(atividade.trabalhando) ? atividade.trabalhando : []
  const vistas = new Set()
  let n = 0
  for (const p of lista) {
    let pastas = []; try { pastas = pastasDe(p) } catch { /* sem git */ }
    const projNome = String(basename(p.pasta || '')).toLowerCase()
    const deste = sess.filter((s) => String(s.projeto || '').toLowerCase() === projNome || norm(s.pasta).startsWith(norm(p.pasta) + '/') || norm(s.pasta) === norm(p.pasta))
    for (const l of linhasAoVivo({ pastas, sessoes: deste, agora })) { const k = `${norm(p.pasta)}|${l.pasta.toLowerCase()}`; if (!vistas.has(k)) { vistas.add(k); n++ } }
  }
  return n
}
