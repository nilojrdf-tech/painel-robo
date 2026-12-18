import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resumoCI } from './ci_main.mjs'
import { seloCIMain } from './novo.mjs'
import { chipCIMain } from './gerar_painel.mjs'

const u = (n) => `https://github.com/org/repo/actions/runs/${n}`
test('sem execuções: não rodou', () => {
  assert.equal(resumoCI([]).estado, 'sem')
  assert.equal(resumoCI(null).estado, 'sem')
})
test('em andamento: rodando', () => {
  const r = resumoCI([{ name: 'a', status: 'completed', conclusion: 'success', url: u(1) }, { name: 'b', status: 'in_progress', conclusion: '', url: u(2) }])
  assert.equal(r.estado, 'rodando'); assert.equal(r.url, u(2))
})
test('todas ok: verde', () => {
  assert.equal(resumoCI([{ name: 'a', status: 'completed', conclusion: 'success', url: u(1) }, { name: 'b', status: 'completed', conclusion: 'success', url: u(2) }]).estado, 'verde')
})
test('uma falha: vermelho com o link da que falhou, mesmo com outra rodando', () => {
  const r = resumoCI([{ name: 'a', status: 'completed', conclusion: 'success', url: u(1) }, { name: 'b', status: 'completed', conclusion: 'failure', url: u(2) }, { name: 'c', status: 'queued', url: u(3) }])
  assert.equal(r.estado, 'vermelho'); assert.equal(r.url, u(2)); assert.deepEqual(r.falhou, ['b'])
})
test('ignoradas e skipped não contam', () => {
  assert.equal(resumoCI([{ name: 'a', status: 'completed', conclusion: 'skipped', url: u(1) }]).estado, 'sem')
  assert.equal(resumoCI([{ name: 'a', status: 'completed', conclusion: 'skipped' }, { name: 'b', status: 'completed', conclusion: 'success', url: u(2) }]).estado, 'verde')
})
test('linha da main mostra o estado (tela nova e antiga)', () => {
  const c = { estado: 'rodando', url: u(9) }
  assert.match(seloCIMain({ branch: 'main' }, c), /rodando/)
  assert.match(seloCIMain({ branch: 'main' }, c), /runs\/9/)
  assert.match(seloCIMain({ branch: 'main' }, { estado: 'verde', url: u(1) }), /verde/)
  assert.match(seloCIMain({ branch: 'main' }, { estado: 'vermelho', url: u(1) }), /vermelho/)
  assert.match(seloCIMain({ branch: 'main' }, { estado: 'sem' }), /não rodou/)
  assert.match(seloCIMain({ branch: 'outra' }, c), /não rodou/)
  assert.match(chipCIMain({ branch: 'main' }, c), /CI da main: rodando/)
  assert.equal(chipCIMain({ branch: 'outra' }, c), '')
})
