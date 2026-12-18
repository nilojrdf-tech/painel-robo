import { test } from 'node:test'
import assert from 'node:assert/strict'
import { postDoPainel } from './origem_post.mjs'

const P = 8766
test('origem do painel, mesmo site: passa', () => {
  assert.equal(postDoPainel({ origin: 'http://127.0.0.1:8766', 'sec-fetch-site': 'same-origin' }, P), true)
  assert.equal(postDoPainel({ origin: 'http://localhost:8766' }, P), true)
})
test('Origin: null + Sec-Fetch-Site same-origin (navegador de verdade): passa', () => {
  assert.equal(postDoPainel({ origin: 'null', 'sec-fetch-site': 'same-origin' }, P), true)
})
test('Origin: null sem prova, ou de outro site: 403', () => {
  assert.equal(postDoPainel({ origin: 'null' }, P), false)
  assert.equal(postDoPainel({ origin: 'null', 'sec-fetch-site': 'cross-site' }, P), false)
  assert.equal(postDoPainel({ origin: 'null', 'sec-fetch-site': 'same-site' }, P), false)
})
test('origem errada ou ausente: 403', () => {
  assert.equal(postDoPainel({}, P), false)
  assert.equal(postDoPainel({ 'sec-fetch-site': 'same-origin' }, P), false)
  assert.equal(postDoPainel({ origin: 'http://evil.example', 'sec-fetch-site': 'same-origin' }, P), false)
  assert.equal(postDoPainel({ origin: 'http://127.0.0.1:9999', 'sec-fetch-site': 'same-origin' }, P), false)
  assert.equal(postDoPainel({ origin: 'http://127.0.0.1:8766', 'sec-fetch-site': 'cross-site' }, P), false)
})
