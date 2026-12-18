import { test } from 'node:test'
import assert from 'node:assert/strict'
import { casoTrabalhando, casoResolvidos, casoGerente, casoPastas, casoFilaArquivos, casoTravadas, casoVersao, cartaoVigiaHtml } from './vigia.mjs'

test('1: trabalhando parado ou já na main', () => {
  const r = casoTrabalhando('proj', [{ pasta: 'a', pronto: true, motivoPronto: 'PR 3 já juntado' }, { pasta: 'b', paradoQ: true, ultimaAtiv: '10:00' }, { pasta: 'c' }])
  assert.deepEqual(r.map((x) => [x.tipo, x.seguro]), [['trabalhando-na-main', true], ['trabalhando-parado', false]])
})
test('2: pergunta/proposta já resolvida por PR juntado', () => {
  const entregas = [{ titulo: 'Atualizar plano marcando itens prontos do código', quando: 2000 }]
  const r = casoResolvidos('proj', [{ tipo: 'pergunta', texto: 'Posso atualizar o plano marcando itens prontos do código?' }, { tipo: 'proposta', texto: 'Trocar logotipo da Fulana' }], entregas, 1000)
  assert.equal(r.length, 1); assert.equal(r[0].seguro, true)
})
test('3: gerente parado ou com erro', () => {
  const seg = new Date(2026, 11, 14, 15, 0)
  assert.equal(casoGerente('proj', { quando: new Date(2026, 11, 14, 14, 30).toISOString(), ok: true }, seg).length, 0)
  assert.equal(casoGerente('proj', { quando: new Date(2026, 11, 14, 11, 0).toISOString(), ok: true }, seg)[0].tipo, 'gerente-parado')
  assert.equal(casoGerente('proj', { quando: seg.toISOString(), ok: true, ultimaFalha: { aviso: 'x' } }, seg)[0].tipo, 'gerente-erro')
  assert.equal(casoGerente('proj', null, new Date(2026, 11, 19, 15, 0)).length, 0) // sábado
})
test('4: pasta de trabalho já na main', () => {
  const r = casoPastas('proj', [{ nome: 'x', limpa: true, ancestral: true, naPonta: false }, { nome: 'y', limpa: false, ancestral: true, naPonta: false }, { nome: 'z', limpa: true, ancestral: true, naPonta: true }])
  assert.equal(r.length, 1); assert.match(r[0].texto, /\.trabalho\/x/); assert.equal(r[0].seguro, false)
})
test('5: tarefa pendente com arquivo inexistente no Escopo', () => {
  const t = [{ id: 'T1', status: ' ', projeto: 'proj', escopo: ['a/ok.mjs', 'a/falta.mjs'] }, { id: 'T2', status: 'x', escopo: ['a/falta.mjs'] }]
  const r = casoFilaArquivos('proj', t, (e) => e === 'a/ok.mjs')
  assert.equal(r.length, 1); assert.match(r[0].texto, /T1.*falta\.mjs/)
})
test('6: tarefa travada e recusada com motivo', () => {
  const t = [{ id: 'T9', status: '!', projeto: 'proj', anotacoes: [{ tipo: 'MOTIVO', texto: 'testes falharam' }] }]
  const r = casoTravadas('proj', t, [{ projeto: 'proj', decisao: 'não pôs (chat)', motivo: 'sem pasta livre', item: 'T10' }, { projeto: 'proj', decisao: 'pôs na fila', motivo: '', item: 'T11' }])
  assert.deepEqual(r.map((x) => x.tipo), ['tarefa-travada', 'tarefa-recusada'])
  assert.match(r[0].texto, /testes falharam/); assert.match(r[1].texto, /sem pasta livre/)
})
test('7: painel mais velho que a main', () => {
  assert.equal(casoVersao({ emUso: 'a', main: 'a' }).length, 0)
  assert.equal(casoVersao({ emUso: 'a', main: 'b', emUsoAncestralDaMain: true }).length, 1)
})
test('cartão: escapa HTML, filtra por projeto, sem innerHTML', () => {
  const res = { quando: new Date().toISOString(), alertas: [{ tipo: 't', projeto: 'proj', texto: '<script>x</script>', sugestao: 's' }, { tipo: 't', projeto: 'outro', texto: 'o', sugestao: 's' }], corrigidos: [] }
  const h = cartaoVigiaHtml(res, 'proj')
  assert.ok(!h.includes('<script>')); assert.ok(h.includes('&lt;script&gt;')); assert.ok(!h.includes('>o<'))
  assert.match(cartaoVigiaHtml(null), /ainda não rodou/)
})
