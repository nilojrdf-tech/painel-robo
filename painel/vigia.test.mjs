import { test } from 'node:test'
import assert from 'node:assert/strict'
import { casoTrabalhando, casoResolvidos, casoGerente, casoPastas, casoFilaArquivos, casoTravadas, casoVersao, cartaoVigiaHtml, casoCI, casoAtivoSemLinha, casoResolvidosSeguro, entregasDoPlano, notaCorrecao, soNovos, pastaVigia } from './vigia.mjs'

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

test('pastaVigia fica dentro do repositório e sem %', () => {
  const antes = process.env.PAINEL_VIGIA; delete process.env.PAINEL_VIGIA
  try {
    const p = pastaVigia().replace(/\\/g, '/')
    const raiz = new URL('..', import.meta.url).pathname
    assert.ok(!p.includes('%')); assert.ok(p.toLowerCase().includes('/local/painel')); assert.ok(p.length > 10 && !raiz.includes('\0'))
    assert.ok(p.startsWith(process.cwd().replace(/\\/g, '/').slice(0, 3)))
  } finally { if (antes !== undefined) process.env.PAINEL_VIGIA = antes }
})
test('8: CI da main com erro ou vermelho', () => {
  assert.equal(casoCI('proj', { estado: 'verde' }).length, 0)
  assert.equal(casoCI('proj', { estado: 'sem', semGithub: true }).length, 0)
  assert.equal(casoCI('proj', { estado: 'sem', erro: 'gh falhou' })[0].tipo, 'ci-main-erro')
  const v = casoCI('proj', { estado: 'vermelho', url: 'https://github.com/x/y/actions/runs/1', falhou: ['testes'] })[0]
  assert.equal(v.tipo, 'ci-main-vermelho'); assert.match(v.texto, /https:\/\/github\.com/)
})
test('9: atividade recente com Trabalhando agora vazio', () => {
  const agora = 10_000_000, pastas = [{ nome: 'a', ativaEm: agora - 5 * 60_000 }, { nome: 'b', ativaEm: agora - 60 * 60_000 }]
  assert.equal(casoAtivoSemLinha('proj', pastas, 0, agora)[0].tipo, 'ativo-sem-linha')
  assert.equal(casoAtivoSemLinha('proj', pastas, 1, agora).length, 0)
  assert.equal(casoAtivoSemLinha('proj', [pastas[1]], 0, agora).length, 0)
})
test('2b: item "Feito." do plano cobre pergunta, nunca assunto sensível', () => {
  const plano = '1. Atualizar plano marcando itens prontos do código. **Feito.**\n2. Outra coisa pendente'
  const e = entregasDoPlano(plano); assert.equal(e.length, 1)
  assert.equal(casoResolvidosSeguro('proj', [{ tipo: 'pergunta', texto: 'Posso atualizar plano marcando itens prontos do código?' }], e).length, 1)
  assert.equal(casoResolvidosSeguro('proj', [{ tipo: 'pergunta', texto: 'Posso apagar a senha do banco de produção em produção agora?' }], [{ titulo: 'apagar a senha do banco de produção em produção agora' }]).length, 0)
})
test('correção sozinha só registra; registro só de novos', () => {
  assert.match(notaCorrecao({ tipo: 'gerente-parado' }), /agenda de 2 h/)
  assert.match(notaCorrecao({ tipo: 'pasta-na-main' }), /pastaJaNaMain/)
  assert.equal(notaCorrecao({ tipo: 'outro' }), null)
  const a = { tipo: 't', projeto: 'p', texto: 'x' }
  assert.equal(soNovos([a], { corrigidos: [a] }).length, 0); assert.equal(soNovos([a], null).length, 1)
})
test('cartão do projeto some sem alerta; visão geral mostra "Nenhum alerta"', () => {
  const res = { quando: new Date().toISOString(), alertas: [], corrigidos: [] }
  assert.equal(cartaoVigiaHtml(res, 'proj'), ''); assert.match(cartaoVigiaHtml(res), /Nenhum alerta/)
})
