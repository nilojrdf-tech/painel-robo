/* Testes do caminho crítico (PERT/CPM) da lista de andamento. Dados inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calcularPert, montarPainel } from './andamento_pert.mjs'

const fonte = {
  marcos: [{ nome: 'Entrega', tarefa: 'c' }],
  tarefas: [
    { id: 'a', nome: 'A', situacao: 'trabalhando', duracao: 30 },
    { id: 'b', nome: 'B', situacao: 'fila', duracao: 10 },
    { id: 'c', nome: 'C', situacao: 'fila', duracao: 20, depende_de: ['a', 'b'] },
    { id: 'x', nome: 'X', situacao: 'pronto', percentual: 100, duracao: 0 },
    { id: 'v', nome: 'V', situacao: 'fila', duracao: 0, adiada: true },
  ],
}

test('ES, EF, folga e caminho crítico calculados', () => {
  const { tarefas, T } = calcularPert(fonte.tarefas)
  const t = Object.fromEntries(tarefas.map((x) => [x.id, x]))
  assert.equal(T, 50)
  assert.deepEqual([t.a.ES, t.a.EF, t.a.folga], [0, 30, 0])
  assert.deepEqual([t.b.ES, t.b.EF, t.b.folga], [0, 10, 20])
  assert.deepEqual([t.c.ES, t.c.EF, t.c.folga], [30, 50, 0])
  assert.ok(t.a.critica && t.c.critica && !t.b.critica && !t.v.critica)
})

test('painel: críticas primeiro, renumerado, pronto some, adiada por último, marcos pela cadeia', () => {
  const p = montarPainel(fonte, { agora: new Date(2026, 11, 19, 10, 0) })
  assert.deepEqual(p.tarefas.map((t) => t.nome), ['1. ⚡ A', '2. ⚡ C', '3. B', '4. V'])
  assert.deepEqual(p.tarefas[1].depende_de, [1, 3])
  assert.match(p.tarefas[2].estado, /pode começar já · folga de 20 min/)
  assert.equal(p.tarefas[3].previsao, 'adiado até você pedir')
  assert.deepEqual(p.marcos, [{ nome: 'Entrega', minutos: 50 }])
  assert.equal(p.termino_minutos, 50)
})

test('dependência em círculo ou inexistente é recusada com mensagem clara', () => {
  assert.throws(() => calcularPert([{ id: 'a', depende_de: ['b'] }, { id: 'b', depende_de: ['a'] }]), /círculo/)
  assert.throws(() => calcularPert([{ id: 'a', depende_de: ['z'] }]), /não existe/)
})
