/* Testes do bloco "Andamento" (barras vivas). Arquivos temporários; dados inventados. */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, utimesSync, mkdirSync } from 'node:fs'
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
})

test('layout: hora final em negrito no topo, outros marcos menores, 4 blocos, nomes curtos e contador do bloco "Esperando por você"', () => {
  mkdirSync(pasta, { recursive: true })
  const ref = new Date(Date.now() - 10 * 60000).toISOString()
  const longo = 'T9: ' + 'tarefa com um nome muito comprido '.repeat(5)
  grava({ referencia: ref, marcos: [{ nome: 'Fim', minutos: 200, aviso: 'supõe que você responde o item 1 agora' }, { nome: 'Meio', minutos: 60 }],
    tarefas: [...tarefas, { nome: longo, percentual: 0, situacao: 'fila' }, { nome: '6. Conferir A', percentual: 0, situacao: 'dono' }, { nome: '7. Conferir B', percentual: 0, situacao: 'dono' }] })
  const h = andamentoHtml(lerAndamento({ arquivo: arq }), { esperando: 7 })
  assert.match(h, /<p class="anx-final"><b>⏱ TERMINA POR VOLTA DE \d\d:\d\d \(\d\d\/\d\d\) — faltam/)
  assert.ok(h.indexOf('anx-final') < h.indexOf('anx-marco') && h.indexOf('anx-marco') < h.indexOf('PRECISO DE VOCÊ'))
  assert.match(h, /Meio/); assert.match(h, /supõe que você responde o item 1 agora/)
  assert.match(h, /7 esperando você/)                       // o número vem do bloco "Esperando por você"
  assert.match(h, /2 conferências prontas/)                  // conferências viram uma linha só
  assert.ok(h.indexOf('PRECISO DE VOCÊ') < h.indexOf('TRABALHANDO AGORA') && h.indexOf('TRABALHANDO AGORA') < h.indexOf('PRÓXIMAS'))
  for (const m of h.matchAll(/class="anx-um"[^>]*>([^<]*)</g)) assert.ok(m[1].length <= 60, 'nome curto: ' + m[1])
  assert.ok(h.includes('class="anx-det"'))                  // o texto longo só ao clicar
})

test('dois grupos: cada projeto com a própria hora final e o próprio contador (só leitura)', () => {
  mkdirSync(pasta, { recursive: true })
  grava({ referencia: new Date().toISOString(), marcos: [{ nome: 'A', minutos: 30 }], tarefas })
  const d1 = lerAndamento({ arquivo: arq })
  const h = andamentoHtml(d1, { esperando: 1, grupos: [{ nome: 'Outro projeto', dados: d1 }] })
  assert.equal((h.match(/TERMINA POR VOLTA DE/g) || []).length, 2)
  assert.match(h, /anx-grupo-t">Outro projeto/); assert.match(h, /anx-grupo-t">PainelRobô/)
  assert.match(h, /Andamento · 6 tarefas/)
})
test('o contador do bloco "Esperando por você" aparece inteiro: o que não está no arquivo vira uma linha "+ N no bloco"', () => {
  mkdirSync(pasta, { recursive: true })
  grava({ tarefas: [{ nome: '1. Decidir', percentual: 0, situacao: 'dono' }, { nome: '2. Fila', percentual: 0, situacao: 'fila' }] })
  const h = andamentoHtml(lerAndamento({ arquivo: arq }), { esperando: 3 })
  assert.match(h, /PRECISO DE VOCÊ \(3\)/); assert.match(h, /\+ 2 no bloco/)
})
after(() => rmSync(pasta, { recursive: true, force: true }))

