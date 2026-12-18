/* Testes da limpeza da lista "Trabalhando agora" (parado? e item que some). Dados inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { analisar, situacaoTarefa } from './atividade.mjs'
import { estadoTarefas } from './gerar_painel.mjs'

const PASTA = join(tmpdir(), 'projetos-teste', 'Alfa')
const T0 = new Date(2026, 11, 17, 10, 0, 0).getTime()
const em = (min) => new Date(T0 + min * 60000)
const ev = (min, evento, session_id = 's1', extra = {}) => ({ hora: em(min).toISOString(), evento, session_id, agent_id: null, agent_type: null, ferramenta: null, id_uso: null, pasta: PASTA, projeto: 'Alfa', descricao: null, ...extra })
const item = (min) => ({ pasta: 'Alfa', oque: 'fazer algo', inicio: min == null ? null : em(min).getTime() })

test('item recente com sessão trabalhando: normal', () => {
  const r = analisar([ev(0, 'UserPromptSubmit'), ev(20, 'PostToolUse')], { agora: em(30) })
  const s = situacaoTarefa(item(5), r, em(30).getTime())
  assert.deepEqual([s.parado, s.sumiu], [false, false])
})

test('61 min sem atividade: parado?', () => {
  const r = analisar([ev(0, 'UserPromptSubmit')], { agora: em(70) })
  const s = situacaoTarefa(item(0), r, em(61).getTime())
  assert.equal(s.parado, true); assert.equal(s.sumiu, false)
  assert.equal(situacaoTarefa(item(0), r, em(59).getTime()).parado, false)
})

test('atividade recente do projeto vale mais que a hora do item', () => {
  const r = analisar([ev(0, 'UserPromptSubmit'), ev(100, 'PostToolUse')], { agora: em(110) })
  assert.equal(situacaoTarefa(item(0), r, em(110).getTime()).parado, false)
})

test('Stop depois do item: some; atividade depois do Stop: volta', () => {
  const stop = analisar([ev(1, 'UserPromptSubmit'), ev(10, 'Stop')], { agora: em(20) })
  assert.equal(situacaoTarefa(item(0), stop, em(20).getTime()).sumiu, true)
  const volta = analisar([ev(1, 'UserPromptSubmit'), ev(10, 'Stop'), ev(15, 'UserPromptSubmit')], { agora: em(20) })
  assert.equal(situacaoTarefa(item(0), volta, em(20).getTime()).sumiu, false)
  // item escrito depois do Stop: continua
  assert.equal(situacaoTarefa(item(12), stop, em(20).getTime()).sumiu, false)
  // sessão encerrada também some
  const fim = analisar([ev(1, 'UserPromptSubmit'), ev(10, 'SessionEnd')], { agora: em(20) })
  assert.equal(situacaoTarefa(item(0), fim, em(20).getTime()).sumiu, true)
})

test('outro projeto não interfere; sem projeto conhecido, sem hora ou sem dados não quebra', () => {
  const r = analisar([ev(1, 'UserPromptSubmit', 's2', { projeto: 'Beta', pasta: join(tmpdir(), 'projetos-teste', 'Beta') }), ev(10, 'Stop', 's2', { projeto: 'Beta', pasta: join(tmpdir(), 'projetos-teste', 'Beta') })], { agora: em(20) })
  assert.equal(situacaoTarefa(item(0), r, em(20).getTime()).sumiu, false)
  assert.equal(situacaoTarefa({ pasta: 'Desconhecido', oque: 'x', inicio: null }, r).parado, false)
  assert.doesNotThrow(() => situacaoTarefa({}, undefined))
  assert.doesNotThrow(() => situacaoTarefa(item(0), { ausente: true }))
  const r2 = analisar([ev(1, 'UserPromptSubmit'), ev(10, 'Stop')], { agora: em(20) })
  assert.equal(situacaoTarefa(item(null), r2, em(20).getTime()).sumiu, false)
})

test('estadoTarefas (telas nova e antiga) traz sumiu e paradoQ', () => {
  const agora = Date.now()
  const mk = (min) => new Date(agora - min * 60000).toISOString()
  const e = (min, evento, projeto) => ({ hora: mk(min), evento, session_id: projeto, agent_id: null, pasta: join(tmpdir(), projeto), projeto, descricao: null })
  const ativ = analisar([e(200, 'UserPromptSubmit', 'Alfa'), e(150, 'UserPromptSubmit', 'Beta'), e(100, 'Stop', 'Beta')], { agora: new Date(agora) })
  const d = { controle: { trabalhando: [
    { pasta: 'Alfa', oque: 'a', inicio: agora - 90 * 60000, hora: '00:00' },
    { pasta: 'Beta', oque: 'b', inicio: agora - 180 * 60000, hora: '00:00' },
    { pasta: 'Gama', oque: 'c', inicio: agora - 5 * 60000, hora: '00:00' }] },
  vivo: { sinais: [], progresso: new Map() }, atividade: ativ }
  const r = estadoTarefas(d)
  assert.equal(r[0].paradoQ, true)
  assert.equal(r[1].sumiu, true)
  assert.deepEqual([r[2].sumiu, r[2].paradoQ], [false, false])
})
