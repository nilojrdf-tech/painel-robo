/* Testes da limpeza de "Trabalhando agora": parado? e linhas já na main. Repositório git temporário; nomes genéricos. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { analisar, situacaoTarefa } from './atividade.mjs'
import { lerLigacoes, numerosPR } from './ligacao.mjs'
import { estadoTarefas } from './gerar_painel.mjs'
import { git as gitLeitura } from './leitura.mjs'
const de = (m, pasta) => [...m].find(([k]) => k.startsWith(pasta + '\u0000'))?.[1]

const T0 = new Date(2026, 11, 17, 10, 0, 0).getTime()
const em = (min) => new Date(T0 + min * 60000)
const PASTA = join(tmpdir(), 'projetos-teste', 'Alfa')
const ev = (min, evento, session_id = 's1', extra = {}) => ({ hora: em(min).toISOString(), evento, session_id, agent_id: null, agent_type: null, ferramenta: null, id_uso: null, pasta: PASTA, projeto: 'Alfa', descricao: null, ...extra })
const item = (min) => ({ pasta: 'Alfa', oque: 'fazer algo', inicio: min == null ? null : em(min).getTime() })

test('item recente: normal; 61 min sem atividade: parado; 59 min: normal', () => {
  const r = analisar([ev(0, 'UserPromptSubmit'), ev(20, 'PostToolUse')], { agora: em(30) })
  assert.equal(situacaoTarefa(item(5), r, em(30).getTime()).parado, false)
  const r2 = analisar([ev(0, 'UserPromptSubmit')], { agora: em(70) })
  assert.equal(situacaoTarefa(item(0), r2, em(61).getTime()).parado, true)
  assert.equal(situacaoTarefa(item(0), r2, em(59).getTime()).parado, false)
})

test('evento recente do projeto vale mais que a hora do item; Stop NÃO faz o item sumir', () => {
  const r = analisar([ev(0, 'UserPromptSubmit'), ev(100, 'PostToolUse')], { agora: em(110) })
  assert.equal(situacaoTarefa(item(0), r, em(110).getTime()).parado, false)
  const stop = analisar([ev(1, 'UserPromptSubmit'), ev(10, 'Stop')], { agora: em(20) })
  const s = situacaoTarefa(item(0), stop, em(20).getTime())
  assert.equal(s.sumiu, undefined); assert.equal(s.parado, false)
})

test('sem dados, sem hora ou sem projeto conhecido não quebra', () => {
  assert.doesNotThrow(() => situacaoTarefa({}, undefined))
  assert.doesNotThrow(() => situacaoTarefa(item(0), { ausente: true }))
  assert.equal(situacaoTarefa({ pasta: 'X', oque: 'y', inicio: null }, { porSessao: [] }).parado, false)
})

test('numerosPR', () => assert.deepEqual(numerosPR('PR 77 e #12 e https://x/pull/5'), [77, 12, 5]))

/* repositório temporário: origin/main com PR juntado (#77) e uma branch ainda não juntada */
function repo() {
  const raiz = mkdtempSync(join(tmpdir(), 'ligacao-'))
  const run = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim()
  const origem = join(raiz, 'origem'); mkdirSync(origem)
  run(origem, 'init', '-q', '-b', 'main')
  writeFileSync(join(origem, 'a.txt'), '1'); run(origem, 'add', '.'); run(origem, 'commit', '-q', '-m', 'inicio')
  const proj = join(raiz, 'proj')
  run(raiz, 'clone', '-q', origem, proj)
  // PR 77 juntado depois do início das linhas de teste
  run(origem, 'checkout', '-q', '-b', 'feat/calculadora-10-1')
  writeFileSync(join(origem, 'b.txt'), '2'); run(origem, 'add', '.'); run(origem, 'commit', '-q', '-m', 'feat: calculadora 10.1')
  run(origem, 'checkout', '-q', 'main')
  run(origem, 'merge', '-q', '--no-ff', 'feat/calculadora-10-1', '-m', 'Merge pull request #77 from dono/feat/calculadora-10-1')
  run(proj, 'fetch', '-q', 'origin')
  return { proj, run }
}
const gitL = (a, c) => gitLeitura(a, c)
const ontem = Date.now() - 3 * 3600_000

