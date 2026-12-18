import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entregaQueCobre, perguntasPendentes, palavras } from './pergunta_feita.mjs'

const T = Date.parse('2026-12-18T16:43:30Z')
const pergunta = 'Posso atualizar o plano marcando o que já está pronto no código?'
const pr78 = { titulo: 'docs: plano v1.8 marca o que está pronto no código; percentual do painel por itens', quando: Date.parse('2026-12-18T18:01:24Z') }

test('a entrega que fez o que a pergunta pedia tira a pergunta da lista', () => {
  assert.ok(palavras(pergunta).length >= 4)
  assert.equal(entregaQueCobre(pergunta, [pr78], T), pr78)
  assert.deepEqual(perguntasPendentes([{ texto: pergunta }], null, T, { entregas: [pr78] }), [])
})
test('entrega de outro assunto, ou anterior à pergunta, não tira', () => {
  const outra = { titulo: 'feat: tela de login com recuperação de senha', quando: pr78.quando }
  assert.equal(entregaQueCobre(pergunta, [outra], T), null)
  assert.equal(entregaQueCobre(pergunta, [{ ...pr78, quando: T - 3600_000 }], T), null)
  assert.equal(perguntasPendentes([{ texto: pergunta }], null, T, { entregas: [outra] }).length, 1)
})
test('pergunta curta demais nunca sai sozinha (pouco texto para comparar)', () => {
  assert.equal(entregaQueCobre('Pode seguir?', [{ titulo: 'Pode seguir com tudo', quando: T + 1 }], T), null)
})
