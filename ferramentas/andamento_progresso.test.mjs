import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, utimesSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lerAutomaticas, calcularPert, montarPainel, gerarPainel, gravarAtomico } from './andamento_progresso.mjs'

const AGORA = new Date('2026-12-19T10:00:00-03:00')
function pasta(arquivos) {
  const d = mkdtempSync(join(tmpdir(), 'andamento-'))
  for (const [nome, { texto, minAtras = 1 }] of Object.entries(arquivos)) {
    const f = join(d, nome); writeFileSync(f, texto)
    const t = new Date(AGORA.getTime() - minAtras * 60000); utimesSync(f, t, t)
  }
  return d
}
const ler = (d, config = {}) => lerAutomaticas({ dirProgresso: d, config, agora: AGORA.getTime() })

test('lê "etapa N de M" e calcula o percentual honesto', () => {
  const d = pasta({ 'a.txt': { texto: 'etapa 1 de 4 | começo\netapa 3 de 4 | quase lá\n' } })
  const [t] = ler(d)
  assert.equal(t.situacao, 'trabalhando'); assert.equal(t.percentual, 75); assert.equal(t.estado, 'quase lá')
})
test('etapa M de M sem "pronto" fica em 90 no máximo', () => {
  const [t] = ler(pasta({ 'a.txt': { texto: 'etapa 4 de 4 | fechando' } }))
  assert.equal(t.percentual, 90)
})
test('"pronto" sai da lista', () => {
  assert.equal(ler(pasta({ 'a.txt': { texto: 'etapa 4 de 4 | pronto: tudo certo' } })).length, 0)
})
test('"travou" vira dono com o motivo', () => {
  const [t] = ler(pasta({ 'a.txt': { texto: 'etapa 2 de 5 | travou: falta a senha' } }))
  assert.equal(t.situacao, 'dono'); assert.equal(t.percentual, 0); assert.match(t.estado, /falta a senha/)
})
test('arquivo parado há mais de 45 min vira dono', () => {
  const [t] = ler(pasta({ 'a.txt': { texto: 'etapa 2 de 5 | indo', minAtras: 60 } }))
  assert.equal(t.situacao, 'dono'); assert.match(t.estado, /sem novidade há 60 min: ajudante pode ter travado/)
})
test('arquivo com 44 min ainda trabalha', () => {
  assert.equal(ler(pasta({ 'a.txt': { texto: 'etapa 2 de 5 | indo', minAtras: 44 } }))[0].situacao, 'trabalhando')
})
test('linhas que não são "etapa N de M" são ignoradas', () => {
  assert.equal(ler(pasta({ 'x.txt': { texto: '353 passed' } })).length, 0)
})

const T = (id, duracao, dep = [], extra = {}) => ({ id, nome: id, situacao: 'fila', duracao, depende_de: dep, ...extra })
test('PERT com 4 tarefas: folga e hora final', () => {
  const { tarefas, T: total } = calcularPert([T('a', 10), T('b', 30, ['a']), T('c', 5, ['a']), T('d', 10, ['b', 'c'])])
  const x = Object.fromEntries(tarefas.map((t) => [t.id, t]))
  assert.equal(total, 50)
  assert.equal(x.c.folga, 25); assert.equal(x.b.folga, 0); assert.equal(x.a.critica, true); assert.equal(x.c.critica, false)
  assert.equal(x.d.ES, 40); assert.equal(x.d.EF, 50)
})
test('painel: ⚡, numeração, marcos e aviso de decisão na cadeia crítica', () => {
  const p = montarPainel([T('a', 10, [], { situacao: 'dono' }), T('b', 30, ['a']), T('c', 5, ['a']), T('final', 10, ['b', 'c'])], { agora: AGORA })
  assert.match(p.referencia, /^2026-12-19T\d\d:00:00[+-]\d\d:\d\d$/)
  assert.equal(p.marcos.length, 1); assert.equal(p.marcos[0].minutos, 50)
  assert.match(p.aviso, /Assume que você responde logo: a/)
  assert.match(p.tarefas[0].nome, /^1\. ⚡ /)
  const c = p.tarefas.find((t) => t.nome.endsWith(' c')); assert.ok(!c.critica); assert.match(c.estado, /folga de 25 min/)
  assert.equal(p.tarefas[0].percentual, 0)
})
test('ciclo e id inexistente não derrubam: viram aviso', () => {
  const p = montarPainel([T('a', 10, ['b']), T('b', 10, ['a']), T('c', 5, ['fantasma'])], { agora: AGORA })
  assert.equal(p.tarefas.length, 3); assert.match(p.aviso, /círculo/); assert.match(p.aviso, /fantasma/)
})
test('gerarPainel junta fonte à mão e automática; pronto some; dependência de pasta pronta é ignorada', () => {
  const d = pasta({ 'inst.txt': { texto: 'etapa 1 de 2 | indo' }, 'feito.txt': { texto: 'etapa 2 de 2 | pronto' } })
  const fonte = join(d, 'andamento-fonte.json')
  writeFileSync(fonte, JSON.stringify({ automaticas: { inst: { nome: 'Instalador', duracao_total: 100 }, feito: { nome: 'Feito' } },
    tarefas: [T('srv', 60, ['inst', 'feito']), T('velha', 5, [], { situacao: 'pronto' })] }))
  const p = gerarPainel({ dirProgresso: d, fonteArq: fonte, agora: AGORA })
  assert.equal(p.tarefas.length, 2); assert.equal(p.aviso, '')
  assert.equal(p.tarefas[0].nome, '1. ⚡ Instalador'); assert.equal(p.tarefas[0].previsao, 'falta ~50 min')
  assert.equal(p.marcos[0].minutos, 110)
})
test('escrita atômica: arquivo final válido e nenhum .tmp sobrando', () => {
  const d = pasta({}); const saida = join(d, 'painel.json')
  gravarAtomico(saida, { a: 1 }); gravarAtomico(saida, { a: 2 })
  assert.deepEqual(JSON.parse(readFileSync(saida, 'utf8')), { a: 2 })
  assert.deepEqual(readdirSync(d).filter((f) => f.endsWith('.tmp')), [])
})

test('Geral conta as concluídas e não despenca quando a lista esvazia', () => {
  const p = montarPainel([T('a', 10, [], { situacao: 'trabalhando', percentual: 50 }), T('b', 10)], { agora: AGORA, concluidas: 8 })
  assert.equal(p.concluidas, 8)
  assert.equal(p.geral, Math.round((8 * 100 + 50 + 0) / 10))
  assert.equal(montarPainel([], { agora: AGORA, concluidas: 3 }).geral, 100)
})
