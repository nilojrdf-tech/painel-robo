import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, utimesSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { comTrava, caminhoDaTrava } from './trava.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
const TRAVA = pathToFileURL(join(aqui, 'trava.mjs')).href
const pasta = () => mkdtempSync(join(tmpdir(), 'trava-'))

// Processo filho: lê um contador, soma 1 e grava, N vezes, tudo dentro da trava.
const FILHO = `
import { comTrava } from ${JSON.stringify(TRAVA)}
import { readFileSync, writeFileSync } from 'node:fs'
const [arq, n] = process.argv.slice(1)
for (let i = 0; i < Number(n); i++) comTrava(arq, () => {
  const v = Number(readFileSync(arq, 'utf8'))
  const t = Date.now(); while (Date.now() - t < 2) {}   // alarga a janela da corrida
  writeFileSync(arq, String(v + 1))
})`
const rodar = (arq, n) => new Promise((ok, erro) => {
  const p = spawn(process.execPath, ['--input-type=module', '-e', FILHO, arq, String(n)], { stdio: 'pipe' })
  let err = ''; p.stderr.on('data', (d) => (err += d)); p.on('close', (c) => (c === 0 ? ok() : erro(new Error(err))))
})

test('vários processos mudando o mesmo arquivo: nenhuma atualização se perde', async () => {
  const arq = join(pasta(), 'contador.txt'); writeFileSync(arq, '0')
  await Promise.all([1, 2, 3, 4].map(() => rodar(arq, 25)))
  assert.equal(readFileSync(arq, 'utf8'), '100')
  assert.equal(existsSync(caminhoDaTrava(arq)), false, 'a trava foi solta')
})

test('sem a trava a mesma corrida perde atualizações (prova de que o teste enxerga o defeito)', async () => {
  const arq = join(pasta(), 'c.txt'); writeFileSync(arq, '0')
  const sem = FILHO.replace('comTrava(arq, () => {', '((f) => f())(() => {')
  const roda = () => new Promise((ok) => { const p = spawn(process.execPath, ['--input-type=module', '-e', sem, arq, '25'], { stdio: 'ignore' }); p.on('close', ok) })
  await Promise.all([roda(), roda(), roda(), roda()])
  assert.ok(Number(readFileSync(arq, 'utf8')) < 100)
})

test('dentro do mesmo processo a trava pode ser pedida de novo e é solta no fim', () => {
  const arq = join(pasta(), 'a.txt')
  const r = comTrava(arq, () => comTrava(arq, () => { assert.ok(existsSync(caminhoDaTrava(arq))); return 7 }))
  assert.equal(r, 7)
  assert.equal(existsSync(caminhoDaTrava(arq)), false)
})

test('erro dentro da função solta a trava', () => {
  const arq = join(pasta(), 'e.txt')
  assert.throws(() => comTrava(arq, () => { throw new Error('boom') }), /boom/)
  assert.equal(existsSync(caminhoDaTrava(arq)), false)
})

test('trava de processo que morreu é tomada na hora', () => {
  const arq = join(pasta(), 'm.txt')
  const morto = spawnSync(process.execPath, ['-e', '0']); assert.equal(morto.status, 0)
  // pid de um processo que já terminou (reaproveitamento imediato do número é improvável)
  const filho = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' })
  writeFileSync(caminhoDaTrava(arq), `${Number(filho.stdout.trim())} ${Date.now()} sinalvelho\n`)
  const t = Date.now()
  assert.equal(comTrava(arq, () => 'ok', { esperaMs: 3000 }), 'ok')
  assert.ok(Date.now() - t < 2000, 'não esperou o limite inteiro')
  assert.equal(existsSync(caminhoDaTrava(arq)), false)
})

test('vários processos recuperam uma trava abandonada sem perder atualizações', async () => {
  const arq = join(pasta(), 'recuperacao.txt'); writeFileSync(arq, '0')
  const filho = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' })
  writeFileSync(caminhoDaTrava(arq), `${Number(filho.stdout.trim())} ${Date.now()} abandonada\n`)
  await Promise.all([1, 2, 3, 4].map(() => rodar(arq, 25)))
  assert.equal(readFileSync(arq, 'utf8'), '100')
  assert.equal(existsSync(caminhoDaTrava(arq)), false)
  assert.equal(existsSync(caminhoDaTrava(arq) + '.recuperando'), false)
})

test('recuperação interrompida não remove a trava nem aguarda indefinidamente', () => {
  const arq = join(pasta(), 'recuperacao-interrompida.txt')
  const filho = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' })
  const lock = caminhoDaTrava(arq)
  writeFileSync(lock, `${Number(filho.stdout.trim())} ${Date.now()} abandonada\n`)
  writeFileSync(lock + '.recuperando', '')
  assert.throws(() => comTrava(arq, () => 1, { esperaMs: 150 }), /ocupada por outro processo/)
  assert.ok(existsSync(lock))
})

test('trava de processo vivo, mesmo parada há muito tempo, NÃO é tomada: quem espera recebe erro claro', () => {
  const arq = join(pasta(), 'v.txt')
  const lock = caminhoDaTrava(arq)
  writeFileSync(lock, `${process.pid} ${Date.now()} sinalvelho\n`)   // pid vivo (este mesmo)
  const antigo = new Date(Date.now() - 120_000); utimesSync(lock, antigo, antigo)
  assert.throws(() => comTrava(arq, () => 'ok', { esperaMs: 150, velhaMs: 30_000 }), /ocupada por outro processo/)
  assert.match(readFileSync(lock, 'utf8'), /sinalvelho/, 'a trava do processo vivo continua')
  rmSync(lock)
})

test('trava ilegível (sem pid) e antiga é tomada pelo tempo', () => {
  const arq = join(pasta(), 'i.txt')
  const lock = caminhoDaTrava(arq)
  writeFileSync(lock, 'lixo quebrado')
  const antigo = new Date(Date.now() - 120_000); utimesSync(lock, antigo, antigo)
  assert.equal(comTrava(arq, () => 'ok', { esperaMs: 3000, velhaMs: 30_000 }), 'ok')
})

test('trava de processo vivo e recente: espera e, passado o limite, dá erro claro sem apagar a trava', () => {
  const arq = join(pasta(), 'o.txt')
  const lock = caminhoDaTrava(arq)
  writeFileSync(lock, `${process.pid} ${Date.now()} sinaldooutro\n`)
  assert.throws(() => comTrava(arq, () => 1, { esperaMs: 150 }), /ocupada por outro processo/)
  assert.ok(existsSync(lock), 'a trava do outro continua')
  assert.match(readFileSync(lock, 'utf8'), /sinaldooutro/)
  rmSync(lock)
})

test('quem solta não apaga a trava que outro tomou no meio do caminho', () => {
  const arq = join(pasta(), 'x.txt')
  comTrava(arq, () => { writeFileSync(caminhoDaTrava(arq), `${process.pid} ${Date.now()} outrosinal\n`) })
  assert.ok(existsSync(caminhoDaTrava(arq)))
  rmSync(caminhoDaTrava(arq))
})
