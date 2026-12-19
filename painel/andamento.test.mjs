/* Testes do bloco "Andamento" (barras vivas). Arquivos temporários; dados inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lerAndamento, andamentoHtml } from './andamento.mjs'

const pasta = mkdtempSync(join(tmpdir(), 'andamento-'))
const arq = join(pasta, 'painel.json')
const grava = (o, idadeMin = 0) => { writeFileSync(arq, typeof o === 'string' ? o : JSON.stringify(o)); const t = new Date(Date.now() - idadeMin * 60000); utimesSync(arq, t, t) }
const tarefas = [
  { nome: '1. Trabalhando', percentual: 50, situacao: 'trabalhando', estado: 'etapa 4 de 8', previsao: 'falta ~3 h', critica: true },
  { nome: '2. Decidir X', percentual: 0, situacao: 'dono', estado: 'responda' },
  { nome: '3. Fila', percentual: 0, situacao: 'fila' },
  { nome: '4. Pronta', percentual: 100, situacao: 'trabalhando' },
  { nome: '5. Outra pronta', percentual: 30, situacao: 'pronto' },
]

test('lista todas as tarefas; "pronto" (e 100%) não aparece', () => {
  grava({ atualizado: '19/12 01:05', tarefas })
  const d = lerAndamento({ arquivo: arq })
  assert.deepEqual(d.tarefas.map((t) => t.nome), ['1. Trabalhando', '2. Decidir X', '3. Fila'])
  const h = andamentoHtml(d)
  assert.ok(!h.includes('Pronta')); assert.match(h, /Andamento · 3 tarefas/); assert.match(h, /1 esperando você/); assert.match(h, /⚡/)
  assert.match(h, /⏱ falta ~3 h/)
})

test('laranja só em "dono" (e parado); animação só em "trabalhando"', () => {
  grava({ tarefas })
  const h = andamentoHtml(lerAndamento({ arquivo: arq }))
  assert.equal((h.match(/anx-dono/g) || []).length, 1)
  assert.equal((h.match(/class="anx anx-fila"/g) || []).length, 1)
  assert.equal((h.match(/class="anx anx-trabalhando"/g) || []).length, 1)
})

test('trabalhando que o arquivo não atualiza há muito tempo vira "parado?" (laranja, com aviso)', () => {
  grava({ tarefas }, 90)
  const h = andamentoHtml(lerAndamento({ arquivo: arq }))
  assert.match(h, /anx-parado/); assert.match(h, /Parado\?/); assert.ok(!/class="anx anx-trabalhando"/.test(h))
})

test('arquivo meio escrito não derruba: vale a última leitura boa; sem arquivo, bloco vazio', () => {
  grava({ tarefas })
  lerAndamento({ arquivo: arq })
  grava('{"tarefas": [ {"nome": "x"')
  const d = lerAndamento({ arquivo: arq })
  assert.equal(d.tarefas.length, 3); assert.ok(d.erro)
  assert.equal(andamentoHtml(lerAndamento({ arquivo: join(pasta, 'nao-existe.json') })), '')
})

test('por projeto: só as tarefas daquele projeto; texto perigoso é escapado', () => {
  grava({ tarefas: [{ nome: '<b>A</b>', situacao: 'fila', projeto: 'painelrobo' }, { nome: 'B', situacao: 'fila', projeto: 'outro' }] })
  const d = lerAndamento({ arquivo: arq })
  const h = andamentoHtml(d, { apelido: 'painelrobo' })
  assert.match(h, /Andamento · 1 tarefa/); assert.ok(!h.includes('<b>A</b>')); assert.match(h, /&lt;b&gt;/)
  assert.equal(andamentoHtml(d, { apelido: 'ninguem' }), '')
  rmSync(pasta, { recursive: true, force: true })
})
