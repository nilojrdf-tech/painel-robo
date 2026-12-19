/* Testes da atualização automática do andamento. Dados inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lerFila, montarFonte } from './andamento_auto.mjs'
import { montarPainel } from './andamento_pert.mjs'

const FILA = `- [x] T1 | ALTA | Area: a | Depende: nenhuma | Projeto: PainelRobô | Pasta: p | Escopo: x | MaxArquivos: 1 | Feita. Arquivos: x.
- [ ] T2 | ALTA | Area: a | Depende: T1 | Projeto: PainelRobô | Pasta: p | Escopo: x | MaxArquivos: 1 | Segunda tarefa. Arquivos: x. Motivo (plano): y
- [ ] T3 | MEDIA | Area: a | Depende: T2 | Projeto: PainelRobô | Pasta: p | Escopo: x | MaxArquivos: 1 | Terceira
- [ ] T4 | MEDIA | Area: a | Depende: nenhuma | Projeto: OutroProjeto | Pasta: p | Escopo: x | MaxArquivos: 1 | De outro projeto
  - NOTA: linha de nota não é tarefa`

test('lê só as tarefas do projeto e o nome curto', () => {
  const f = lerFila(FILA)
  assert.deepEqual(f.map((t) => [t.id, t.estado, t.depende]), [['t1', 'x', []], ['t2', ' ', ['t1']], ['t3', ' ', ['t2']]])
  assert.equal(f[1].nome, 'T2: Segunda tarefa')
})

test('feita sai, rodando vira trabalhando, o resto fica na fila; as à mão continuam', () => {
  const status = { estado: 'rodando', pid: process.pid, tarefa: 'T2', inicioTarefa: Date.now() - 10 * 60000 }
  const fonte = montarFonte({ manual: { palavra_dono: 'x', marcos: [], tarefas: [{ id: 'front', nome: 'Auditoria', situacao: 'fila', duracao: 60 }] }, fila: lerFila(FILA), status })
  const t = Object.fromEntries(fonte.tarefas.map((x) => [x.id, x]))
  assert.equal(t.t1, undefined)
  assert.equal(t.t2.situacao, 'trabalhando')
  assert.deepEqual(t.t2.depende_de, [])        // T1 já foi feita
  assert.equal(t.t3.situacao, 'fila')
  assert.ok(t.front)
  assert.deepEqual(fonte.marcos, [{ nome: 'Fila do robô terminada', tarefa: 't3' }])
  const p = montarPainel(fonte)
  assert.equal(p.tarefas.filter((x) => x.situacao === 'trabalhando').length, 1)
})

test('robô parado (PID morto) não conta como trabalhando', () => {
  const status = { estado: 'rodando', pid: 99999999, tarefa: 'T2' }
  const fonte = montarFonte({ manual: { tarefas: [] }, fila: lerFila(FILA), status })
  assert.equal(fonte.tarefas.find((x) => x.id === 't2').situacao, 'fila')
})

test('tarefa travada [!] aparece como "precisa de você" com o motivo', () => {
  const fila = lerFila('- [!] T9 | ALTA | Area: a | Depende: nenhuma | Projeto: PainelRobô | Pasta: p | Escopo: x | MaxArquivos: 1 | Nove\n  - MOTIVO: bloqueada pelo Claude: rode git add')
  assert.equal(fila[0].estado, '!')
  const f = montarFonte({ manual: { tarefas: [] }, fila, status: null })
  assert.equal(f.tarefas[0].situacao, 'dono')
  assert.match(f.tarefas[0].estado, /rode git add/)
})

test('geral conta o que já terminou: tarefa pronta que sai da lista não derruba o número', async () => {
  const { concluidasDe, geralDe, montarFonte } = await import('./andamento_auto.mjs')
  const fila = [{ id: 't1', estado: 'x', depende: [], nome: 'T1', motivo: '' }, { id: 't2', estado: 'x', depende: [], nome: 'T2', motivo: '' }, { id: 't3', estado: ' ', depende: [], nome: 'T3', motivo: '', pasta: 'a' }]
  const manual = { concluidas_base: 1, tarefas: [{ id: 'a', nome: 'A', situacao: 'pronto', percentual: 100 }, { id: 'b', nome: 'B', situacao: 'fila', percentual: 0 }] }
  assert.equal(concluidasDe({ manual, fila }), 1 + 2 + 1)
  const fonte = montarFonte({ manual, fila, status: null })
  assert.equal(fonte.tarefas.some((t) => t.id === 'a'), false)   // pronta: fora da lista
  assert.equal(geralDe(4, fonte.tarefas), Math.round(400 / 6))    // 4 prontas + t3 + b a 0%
  assert.equal(geralDe(0, []), 0)
  assert.equal(geralDe(0, [{ percentual: 40 }, { percentual: 20 }]), 30)
})
