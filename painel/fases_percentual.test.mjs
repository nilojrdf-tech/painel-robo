/* Testes da porcentagem das fases do plano (node --test). Dados inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { itemFeito, contarLista, lerEstadoFases, percentualFase, classePct, textoPct, detalhePct } from './fases_percentual.mjs'

test('marcas do plano: [x], Feito., Já feito, Feito em (com ou sem negrito) e item sem marca', () => {
  assert.ok(itemFeito('[x] cadastro'))
  assert.ok(itemFeito('[X] cadastro'))
  assert.ok(itemFeito('Telas: **Feito.**'))
  assert.ok(itemFeito('Telas: feito. com testes'))
  assert.ok(itemFeito('Já feito antes'))
  assert.ok(itemFeito('**Feito em** 12/12'))
  assert.ok(itemFeito('feito em PR 4'))
  assert.ok(!itemFeito('[ ] cadastro'))
  assert.ok(!itemFeito('Fazer o cadastro'))
  assert.ok(!itemFeito('Desfeito'))
  assert.ok(!itemFeito('Falta feito pelo cliente'))
})

test('leitor do estado: objetos, strings, aspas escapadas, colchetes e vírgulas dentro de string', () => {
  const t = `const F = [
 { n:"Fase 4", t:"Equipe", s:"and",
   feito:[{txt:"A, com vírgula",link:PR(2)},"B \\"aspas, e ] colchete\\"", 'C [x', {txt:"D",itens:[1,2,3]}],
   falta:["E","F"] },
 { n:"Fase 5", feito:[], falta:["G"] },
 { n:"Fase 6", t:"sem listas" },
 { n:'Fase 7', feito:["X",], falta:[] },
]`
  const m = lerEstadoFases(t)
  assert.deepEqual(m.get('Fase 4'), { feito: 4, falta: 2 })
  assert.deepEqual(m.get('Fase 5'), { feito: 0, falta: 1 })
  assert.equal(m.has('Fase 6'), false)
  assert.deepEqual(m.get('Fase 7'), { feito: 1, falta: 0 })
  assert.equal(contarLista('"a"', 0), null)
  assert.equal(contarLista(']', 0), 0)
  assert.equal(lerEstadoFases(null).size, 0)
})

const fase = (n, itens) => ({ n, itens })
const estado = lerEstadoFases('{ n:"Fase 2", feito:["a","b","c"], falta:["d","e"] } { n:"Fase 3", feito:[], falta:[] }')

test('prioridade: plano > estado > "—"', () => {
  const p = percentualFase(fase('Fase 2', ['[x] a', 'b', 'c', 'd']), estado)
  assert.deepEqual(p, { pct: 25, fonte: 'plano', feitos: 1, total: 4 })
  const e = percentualFase(fase('Fase 2', ['a', 'b']), estado)
  assert.deepEqual(e, { pct: 60, fonte: 'estado', feitos: 3, faltam: 2, total: 5 })
  assert.equal(percentualFase(fase('Fase 3', ['a']), estado).pct, null)   // total 0
  assert.equal(percentualFase(fase('Fase 9', []), estado).fonte, 'nenhuma')
  assert.equal(percentualFase(fase('Fase 9', []), undefined).pct, null)
})

test('cores: 100 verde, parcial âmbar, 0 e "—" cinza', () => {
  assert.equal(classePct(100), 'ok')
  assert.equal(classePct(1), 'and')
  assert.equal(classePct(99), 'and')
  assert.equal(classePct(0), 'pen')
  assert.equal(classePct(null), 'pen')
  assert.equal(textoPct(null), '—')
  assert.equal(textoPct(60), '60%')
  assert.match(detalhePct({ fonte: 'plano', feitos: 2, total: 4 }), /2 de 4 itens marcados/)
  assert.match(detalhePct({ fonte: 'estado', feitos: 5, faltam: 2 }, 'x.html'), /\(x\.html\): 5 feitos, 2 faltam/)
  assert.match(detalhePct({ fonte: 'nenhuma' }), /Sem como contar/)
})

test('página gerada: porcentagens, cores e detalhes com projeto temporário', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'fases-'))
  const pasta = join(raiz, 'proj'); mkdirSync(join(pasta, 'docs'), { recursive: true })
  for (const d of ['progresso', 'atividade', 'robo']) mkdirSync(join(raiz, d))
  writeFileSync(join(raiz, 'projetos.json'), JSON.stringify({ projetos: [] }))
  process.env.PAINEL_PROJETOS = join(raiz, 'projetos.json')
  process.env.PAINEL_ROBO_DADOS = join(raiz, 'robo')
  process.env.PAINEL_PROGRESSO = join(raiz, 'progresso')
  process.env.PAINEL_ATIVIDADE = join(raiz, 'atividade')
  writeFileSync(join(pasta, 'docs', 'plano.md'), [
    '### Fase 1 — Alicerce', '1. [x] um', '2. Feito. dois', '',
    '### Fase 2 — Telas', '1. tela a', '2. tela b', '3. Já feito tela c', '4. tela d', '',
    '### Fase 3 — Relatórios', '1. rel a', '',
    '### Fase 4 — Sem nada', '1. x', '',
  ].join('\n'))
  writeFileSync(join(pasta, 'docs', 'estado.html'), '<script>const F=[{ n:"Fase 3", feito:["a"], falta:["b","c","d"] }]</script>')
  const { gerarPainel } = await import('./gerar_painel.mjs')
  const proj = { nome: 'Teste', apelido: 'teste', pasta, plano: 'docs/plano.md', estado: 'docs/estado.html', buscarNovidades: false }
  const { html } = await gerarPainel(proj, { servidor: true, projetos: [proj] })
  const chip = (n) => new RegExp(`<b>Fase ${n}</b>[^]*?<span class="chip (\\w+)">([^<]+)</span>`).exec(html)
  assert.deepEqual(chip(1).slice(1), ['ok', '100%'])
  assert.deepEqual(chip(2).slice(1), ['and', '25%'])
  assert.deepEqual(chip(3).slice(1), ['and', '25%'])
  assert.deepEqual(chip(4).slice(1), ['pen', '—'])
  assert.match(html, /Contado pelo plano: 2 de 2 itens marcados/)
  assert.match(html, /Contado pelo arquivo de estado \(docs\/estado\.html\): 1 feitos, 3 faltam/)
  assert.match(html, /Sem como contar/)
  assert.match(html, /class="nota tec">Como a porcentagem é contada/)
})
