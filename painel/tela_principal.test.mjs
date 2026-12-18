import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./painel-servidor.mjs', import.meta.url), 'utf8')

test('tela nova é a principal: / , /painel, /robo e /p/<apelido> levam à tela nova', () => {
  assert.match(src, /rota === '\/' \|\| rota === '\/painel'\) return ir\('\/novo'\)/)
  assert.match(src, /rota === '\/robo'\) return ir\('\/novo\/robo'\)/)
  assert.match(src, /return ir\(`\/novo\/p\/\$\{mp\[1\]\}`\)/)
})
test('a tela antiga fica guardada em /antigo e volta a ser a principal com local/painel/TELA-ANTIGA', () => {
  assert.match(src, /\/antigo/)
  assert.match(src, /TELA-ANTIGA/)
  assert.match(src, /if \(!antigaPrincipal\)/)
})
