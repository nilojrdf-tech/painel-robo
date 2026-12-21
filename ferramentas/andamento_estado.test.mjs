/* Andamento: estados da fila, formatos válidos, pasta de dados e falha de leitura. Dados inventados, pasta temporária. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { lerFila, montarFonte, atualizarAndamento, pastaDadosFila } from './andamento_auto.mjs'
import { lerAndamento } from '../painel/andamento.mjs'

const temp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'andamento-estado-')))
const linha = (marca, resto) => `- [${marca}] T1 | ALTA | Area: a | Depende: nenhuma | Projeto: PainelRobô | Pasta: p1 | Escopo: src/ | MaxArquivos: 2 | Primeira tarefa${resto || ''}`

test('formatos válidos da fila: sem Projeto, sem MaxArquivos, campos em qualquer ordem, sem campo técnico no nome', () => {
  const f = lerFila([
    '- [ ] T2 | ALTA | Area: a | Depende: nenhuma | Pasta: p | Escopo: x | Sem projeto',
    '- [ ] T3 | MEDIA | Projeto: PainelRobô | Pasta: p | Area: a | Sem MaxArquivos',
    '- [ ] T4 | BAIXA | MaxArquivos: 3 | Projeto: PainelRobô | Pasta: p | Descrição no meio | Escopo: src/ | Permite: x.md | Merge: main | Entrega: direto | Issue: #12 | Nuvem: sim | Modelo: opus',
    '- [ ] T5 | ALTA | Projeto: Outro | Pasta: p | De outro projeto',
    '- [X] T6 | ALTA | Projeto: PainelRobô | Depende: T3, T4 | Feita com X maiúsculo',
  ].join('\n'))
  assert.deepEqual(f.map((t) => t.id), ['t2', 't3', 't4', 't6'])
  assert.equal(f[0].nome, 'T2: Sem projeto')
  assert.equal(f[1].nome, 'T3: Sem MaxArquivos')
  assert.equal(f[2].nome, 'T4: Descrição no meio')
  assert.equal(f[3].estado, 'x')
  assert.deepEqual(f[3].depende, ['t3', 't4'])
  for (const t of f) assert.doesNotMatch(t.nome, /(Pasta|Escopo|Projeto|MaxArquivos|Permite|Merge|Entrega|Issue|Nuvem|Modelo|Area|Depende):/)
  assert.deepEqual(lerFila('- [ ] T2 | ALTA | Pasta: p | Sem projeto', 'PainelRobô', { semProjeto: false }), [])
})

test('MOTIVO de tarefa de outro projeto não vai parar na tarefa anterior', () => {
  const f = lerFila(`${linha('!')}\n  - MOTIVO: o meu\n- [!] T9 | ALTA | Projeto: Outro | Pasta: p | Outra\n  - MOTIVO: o dele`)
  assert.equal(f.length, 1)
  assert.equal(f[0].motivo, 'o meu')
})

test('transição de estados: " " -> executando -> "~" -> "x" / "!"', () => {
  const vivo = { estado: 'rodando', pid: process.pid, tarefa: 'T1', inicioTarefa: Date.now() - 6 * 60000 }
  const sit = (marca, status, extra) => montarFonte({ manual: {}, fila: lerFila(linha(marca) + (extra || '')), status }).tarefas.find((t) => t.id === 't1')
  // na fila
  assert.equal(sit(' ', null).situacao, 'fila')
  // o robô vivo está nela
  const exec = sit(' ', vivo)
  assert.equal(exec.situacao, 'trabalhando')
  assert.match(exec.estado, /o robô está nela \(pasta p1\), há 6 min/)
  // terminou e espera revisão: vez do dono, NÃO "trabalhando" (nem se o status ainda citar a tarefa)
  for (const st of [null, vivo]) {
    const r = sit('~', st)
    assert.equal(r.situacao, 'dono')
    assert.match(r.estado, /aguardando revisão/)
  }
  // aprovada: sai da lista
  assert.equal(sit('x', null), undefined)
  // travou: vez do dono, com o motivo
  const tr = sit('!', null, '\n  - MOTIVO: bloqueada pelo Claude: falta a chave de teste')
  assert.equal(tr.situacao, 'dono')
  assert.match(tr.estado, /falta a chave de teste/)
})

function montarPasta() {
  const raiz = temp(), dados = path.join(raiz, 'dados-do-robo')
  fs.mkdirSync(path.join(raiz, 'local', 'progresso'), { recursive: true })
  fs.mkdirSync(path.join(dados, 'estado'), { recursive: true })
  return { raiz, dados, painel: path.join(raiz, 'local', 'progresso', 'painel.json'), limpar: () => fs.rmSync(raiz, { recursive: true, force: true }) }
}

test('usa a pasta de dados configurada (ROBO_DADOS / PAINEL_ROBO_DADOS), não um caminho fixo', () => {
  const c = montarPasta()
  const antes = { r: process.env.ROBO_DADOS, p: process.env.PAINEL_ROBO_DADOS }
  try {
    fs.writeFileSync(path.join(c.dados, 'FILA_ATUAL.md'), linha(' '))
    delete process.env.PAINEL_ROBO_DADOS
    process.env.ROBO_DADOS = c.dados
    assert.equal(pastaDadosFila(c.raiz), path.resolve(c.dados))
    const p = atualizarAndamento({ raiz: c.raiz, agora: new Date('2026-01-01T10:00:00Z') })
    assert.equal(p.desatualizado, undefined)
    assert.equal(p.tarefas.length, 1); assert.match(p.tarefas[0].nome, /T1: Primeira tarefa/)
    process.env.PAINEL_ROBO_DADOS = path.join(c.raiz, 'outra')
    assert.equal(pastaDadosFila(c.raiz), path.resolve(c.raiz, 'outra'))
    delete process.env.ROBO_DADOS; delete process.env.PAINEL_ROBO_DADOS
    assert.equal(pastaDadosFila(c.raiz), path.resolve(c.raiz, 'local', 'robo'))
  } finally {
    for (const [k, v] of [['ROBO_DADOS', antes.r], ['PAINEL_ROBO_DADOS', antes.p]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    c.limpar()
  }
})

test('sem pasta do robô: lista só com o que é à mão, sem erro', () => {
  const c = montarPasta()
  try {
    const p = atualizarAndamento({ raiz: c.raiz, dados: path.join(c.raiz, 'nao-existe') })
    assert.equal(p.desatualizado, undefined)
    assert.deepEqual(p.tarefas, [])
  } finally { c.limpar() }
})

test('falha de leitura não mostra dados velhos como novos: mantém o último, marcado "dados desatualizados"', () => {
  const c = montarPasta()
  try {
    const arqFila = path.join(c.dados, 'FILA_ATUAL.md')
    fs.writeFileSync(arqFila, linha(' '))
    const bom = atualizarAndamento({ raiz: c.raiz, dados: c.dados })
    assert.equal(bom.tarefas.length, 1)
    const velho = new Date(Date.now() - 2 * 3600_000)
    fs.utimesSync(c.painel, velho, velho)

    // 1) fila sumiu (a pasta do robô existe): não apaga as tarefas, marca desatualizado e não "rejuvenesce" o arquivo
    fs.rmSync(arqFila)
    const p1 = atualizarAndamento({ raiz: c.raiz, dados: c.dados })
    assert.equal(p1.desatualizado, true)
    assert.match(p1.erro, /^dados desatualizados: fila do robô não encontrada/)
    assert.equal(p1.tarefas.length, 1)
    assert.ok(Math.abs(fs.statSync(c.painel).mtimeMs - velho.getTime()) < 2000)
    const lido = lerAndamento({ arquivo: c.painel })
    assert.equal(lido.desatualizado, true)
    assert.match(lido.erro, /^dados desatualizados:/)
    assert.equal(lido.tarefas.length, 1)

    // 2) fila ilegível (é uma pasta)
    fs.mkdirSync(arqFila)
    assert.match(atualizarAndamento({ raiz: c.raiz, dados: c.dados }).erro, /^dados desatualizados: não consegui ler a fila/)
    fs.rmSync(arqFila, { recursive: true })

    // 3) status do robô quebrado
    fs.writeFileSync(arqFila, linha(' '))
    fs.writeFileSync(path.join(c.dados, 'estado', 'robo_status.json'), '{ meio escrito')
    assert.match(atualizarAndamento({ raiz: c.raiz, dados: c.dados }).erro, /robo_status\.json quebrado/)

    // 4) tudo volta: o aviso some
    fs.rmSync(path.join(c.dados, 'estado', 'robo_status.json'))
    const ok = atualizarAndamento({ raiz: c.raiz, dados: c.dados })
    assert.equal(ok.desatualizado, undefined)
    assert.equal(lerAndamento({ arquivo: c.painel }).desatualizado, undefined)
  } finally { c.limpar() }
})

test('falha sem painel.json anterior: lista vazia COM o aviso (nunca vazia "atualizada")', () => {
  const c = montarPasta()
  try {
    fs.writeFileSync(path.join(c.raiz, 'local', 'progresso', 'andamento-fonte.json'), '{ quebrado')
    const p = atualizarAndamento({ raiz: c.raiz, dados: path.join(c.raiz, 'sem-robo') })
    assert.equal(p.desatualizado, true)
    assert.match(p.erro, /andamento-fonte\.json quebrado/)
    assert.deepEqual(p.tarefas, [])
  } finally { c.limpar() }
})

test('painel: painel.json quebrado ou ilegível depois de uma leitura boa = última boa marcada desatualizada', () => {
  const c = montarPasta()
  try {
    fs.writeFileSync(c.painel, JSON.stringify({ tarefas: [{ id: 'a', nome: 'A', situacao: 'fila', percentual: 0 }] }))
    assert.equal(lerAndamento({ arquivo: c.painel }).desatualizado, undefined)
    fs.writeFileSync(c.painel, '{ meio')
    const q = lerAndamento({ arquivo: c.painel })
    assert.equal(q.desatualizado, true); assert.match(q.erro, /^dados desatualizados:/); assert.equal(q.tarefas.length, 1)
    fs.rmSync(c.painel)
    const s = lerAndamento({ arquivo: c.painel })
    assert.equal(s.desatualizado, true); assert.match(s.erro, /^dados desatualizados: não consegui ler/)
  } finally { c.limpar() }
})
