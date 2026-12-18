import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmp = mkdtempSync(join(tmpdir(), 'ganchos-'))
process.env.CLAUDE_SETTINGS = join(tmp, 'claude', 'settings.json')
process.env.PAINEL_GANCHOS_DADOS = join(tmp, 'copias')
const g = await import('./ganchos.mjs')
const S = process.env.CLAUDE_SETTINGS
const ORIGINAL = '{\n    "theme": "dark",\n    "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "echo meu" } ] } ] }\n}'

test('ligar acrescenta só as entradas do PainelRobô e desligar volta byte a byte', () => {
  mkdirSync(join(tmp, 'claude'), { recursive: true })
  writeFileSync(S, ORIGINAL)
  assert.equal(g.estadoGanchos().ligados, false)
  const r = g.ligarGanchos()
  assert.match(r.texto, /Ganchos ligados/)
  const j = JSON.parse(readFileSync(S, 'utf8'))
  assert.equal(j.theme, 'dark')
  assert.equal(j.hooks.Stop.length, 2)                      // o do dono continua
  assert.equal(j.hooks.Stop[0].hooks[0].command, 'echo meu')
  assert.ok(j.hooks.SessionStart)
  assert.equal(g.estadoGanchos().ligados, true)
  assert.match(g.ligarGanchos().texto, /já estavam ligados/)
  assert.match(g.desligarGanchos().texto, /exatamente como era/)
  assert.equal(readFileSync(S, 'utf8'), ORIGINAL)
  assert.equal(g.estadoGanchos().ligados, false)
})

test('se o arquivo mudou depois de ligar, desligar tira só as entradas do PainelRobô', () => {
  writeFileSync(S, ORIGINAL)
  g.ligarGanchos()
  const j = JSON.parse(readFileSync(S, 'utf8')); j.model = 'opus'; writeFileSync(S, JSON.stringify(j))
  assert.match(g.desligarGanchos().texto, /tirei só as entradas/)
  const d = JSON.parse(readFileSync(S, 'utf8'))
  assert.equal(d.model, 'opus')
  assert.deepEqual(Object.keys(d.hooks), ['Stop'])
  assert.equal(d.hooks.Stop[0].hooks[0].command, 'echo meu')
})

test('sem settings.json: liga criando e desliga apagando', () => {
  unlinkSync(S)
  g.ligarGanchos()
  assert.equal(existsSync(S), true)
  g.desligarGanchos()
  assert.equal(existsSync(S), false)
})

test('JSON inválido: recusa e não mexe', () => {
  writeFileSync(S, '{ quebrado')
  assert.throws(() => g.ligarGanchos(), /não é um JSON válido/)
  assert.equal(readFileSync(S, 'utf8'), '{ quebrado')
  assert.match(g.estadoGanchos().erro, /não é um JSON válido/)
})
