// Verificador sem Docker: usa o gitleaks baixado no projeto (local/ferramentas/gitleaks); sem ele e sem
// Docker, avisa "indisponível" em vez de acusar segredo. Numa pasta do .trabalho, lê o local/ da principal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const EXE = process.platform === 'win32' ? 'gitleaks.exe' : 'gitleaks'
const ondeEsta = (cmd) => {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8' })
  return r.status === 0 ? path.dirname(r.stdout.split(/\r?\n/)[0].trim()) : null
}
// PATH só com o git e o node: nem docker nem gitleaks do sistema (simula "Docker desligado").
// No Linux o git, o docker e o gitleaks costumam estar juntos em /usr/bin: lá, uma pasta só com links.
function pathSemDocker() {
  const git = ondeEsta('git')
  if (process.platform === 'win32') return [git, path.dirname(process.execPath)].filter(Boolean).join(path.delimiter)
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'bin-'))
  fs.symlinkSync(path.join(git, 'git'), path.join(bin, 'git'))
  fs.symlinkSync(process.execPath, path.join(bin, 'node'))
  return bin
}
const PATH_SEM_DOCKER = pathSemDocker()

function repoDeTeste() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'verif-'))
  const g = (...a) => spawnSync('git', a, { cwd: raiz, encoding: 'utf8' })
  g('init', '-q', '-b', 'main'); g('config', 'user.name', 't'); g('config', 'user.email', 't@t')
  fs.mkdirSync(path.join(raiz, 'ferramentas'))
  for (const f of ['verificar.mjs', 'baixar-gitleaks.mjs', 'pasta-local.mjs']) fs.copyFileSync(path.join(AQUI, f), path.join(raiz, 'ferramentas', f))
  fs.writeFileSync(path.join(raiz, '.gitignore'), 'local/\n.trabalho/\n')
  fs.writeFileSync(path.join(raiz, 'a.txt'), 'base\n'); g('add', '.'); g('commit', '-qm', 'base')
  return { raiz, g }
}
const verificar = (cwd, env = {}) => spawnSync(process.execPath, [path.join(cwd, 'ferramentas', 'verificar.mjs'), '--staged'], {
  cwd, encoding: 'utf8', env: { ...process.env, PATH: PATH_SEM_DOCKER, Path: PATH_SEM_DOCKER, TERMOS_PROIBIDOS: '', VERIFICAR_SEM_GITLEAKS: '', ...env },
})
// Token FALSO no formato do GitHub, montado na hora para este arquivo não parecer ter segredo.
const chaveFalsa = () => 'token = "' + 'ghp' + '_' + 'R7kLm2Qx9VbN4pT8wZcY6hJd3sF1aE5uGi0o' + '"\n'

test('sem gitleaks e sem Docker: avisa "indisponível", nunca acusa segredo', () => {
  const { raiz, g } = repoDeTeste()
  fs.writeFileSync(path.join(raiz, 'b.txt'), 'texto comum\n'); g('add', 'b.txt')
  const r = verificar(raiz)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /gitleaks indisponível: rode "npm run baixar-gitleaks"/)
  assert.doesNotMatch(r.stderr, /achou possível segredo/)
  const r2 = verificar(raiz, { VERIFICAR_SEM_GITLEAKS: '1' })
  assert.equal(r2.status, 0, r2.stderr)
  fs.rmSync(raiz, { recursive: true, force: true })
})

test('pasta do .trabalho (worktree) usa os termos proibidos do local/ da pasta principal', () => {
  const { raiz, g } = repoDeTeste()
  fs.mkdirSync(path.join(raiz, 'local'))
  fs.writeFileSync(path.join(raiz, 'local', 'termos-proibidos.txt'), 'clientezebra\n')
  g('worktree', 'add', '-q', path.join('.trabalho', 'tarefa'), '-b', 'tarefa')
  const wt = path.join(raiz, '.trabalho', 'tarefa')
  fs.writeFileSync(path.join(wt, 'c.txt'), 'relatório do ClienteZebra\n')
  spawnSync('git', ['add', 'c.txt'], { cwd: wt })
  const r = verificar(wt, { VERIFICAR_SEM_GITLEAKS: '1' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /termo proibido/)
  fs.rmSync(raiz, { recursive: true, force: true })
})

// Só roda onde o gitleaks já foi baixado (npm run baixar-gitleaks); no CI, o gitleaks roda pelo Docker.
const baixado = path.join(AQUI, '..', 'local', 'ferramentas', 'gitleaks', EXE)
const doPrincipal = (() => {
  const r = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: AQUI, encoding: 'utf8' })
  return r.status === 0 ? path.join(path.dirname(r.stdout.trim()), 'local', 'ferramentas', 'gitleaks', EXE) : null
})()
const exeReal = [baixado, doPrincipal].find((p) => p && fs.existsSync(p))
test('gitleaks baixado no projeto acha segredo com o Docker desligado', { skip: exeReal ? false : 'gitleaks não baixado nesta máquina' }, () => {
  const { raiz, g } = repoDeTeste()
  fs.mkdirSync(path.join(raiz, 'local', 'ferramentas', 'gitleaks'), { recursive: true })
  fs.copyFileSync(exeReal, path.join(raiz, 'local', 'ferramentas', 'gitleaks', EXE))
  fs.writeFileSync(path.join(raiz, 'limpo.txt'), 'nada demais\n'); g('add', 'limpo.txt')
  const ok = verificar(raiz)
  assert.equal(ok.status, 0, ok.stderr)
  fs.writeFileSync(path.join(raiz, 'conf.py'), chaveFalsa()); g('add', 'conf.py')
  const r = verificar(raiz)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /gitleaks achou possível segredo/)
  fs.rmSync(raiz, { recursive: true, force: true })
})