test('ligação: PR juntado, nome da pasta em PR juntado, linha sem ligação, PR aberto, pasta inexistente', async () => {
  const { proj } = repo()
  const tarefas = [
    { pasta: 'calculadora-10-1', oque: 'calculadora 10.1: testes rodando (PR 77)', inicio: ontem },
    { pasta: 'calculadora-10-1', oque: 'testes rodando', inicio: ontem },
    { pasta: 'outra-coisa', oque: 'sem ligação nenhuma', inicio: ontem },
    { pasta: 'aberta', oque: 'PR 99 no teste do GitHub', inicio: ontem },
    { pasta: 'Alfa', oque: 'calculadora', inicio: ontem }]
  const { porPasta, prsJuntados } = await lerLigacoes(tarefas, proj, { git: gitL })
  assert.ok(prsJuntados.has(77))
  const l = de(porPasta, 'calculadora-10-1')
  assert.equal(l.feito, true); assert.match(l.motivo, /77/); assert.equal(l.pastaExiste, false)
  assert.equal(de(porPasta, 'outra-coisa').feito, false)
  assert.equal(de(porPasta, 'aberta').feito, false)
  assert.equal(de(porPasta, 'Alfa').feito, false)
  // sem PR no texto: liga só pelo nome da pasta
  const so = await lerLigacoes([tarefas[1]], proj, { git: gitL })
  assert.equal(de(so.porPasta, 'calculadora-10-1').feito, true)
  // começou depois do merge: não é a mesma tarefa
  const nova = await lerLigacoes([{ ...tarefas[1], inicio: Date.now() + 3600_000 }], proj, { git: gitL })
  assert.equal(de(nova.porPasta, 'calculadora-10-1').feito, false)
})

test('ligação: branch (pasta de trabalho) já na main some; recém-criada na main não', async () => {
  const { proj, run } = repo()
  mkdirSync(join(proj, '.trabalho'), { recursive: true })
  run(proj, 'worktree', 'add', '-q', '-b', 'feat/x', join(proj, '.trabalho', 'tarefa-x'), 'origin/main')   // recém-criada
  const nova = await lerLigacoes([{ pasta: 'tarefa-x', oque: 'fazendo', inicio: ontem }], proj, { git: gitL })
  assert.equal(de(nova.porPasta, 'tarefa-x').feito, false)   // commit mais antigo que o início
  assert.equal(de(nova.porPasta, 'tarefa-x').pastaExiste, true)
  const wt = join(proj, '.trabalho', 'tarefa-x')
  writeFileSync(join(wt, 'c.txt'), '3'); run(wt, 'add', '.'); run(wt, 'commit', '-q', '-m', 'trabalho')
  const comCommit = await lerLigacoes([{ pasta: 'tarefa-x', oque: 'fazendo', inicio: ontem }], proj, { git: gitL })
  assert.equal(de(comCommit.porPasta, 'tarefa-x').feito, false)   // commit ainda fora da main
  run(proj, 'merge', '-q', '--no-ff', 'feat/x', '-m', 'Merge pull request #5 de teste')
  run(proj, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  const juntada = await lerLigacoes([{ pasta: 'tarefa-x', oque: 'fazendo', inicio: ontem }], proj, { git: gitL })
  assert.equal(de(juntada.porPasta, 'tarefa-x').feito, true)
  assert.match(de(juntada.porPasta, 'tarefa-x').motivo, /main/)
})

test('estadoTarefas: pronto, parado? e linha sem ligação continua', () => {
  const agora = Date.now()
  const d = { controle: { trabalhando: [
    { pasta: 'a-b', oque: 'x', inicio: agora - 5 * 60000, hora: '00:00' },
    { pasta: 'c-d', oque: 'y', inicio: agora - 90 * 60000, hora: '00:00' },
    { pasta: 'e-f', oque: 'z', inicio: agora - 5 * 60000, hora: '00:00' }] },
  vivo: { sinais: [], progresso: new Map(), ligacoes: new Map([['a-b\u0000x', { feito: true, motivo: 'PR 77 já juntado', pastaExiste: false }]]) }, atividade: { ausente: true } }
  const r = estadoTarefas(d)
  assert.equal(r[0].pronto, true)
  assert.equal(r[1].paradoQ, true); assert.equal(r[1].parado, true); assert.equal(r[1].pronto, false)
  assert.deepEqual([r[2].pronto, r[2].parado], [false, false])
})

test('revisão: PR antigo com o mesmo número não tira a linha; duas linhas da mesma pasta não decidem uma pela outra', async () => {
  const { proj } = repo()
  const depois = Date.now() + 3600_000
  const r = await lerLigacoes([
    { pasta: 'calculadora-10-1', oque: 'corrigir o item #77 da lista', inicio: depois },
    { pasta: 'x-y', oque: 'PR 99 aberto', inicio: ontem },
    { pasta: 'x-y', oque: 'pronto no PR 77', inicio: ontem },
    { pasta: 'sem-hora', oque: 'PR 77' }], proj, { git: gitL })
  const todas = [...r.porPasta.values()].map((v) => v.feito)
  assert.deepEqual(todas, [false, false, true, false])
})
