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

/* ---- auditoria: formatos que escapavam e falha do git que passava calada ---- */
// Dados FALSOS montados na hora, para este arquivo não ter nada que o próprio verificador barre.
const pastaGitBash = () => ['', 'c', 'Users', 'fulanodetal', 'projeto'].join('/')
const pastaWsl = () => ['', 'mnt', 'd', 'Users', 'fulanodetal'].join('/')
const emailFalso = () => 'fulano.detal' + '@' + 'escritorio-real.com.br'
const rodar = (cwd, modo, env = {}) => spawnSync(process.execPath, [path.join(cwd, 'ferramentas', 'verificar.mjs'), modo, '--sem-gitleaks'], {
  cwd, encoding: 'utf8', env: { ...process.env, TERMOS_PROIBIDOS: '', ...env },
})

test('pasta de usuário escrita do jeito do Git Bash e do WSL é barrada; a de exemplo passa', () => {
  const { raiz, g } = repoDeTeste()
  fs.writeFileSync(path.join(raiz, 'ok.md'), `cd ${['', 'c', 'Users', 'usuario', 'projeto'].join('/')}\nver https://exemplo.com/a/Users/lista\n`); g('add', 'ok.md')
  assert.equal(rodar(raiz, '--staged').status, 0)
  for (const [nome, texto] of [['bash.md', pastaGitBash()], ['wsl.md', `cd "${pastaWsl()}"`]]) {
    g('reset', '-q'); fs.writeFileSync(path.join(raiz, nome), texto + '\n'); g('add', nome)
    const r = rodar(raiz, '--staged')
    assert.equal(r.status, 1, nome)
    assert.match(r.stderr, /pasta de usuário do Windows \(Git Bash\/WSL\)/, nome)
    assert.doesNotMatch(r.stderr, /fulanodetal/)          // a mensagem não espalha o dado
  }
  fs.rmSync(raiz, { recursive: true, force: true })
})

test('arquivo em UTF-16 (com ou sem marca no começo) é conferido, no commit e no repositório inteiro', () => {
  const le = (s) => Buffer.from(s, 'utf16le')
  const casos = {
    'bom-le.txt': Buffer.concat([Buffer.from([0xff, 0xfe]), le(`contato: ${emailFalso()}\r\n`)]),
    'sem-bom.txt': le(`contato: ${emailFalso()}\r\n`),
    'bom-be.txt': Buffer.concat([Buffer.from([0xfe, 0xff]), le(`contato: ${emailFalso()}\r\n`).swap16()]),
  }
  for (const [nome, bytes] of Object.entries(casos)) {
    const { raiz, g } = repoDeTeste()
    fs.writeFileSync(path.join(raiz, nome), bytes); g('add', nome)
    const r = rodar(raiz, '--staged')
    assert.equal(r.status, 1, `${nome} (commit): ${r.stdout}`)
    assert.match(r.stderr, new RegExp(`${nome.replace('.', '\\.')}: e-mail`))
    g('commit', '-qm', 'arquivo de teste')
    const t = rodar(raiz, '--tudo')
    assert.equal(t.status, 1, `${nome} (tudo): ${t.stdout}`)
    assert.match(t.stderr, /e-mail/)
    fs.rmSync(raiz, { recursive: true, force: true })
  }
  // binário de verdade (bytes zero sem padrão de UTF-16) continua sem ser lido como texto no repositório inteiro
  const { raiz, g } = repoDeTeste()
  fs.writeFileSync(path.join(raiz, 'img.bin'), Buffer.from([0x89, 0x50, 0, 0, 0, 0x0d, 1, 2, 3, 0, 0, 0, 9, 9, 9, 9, 0, 0, 0, 0])); g('add', 'img.bin'); g('commit', '-qm', 'binario')
  assert.equal(rodar(raiz, '--tudo').status, 0)
  fs.rmSync(raiz, { recursive: true, force: true })
})

test('local/termos-proibidos.txt salvo em UTF-16 continua valendo', () => {
  const { raiz, g } = repoDeTeste()
  fs.mkdirSync(path.join(raiz, 'local'))
  fs.writeFileSync(path.join(raiz, 'local', 'termos-proibidos.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('# meus termos\r\nclientezebra\r\n', 'utf16le')]))
  fs.writeFileSync(path.join(raiz, 'c.txt'), 'relatório do ClienteZebra\n'); g('add', 'c.txt')
  const r = rodar(raiz, '--staged')
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stderr, /termo proibido/)
  fs.rmSync(raiz, { recursive: true, force: true })
})

test('git falhando: o verificador barra e explica, em vez de dizer "ok" sem conferir nada', () => {
  const { raiz, g } = repoDeTeste()
  fs.writeFileSync(path.join(raiz, 'd.txt'), `contato: ${emailFalso()}\n`); g('add', 'd.txt')
  // GIT_DIR apontando para o nada: todo comando do git falha ("not a git repository")
  for (const modo of ['--staged', '--tudo']) {
    const r = rodar(raiz, modo, { GIT_DIR: path.join(raiz, 'nao-existe') })
    assert.equal(r.status, 1, `${modo}: ${r.stdout}`)
    assert.match(r.stderr, /VERIFICADOR: não consegui conferir \(o comando "git /)
    assert.doesNotMatch(r.stdout, /VERIFICADOR: ok/)
  }
  fs.rmSync(raiz, { recursive: true, force: true })
})
