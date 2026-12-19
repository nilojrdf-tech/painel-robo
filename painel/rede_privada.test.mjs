import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ipTailscale, enderecosExtras, hostPermitido } from './rede_privada.mjs'
import { postDoPainel } from './origem_post.mjs'

test('só IPv4 da faixa do Tailscale vale', () => {
  assert.equal(ipTailscale('100.72.115.68'), '100.72.115.68')
  assert.equal(ipTailscale(' 100.64.0.1 '), '100.64.0.1')
  assert.equal(ipTailscale('100.127.255.254'), '100.127.255.254')
})

test('0.0.0.0, IP público, IP local e texto são recusados', () => {
  for (const ruim of ['0.0.0.0', '143.95.175.239', '192.168.0.5', '127.0.0.1', '100.63.0.1', '100.128.0.1', '100.72.115.300', 'meu-servidor', '', undefined, '100.72.115.68:8766'])
    assert.equal(ipTailscale(ruim), null, String(ruim))
})

test('lista: ignora o que não vale e repetidos', () => {
  assert.deepEqual(enderecosExtras('100.72.115.68, 0.0.0.0 ,100.72.115.68,8.8.8.8,100.64.0.9'), ['100.72.115.68', '100.64.0.9'])
  assert.deepEqual(enderecosExtras(''), [])
  assert.deepEqual(enderecosExtras(undefined), [])
})

test('Host: padrão continua igual; o IP extra só vale com a porta certa', () => {
  assert.equal(hostPermitido('127.0.0.1:8766', 8766), true)
  assert.equal(hostPermitido('localhost:8766', 8766), true)
  assert.equal(hostPermitido('100.72.115.68:8766', 8766), false)
  assert.equal(hostPermitido('100.72.115.68:8766', 8766, ['100.72.115.68']), true)
  assert.equal(hostPermitido('100.72.115.68:9999', 8766, ['100.72.115.68']), false)
  assert.equal(hostPermitido('evil.example:8766', 8766, ['100.72.115.68']), false)
  assert.equal(hostPermitido('100.72.115.69:8766', 8766, ['100.72.115.68']), false)
  assert.equal(hostPermitido(undefined, 8766, ['100.72.115.68']), false)
})

test('formulário (POST): origem do IP extra passa; de outro IP ou sem extras, não', () => {
  const ex = ['100.72.115.68']
  assert.equal(postDoPainel({ origin: 'http://100.72.115.68:8766', 'sec-fetch-site': 'same-origin' }, 8766, ex), true)
  assert.equal(postDoPainel({ origin: 'http://100.72.115.68:8766', 'sec-fetch-site': 'same-origin' }, 8766), false)
  assert.equal(postDoPainel({ origin: 'http://100.72.115.69:8766', 'sec-fetch-site': 'same-origin' }, 8766, ex), false)
  assert.equal(postDoPainel({ origin: 'http://100.72.115.68:8766', 'sec-fetch-site': 'cross-site' }, 8766, ex), false)
})