/* ---------- Geral: concluídas contam ---------- */
import { calcularGeral } from './andamento.mjs'
test('calcularGeral: com concluidas, sem concluidas, lista vazia, tudo concluído', () => {
  assert.equal(calcularGeral(24, [0, 0, 0, 0, 10, 0, 0]), 78)      // (2400+10)/31
  assert.equal(calcularGeral(undefined, [50, 0]), 25)               // sem concluidas vale 0
  assert.equal(calcularGeral(0, []), 0)                              // nada concluído e nada visível
  assert.equal(calcularGeral(5, []), 100)                            // tudo concluído
  assert.equal(calcularGeral(3, [100]), 100)
})
test('lerAndamento: usa concluidas do arquivo e a palavra do dono do projeto', () => {
  grava({ concluidas: 9, tarefas: [{ nome: 'a', situacao: 'fila', percentual: 0 }, { nome: 'b', situacao: 'segura', percentual: 0 }] })
  const a = lerAndamento({ arquivo: arq, palavraDono: 'segura' })
  assert.equal(a.concluidas, 9); assert.equal(a.geral, 82)           // 900/11
  assert.equal(a.tarefas.find((t) => t.nome === 'b').situacao, 'dono')
  assert.equal(lerAndamento({ arquivo: arq }).tarefas.find((t) => t.nome === 'b').situacao, 'fila')
  grava({ tarefas: [{ nome: 'a', situacao: 'fila', percentual: 40 }] })
  assert.equal(lerAndamento({ arquivo: arq }).geral, 40)             // sem o campo concluidas: média das visíveis
})
test('barra: o "geral" da tela usa as concluídas e o texto conta as tarefas do dono', () => {
  grava({ concluidas: 24, tarefas: [{ nome: 'a', situacao: 'fila', percentual: 0 }, { nome: 'b', situacao: 'voce', percentual: 0 }], referencia: new Date().toISOString(), marcos: [{ nome: 'fim', minutos: 90 }] })
  const h = andamentoHtml(lerAndamento({ arquivo: arq }))
  assert.match(h, /geral 92%/); assert.match(h, /1 esperando você/); assert.match(h, /TERMINA POR VOLTA DE/)
})
test('sem tarefas pendentes mas com concluídas: o bloco aparece como "tudo pronto"', () => {
  grava({ concluidas: 26, tarefas: [] })
  const h = andamentoHtml(lerAndamento({ arquivo: arq }))
  assert.match(h, /Andamento · tudo pronto/); assert.match(h, /geral 100%/); assert.match(h, /26 tarefas concluídas/)
  grava({ tarefas: [] })
  assert.equal(andamentoHtml(lerAndamento({ arquivo: arq })), '')
})
test('projeto sem andamento informado: o bloco aparece mesmo assim, avisando que não há lista', () => {
  assert.match(andamentoHtml({ existe: false, tarefas: [] }, { chave: 'sge' }), /Andamento · nada informado/)
  assert.equal(andamentoHtml({ existe: false, tarefas: [] }), '')   // sem dono do bloco (tela antiga de outro uso): continua vazio
})

/* ---------- andamento lido do git ---------- */
import { tarefasDoGit } from './andamento_git.mjs'
import { execFileSync } from 'node:child_process'
test('git: branch com commit novo e recente vira tarefa; branch já juntada e pasta sem git não', () => {
  const repo = mkdtempSync(join(tmpdir(), 'and-git-'))
  const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@exemplo.com', ...a], { cwd: repo, stdio: 'ignore' })
  g('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), '1'); g('add', '.'); g('commit', '-qm', 'início')
  g('checkout', '-q', '-b', 'feita'); g('checkout', '-q', 'main')                     // sem commits novos: já "juntada"
  g('checkout', '-q', '-b', 'em-obra'); writeFileSync(join(repo, 'b.txt'), '2'); g('add', '.'); g('commit', '-qm', 'Trabalho em obra')
  const l = tarefasDoGit(repo, { agora: Date.now(), ttlMs: 0 })
  assert.equal(l.length, 1); assert.equal(l[0].nome, 'Trabalho em obra'); assert.equal(l[0].situacao, 'trabalhando')
  assert.deepEqual(tarefasDoGit(mkdtempSync(join(tmpdir(), 'sem-git-')), { ttlMs: 0 }), [])
  assert.deepEqual(tarefasDoGit(repo, { agora: Date.now() + 7 * 3600 * 1000, ttlMs: 0 }), [])   // commit com mais de 6 h não conta
})
