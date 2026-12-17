/*
 * O ÚNICO lugar do painel que roda comando externo. Tudo o que o painel executa passa por rodar(),
 * que confere o comando, o subcomando e os argumentos numa lista fixa, só de leitura. Fora da lista:
 * não roda e devolve { ok: false, erro: 'comando não permitido: ...' }.
 *
 * O que o painel pode fazer num projeto:
 *   - LER: git log, status, show, rev-parse, rev-list, merge-base --is-ancestor e worktree list;
 *     gh pr list, gh run list e gh run view (sempre com "-R dono/repositorio");
 *   - BAIXAR: "git fetch origin --quiet", exatamente assim (só traz novidades do GitHub para as
 *     referências origin/*; não mexe em branch, pasta de trabalho nem arquivo do projeto).
 * O painel NUNCA faz checkout, merge, push, commit, reset, clean, rebase, stash nem apaga nada:
 * esses subcomandos não estão na lista e são recusados aqui mesmo que alguém os escreva no código.
 *
 * Nada que vem do navegador vira parâmetro de comando: os argumentos são escritos no código ou vêm
 * do projetos.json (pasta e "dono/repositorio", validados em projetos.mjs).
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'

/* git: subcomandos permitidos (todos só leem, menos o fetch, que só baixa). */
export const GIT_PERMITIDOS = ['log', 'status', 'show', 'rev-parse', 'rev-list', 'merge-base', 'worktree', 'fetch']
/* Opções que fariam um comando de leitura escrever ou executar algo: recusadas em qualquer posição. */
const OPCOES_PROIBIDAS = /^(-c$|-C$|--output|--exec|--upload-pack|--receive-pack|--config|--git-dir|--work-tree|--ext-diff|--textconv|--prune|--force|-f$|--delete|-d$|--recurse-submodules)/
/* gh: só estes pares, e o repositório sempre explícito ("-R dono/repo" no fim). */
export const GH_PERMITIDOS = [['pr', 'list'], ['run', 'list'], ['run', 'view']]
/* Testes rodando (pytest) e bancos de teste (docker ps): os argumentos exatos, nada além. */
export const PS_PYTEST = "Get-CimInstance Win32_Process -Filter \"Name LIKE 'python%'\" | Where-Object { $_.CommandLine -match 'pytest' } | ForEach-Object { [pscustomobject]@{ id=$_.ProcessId; pai=$_.ParentProcessId; exe=$_.ExecutablePath; cmd=$_.CommandLine; inicio=$_.CreationDate.ToString('o') } } | ConvertTo-Json -Compress"
export const ARGS_PYTEST = ['-NoProfile', '-NonInteractive', '-Command', PS_PYTEST]
export const ARGS_DOCKER = ['ps', '--format', '{{.Names}}\t{{.Status}}\t{{.Ports}}']
const REPO_OK = /^[\w.-]+\/[\w.-]+$/
const mesmos = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

/* Devolve o motivo da recusa, ou null se o comando é permitido. */
export function motivoRecusa(cmd, args) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) return 'argumentos inválidos'
  if (cmd === 'git') {
    const sub = args[0]
    if (!GIT_PERMITIDOS.includes(sub)) return `git ${sub} não está na lista de leitura`
    if (args.slice(1).some((a) => OPCOES_PROIBIDAS.test(a))) return `opção proibida em git ${sub}`
    if (sub === 'fetch' && !mesmos(args, ['fetch', 'origin', '--quiet'])) return 'git fetch só como "git fetch origin --quiet"'
    if (sub === 'worktree' && !mesmos(args.slice(0, 2), ['worktree', 'list'])) return 'git worktree só com "list"'
    if (sub === 'merge-base' && args[1] !== '--is-ancestor') return 'git merge-base só com "--is-ancestor"'
    return null
  }
  if (cmd === 'gh') {
    if (!GH_PERMITIDOS.some(([a, b]) => args[0] === a && args[1] === b)) return `gh ${args[0]} ${args[1]} não está na lista de leitura`
    const n = args.length
    if (args[n - 2] !== '-R' || !REPO_OK.test(args[n - 1] || '')) return 'gh sem "-R dono/repositorio" no fim'
    if (args.some((a) => a === '--web' || a === '-w')) return 'gh --web não é permitido'
    return null
  }
  if (cmd === 'powershell.exe') return mesmos(args, ARGS_PYTEST) ? null : 'powershell só com a consulta fixa de processos pytest'
  if (cmd === 'docker') return mesmos(args, ARGS_DOCKER) ? null : 'docker só com "ps --format ..."'
  return `${cmd} não está na lista de leitura`
}

/* Pasta segura para rodar quando a do projeto não existe (gh, docker, powershell). */
export const pastaSegura = (p) => (p && existsSync(p) ? p : tmpdir())

/* Sem janela de senha: se o GitHub pedir login, o comando falha em vez de travar o painel.
   GIT_OPTIONAL_LOCKS=0: "git status" não regrava o índice da pasta (leitura de verdade). */
const AMBIENTE = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GH_PROMPT_DISABLED: '1', GIT_OPTIONAL_LOCKS: '0' }

/* Quantos comandos ao mesmo tempo. Uma página de projeto com muitas pastas de trabalho pede ~150
   comandos de uma vez; abrir todos juntos no Windows faz cada um levar de 5 a 20 s (disputa de
   processo e disco), e a página, ~35 s. Com no máximo 8 de cada vez (PAINEL_PARALELO), cada um leva ~0,3-0,5 s. */
const MAX_JUNTOS = Math.max(1, Number(process.env.PAINEL_PARALELO) || 8)
let rodando = 0
const espera = []
const vaga = () => (rodando < MAX_JUNTOS ? (rodando++, Promise.resolve()) : new Promise((ok) => espera.push(ok)))
const libera = () => { const prox = espera.shift(); if (prox) prox(); else rodando-- }

/* Roda um comando da lista e devolve { ok, saida, erro }. Nunca lança erro. O tempo-limite (ms)
   conta a partir de quando o comando começa de fato, não do tempo na fila. */
export async function rodar(cmd, args, cwd, ms = 25000) {
  const recusa = motivoRecusa(cmd, args)
  if (recusa) return { ok: false, saida: '', erro: 'comando não permitido: ' + recusa }
  if (!cwd || !existsSync(cwd)) return { ok: false, saida: '', erro: `pasta não encontrada: ${cwd || '(vazia)'}` }
  await vaga()
  try {
    return await new Promise((ok) => execFile(cmd, args, { cwd, env: AMBIENTE, timeout: ms, windowsHide: true, maxBuffer: 32_000_000, encoding: 'utf8' },
      (e, so, se) => ok({ ok: !e, saida: String(so || '').replace(/\r\n/g, '\n').trimEnd(), erro: String(se || (e && e.message) || '').trim() })))
  } finally { libera() }
}

/* Atalhos usados pelo resto do painel. */
export const git = (args, cwd, ms) => rodar('git', args, cwd, ms)
export const gh = (args, repo, ms) => rodar('gh', [...args, '-R', repo], tmpdir(), ms)
