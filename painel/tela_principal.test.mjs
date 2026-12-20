import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./painel-servidor.mjs', import.meta.url), 'utf8')

test('só existe a tela nova: / , /painel, /antigo, /robo e /p/<apelido> só levam a ela', () => {
  assert.match(src, /rota === '\/antigo'/)
  assert.match(src, /return ir\('\/novo'\)/)
  assert.match(src, /rota === '\/robo'\) return ir\('\/novo\/robo'\)/)
  assert.match(src, /return ir\(`\/novo\/p\/\$\{mp\[1\]\}`\)/)
})
