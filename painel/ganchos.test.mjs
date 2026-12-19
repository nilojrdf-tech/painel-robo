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

test('já tinha o registrar e falta o empurrador: liga acrescenta só o que falta', () => {
  writeFileSync(S, ORIGINAL)
  g.ligarGanchos()
  const j = JSON.parse(readFileSync(S, 'utf8'))
  // tira só o empurrador, como se o usuário tivesse ligado numa versão anterior
  j.hooks.Stop = j.hooks.Stop.map((x) => ({ ...x, hooks: x.hooks.filter((h) => !h.command.includes('empurrador.mjs')) }))
  writeFileSync(S, JSON.stringify(j))
  const e = g.estadoGanchos()
  assert.equal(e.ligados, false)
  assert.equal(e.parcial, true)
  g.ligarGanchos()
  const d = JSON.parse(readFileSync(S, 'utf8'))
  const cmds = d.hooks.Stop.flatMap((x) => x.hooks.map((h) => h.command))
  assert.equal(cmds.filter((c) => c.includes('registrar.mjs')).length, 1)
  const emp = d.hooks.Stop.flatMap((x) => x.hooks).filter((h) => h.command.includes('empurrador.mjs'))
  assert.equal(emp.length, 1)
  assert.equal(emp[0].async, undefined)
  assert.equal(emp[0].timeout, 10)
  assert.equal(g.estadoGanchos().ligados, true)
  // desligar volta ao arquivo de antes do último "ligar" (o parcial); depois, com o arquivo mudado, tira os dois comandos
  const j2 = JSON.parse(readFileSync(S, 'utf8')); j2.model = 'x'; writeFileSync(S, JSON.stringify(j2))
  g.desligarGanchos()
  const f = JSON.parse(readFileSync(S, 'utf8'))
  assert.ok(!JSON.stringify(f).includes('empurrador.mjs') && !JSON.stringify(f).includes('registrar.mjs'))
  assert.equal(f.hooks.Stop[0].hooks[0].command, 'echo meu')
})

// Auditoria do back end (18/12/2026): ligado só em parte → ligar → desligar. A cópia de antes já tinha ganchos do PainelRobô;
// devolvê-la inteira deixaria os ganchos antigos ligados com a mensagem "voltou como era".
test('ligado só em parte: depois de ligar e desligar não sobra nenhum gancho do PainelRobô', () => {
  writeFileSync(S, ORIGINAL)
  g.ligarGanchos()
  const j = JSON.parse(readFileSync(S, 'utf8'))
  j.hooks.Stop = j.hooks.Stop.map((x) => ({ ...x, hooks: x.hooks.filter((h) => !h.command.includes('empurrador.mjs')) })).filter((x) => x.hooks.length)
  writeFileSync(S, JSON.stringify(j))
  try { unlinkSync(join(process.env.PAINEL_GANCHOS_DADOS, 'estado.json')) } catch { /* como numa versão antiga, sem estado */ }
  assert.equal(g.estadoGanchos().parcial, true)
  g.ligarGanchos()
  assert.equal(g.estadoGanchos().ligados, true)
  g.desligarGanchos()
  const fim = readFileSync(S, 'utf8')
  assert.doesNotMatch(fim, /registrar\.mjs|empurrador\.mjs/)
  assert.match(fim, /echo meu/)
  const e = g.estadoGanchos()
  assert.equal(e.ligados, false)
  assert.equal(e.parcial, false)
})
