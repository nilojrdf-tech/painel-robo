/* Trabalho em andamento lido do próprio git do projeto (vale para qualquer projeto, sem depender de ninguém escrever na lista):
 * cada branch com commits ainda não juntados na principal e com commit recente vira uma tarefa "trabalhando", com o título do último commit.
 * Só lê (git for-each-ref, git rev-list). Sem git, sem pasta ou erro: lista vazia. */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const PRINCIPAIS = ['origin/main', 'origin/master', 'main', 'master']
const git = (pasta, args) => execFileSync('git', args, { cwd: pasta, encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim()
const cache = new Map()   // pasta -> { em, lista }

export function tarefasDoGit(pasta, { agora = Date.now(), horas = 6, ttlMs = 15000 } = {}) {
  if (!pasta || !existsSync(pasta)) return []
  const c = cache.get(pasta)
  if (c && agora - c.em < ttlMs) return c.lista
  let lista = []
  try {
    const base = PRINCIPAIS.find((r) => { try { git(pasta, ['rev-parse', '--verify', '--quiet', `${r}^{commit}`]); return true } catch { return false } })
    if (base) {
      const nomeBase = base.replace(/^origin\//, '')
      const linhas = git(pasta, ['for-each-ref', '--format=%(refname:short)\t%(committerdate:unix)\t%(subject)', 'refs/heads']).split('\n').filter(Boolean)
      for (const l of linhas) {
        const [branch, quando, assunto] = l.split('\t')
        if (!branch || branch === nomeBase || branch === 'main' || branch === 'master') continue
        if (agora / 1000 - Number(quando) > horas * 3600) continue
        let novos = 0; try { novos = Number(git(pasta, ['rev-list', '--count', `${base}..${branch}`])) } catch { continue }
        if (!novos) continue   // já juntada
        lista.push({ nome: (assunto || branch).slice(0, 160), pct: 0, situacao: 'trabalhando', visual: 'trabalhando', estado: `branch ${branch} · ${novos} commit${novos === 1 ? '' : 's'} ainda não juntado${novos === 1 ? '' : 's'} (detectado no git)`, previsao: '', critica: false, projeto: '', auto: true })
      }
    }
  } catch { lista = [] }
  cache.set(pasta, { em: agora, lista })
  return lista
}
