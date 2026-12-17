/* Testes do modo simples (node --test). Dados inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { semPrefixo, ehAtualizacaoAutomatica, simplificar, frasePronto, juntarDecisoes, mesmaDecisao, tarefaParada, situacaoSimples, fraseAcao } from './simples.mjs'

test('semPrefixo: tira wip(...), fix(...), feat(...), chore(deps) e deixa a frase', () => {
  assert.equal(semPrefixo('wip(tv): contagem nova'), 'Contagem nova')
  assert.equal(semPrefixo('fix(importacao): teto vale para o lote'), 'Teto vale para o lote')
  assert.equal(semPrefixo('feat!: tela nova'), 'Tela nova')
  assert.equal(semPrefixo('chore(deps): Bump x from 1 to 2'), 'Bump x from 1 to 2')
  assert.equal(semPrefixo('Frase sem prefixo'), 'Frase sem prefixo')
})

test('atualizações automáticas de biblioteca são reconhecidas', () => {
  assert.ok(ehAtualizacaoAutomatica('chore(deps): Bump pydantic from 2.14.3 to 2.14.4 in /backend'))
  assert.ok(ehAtualizacaoAutomatica('chore(deps-dev): Bump autoprefixer'))
  assert.ok(ehAtualizacaoAutomatica('Bump lodash from 4 to 5'))
  assert.ok(!ehAtualizacaoAutomatica('ci(dependabot): agrupa as pequenas'))
  assert.ok(!ehAtualizacaoAutomatica('feat(tv): tela nova'))
})

test('simplificar: termos técnicos viram português comum', () => {
  assert.equal(simplificar('3 commit(s) não enviados'), 'trabalho salvo só neste computador')
  assert.equal(simplificar('item 2; commit local fb7e7bb'), 'item 2; salvo só neste computador')
  assert.equal(simplificar('entrou na origin/main'), 'entrou na versão oficial (no GitHub)')
  assert.equal(simplificar('nenhum pytest rodando'), 'nenhum testes automáticos rodando')
  assert.equal(simplificar('contagem sem empresa, migration 0016 (item 8)'), 'contagem sem empresa (item 8)')
  assert.equal(simplificar('teto vale para o lote (MÉDIA-2)'), 'teto vale para o lote')
  assert.equal(simplificar('política da RLS'), 'política da separação entre empresas')
  assert.equal(simplificar('subagentes e ganchos'), 'ajudantes do Claude e sessões do Claude')
  assert.equal(simplificar('agrupa num PR e abre o PR 12'), 'agrupa numa entrega e abre a entrega 12')
  assert.equal(simplificar('pasta .trabalho\\ do projeto'), 'pasta .trabalho\\ do projeto')
  assert.equal(frasePronto('fix(banco): migrations gravam de fato (#17)'), 'Mudança no banco gravam de fato')
})

test('juntarDecisoes: a mesma decisão nas duas fontes aparece uma vez, com o texto mais completo', () => {
  const controle = [
    { titulo: 'Empresas do piloto (3 a 5) — trava a Fase 5', texto: '', resposta: 'sua decisão' },
    { titulo: 'Hospedagem do banco (servidor atual ou outro)', texto: '' },
    { titulo: 'Leitor de notas: a chave baixa XML? custo e franquia', texto: '' },
    { titulo: 'TV: tempo de cada tela — trava TV1 e TV2', texto: '' },
  ]
  const pagina = [
    { titulo: 'Empresas do piloto', texto: 'De 3 a 5 empresas de confiança para entrar primeiro.', parada: 2, trava: ['Fase 7'] },
    { titulo: 'Hospedagem do banco', texto: 'Manter no servidor atual (plano de hoje) ou trocar por outro serviço.', parada: 2, trava: [] },
    { titulo: 'Captura de notas pelo leitor', texto: 'A chave atual baixa XML? Quanto custa e qual a franquia de consultas?', parada: 1, trava: ['Fase 9'] },
    { titulo: 'Foto da equipe', texto: 'Imagem para a tela de login.', parada: 2, trava: [] },
  ]
  const r = juntarDecisoes(controle, pagina)
  assert.equal(r.length, 5)   // 4 + 4 com 3 iguais
  const piloto = r.find((x) => /piloto/.test(x.titulo))
  assert.equal(piloto.texto, 'De 3 a 5 empresas de confiança para entrar primeiro.')
  assert.equal(piloto.parada, 2)
  assert.deepEqual(piloto.trava, ['Fase 7'])
  assert.equal(piloto.resposta, 'sua decisão')
  assert.ok(r.some((x) => x.titulo === 'Captura de notas pelo leitor' && x.parada === 1))
  assert.ok(r.some((x) => /^TV: tempo/.test(x.titulo) && x.parada == null))
  assert.ok(r.some((x) => x.titulo === 'Foto da equipe'))
  // Decisões diferentes que só dividem uma palavra não se juntam.
  assert.ok(mesmaDecisao({ titulo: 'TV: tempo de cada tela' }, { titulo: 'Foto da equipe', texto: 'Imagem para a tela de login.' }) < 0.75)
})

test('tarefaParada: texto "parado" ou progresso sem novidade', () => {
  const agora = Date.now()
  assert.equal(tarefaParada({ oque: 'PARADO (fim do dia) — item 2', agora }), true)
  assert.equal(tarefaParada({ progressoTexto: 'parado no fim do dia', agora }), true)
  assert.equal(tarefaParada({ oque: 'item 2', progressoQuando: agora - 60 * 60_000, minSemNovidade: 15, agora }), true)
  assert.equal(tarefaParada({ oque: 'item 2', progressoQuando: agora - 60_000, minSemNovidade: 15, agora }), false)
  assert.equal(tarefaParada({ oque: 'item 2', agora }), false)
})

test('situação da pasta e frase de ação em português comum', () => {
  assert.equal(situacaoSimples('2 commit(s) não enviados'), 'trabalho salvo só neste computador')
  assert.equal(situacaoSimples('limpa, nada pendente'), 'tudo em dia')
  assert.equal(situacaoSimples('PR 41: CI verde'), 'entrega 41: testes aprovados')
  assert.equal(fraseAcao(0), 'Nada para você fazer aqui.')
  assert.equal(fraseAcao(1), 'Precisa de você: 1 coisa.')
  assert.equal(fraseAcao(3), 'Precisa de você: 3 coisas.')
})
