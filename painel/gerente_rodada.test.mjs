import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { conferirResposta, rodadaProjeto, lerTrabalhoDoDia, montarPedido } from './gerente_rodada.mjs'
import { resumoGerente } from './gerente.mjs'

const PLANO = `### Fase 1 — Login: em andamento\n- [ ] tela de login\n- [ ] [ALTA] recuperar senha por e-mail\n- [x] cadastro\n`
const CONTROLE = `## Trabalhando agora\n- Ajustar o rodapé | 10:00\n## Já decidido\n- Sem servidor novo.\n`

function projetoFalso() {
  const raiz = mkdtempSync(join(tmpdir(), 'gerente-'))
  writeFileSync(join(raiz, 'PLANO.md'), PLANO)
  writeFileSync(join(raiz, 'CONTROLE.md'), CONTROLE)
  mkdirSync(join(raiz, 'local'))
  mkdirSync(join(raiz, 'src')) // a rodada confere se o escopo existe na pasta do projeto
  writeFileSync(join(raiz, 'local', 'PERGUNTAS.md'), '## 1. Cor do botão\nSugestão: azul.\n')
  return { raiz, projeto: { nome: 'Teste', apelido: 'teste', pasta: raiz, plano: 'PLANO.md', controle: 'CONTROLE.md' } }
}

test('conferirResposta descarta o que foge das regras', () => {
  const resumo = resumoGerente({ plano: PLANO, controle: CONTROLE })
  const r = conferirResposta({
    tarefas: [
      { titulo: 'Fazer a tela de login', item: 'tela de login', fase: 1, prioridade: 'ALTA', escopo: ['src/login/'], porque: 'está no plano', mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
      { titulo: 'Inventada', item: 'algo que não existe', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
      { titulo: 'Escopo fora', item: 'recuperar senha por e-mail', escopo: ['../outro/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
      { titulo: 'Ajustar o rodapé', item: 'tela de login', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    ],
    respostas: [
      { pergunta: 'Cor do botão?', resposta: 'azul', simples: true },
      { pergunta: 'Trocar a senha do servidor?', resposta: 'sim', simples: true },
    ],
    perguntas: [{ texto: 'Qual o prazo?', mensagem: 'Oi, qual o prazo?' }],
    riscos: ['a', 'b', 'c', 'd'],
  }, resumo)
  assert.deepEqual(r.tarefas.map((t) => t.titulo), ['Fazer a tela de login'])
  assert.equal(r.descartes.length, 4)
  assert.deepEqual(r.respostas.map((x) => x.simples), [true, false])
  assert.equal(r.perguntas[0].mensagem, 'Oi, qual o prazo?')
  assert.equal(r.riscos.length, 3)
})

test('montarPedido leva o resumo e as perguntas, e diz que só propõe', () => {
  const { projeto } = projetoFalso()
  const p = montarPedido(projeto, resumoGerente({ plano: PLANO, controle: CONTROLE }), 'Cor do botão?')
  assert.match(p, /SÓ PROPÕE/)
  assert.match(p, /\[ALTA\] recuperar senha/)
  assert.match(p, /Cor do botão\?/)
  assert.doesNotMatch(p, /- \(Fase 1\) cadastro/)
})

test('rodadaProjeto grava o trabalho do dia com custo, e o painel lê', async () => {
  const { raiz, projeto } = projetoFalso()
  const pasta = join(raiz, 'saida')
  let pedido = ''
  const executar = async (p, cwd) => { pedido = p; assert.equal(cwd, raiz); return { ok: true, custoUSD: 0.42, tokens: 1234,
    texto: '```json\n{"tarefas":[{"titulo":"Tela de login","item":"tela de login","fase":1,"escopo":["src/"],"mudar":"criar a tela de login com e-mail e senha","teste":"npm test"}],"respostas":[],"perguntas":[],"riscos":[]}\n```' } }
  const r = await rodadaProjeto(projeto, { executar, pasta })
  assert.equal(r.ok, true)
  assert.equal(r.tarefas.length, 1)
  assert.equal(r.custoUSD, 0.42)
  assert.match(pedido, /Cor do botão/)
  const lido = lerTrabalhoDoDia('teste', { pasta })
  assert.equal(lido.tarefas[0].titulo, 'Tela de login')
  assert.equal(lido.modo, 'só propõe')
})

test('rodadaProjeto com resposta fora do formato não inventa nada', async () => {
  const { raiz, projeto } = projetoFalso()
  const pasta = join(raiz, 'saida')
  const r = await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: true, texto: 'não sei', custoUSD: 0.1 }) })
  assert.equal(r.ok, false)
  assert.match(r.aviso, /formato/)
  const r2 = await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: false, erro: 'caiu' }) })
  assert.match(r2.aviso, /falhou: caiu/)
})

test('projeto sem fases no plano não chama o Claude', async () => {
  const { raiz, projeto } = projetoFalso()
  writeFileSync(join(raiz, 'PLANO.md'), '# nada\n')
  let chamou = false
  const r = await rodadaProjeto(projeto, { pasta: join(raiz, 's'), executar: async () => { chamou = true; return { ok: true } } })
  assert.equal(chamou, false)
  assert.match(r.aviso, /plano sem fases/)
})

import { deveRodarAgora, historicoCusto, jaRodouAutomaticaHoje } from './gerente_rodada.mjs'

test('agenda: só em dia útil, a partir das 8h e até 4 horas depois, uma vez', () => {
  const d = (s) => new Date(s)
  assert.equal(deveRodarAgora(d('2026-12-18T08:00:00'), false, 8), true)   // sexta
  assert.equal(deveRodarAgora(d('2026-12-18T07:59:00'), false, 8), false)
  assert.equal(deveRodarAgora(d('2026-12-18T11:59:00'), false, 8), true)
  assert.equal(deveRodarAgora(d('2026-12-18T12:00:00'), false, 8), false)
  assert.equal(deveRodarAgora(d('2026-12-18T09:00:00'), true, 8), false)   // já rodou
  assert.equal(deveRodarAgora(d('2026-12-19T09:00:00'), false, 8), false)  // sábado
  assert.equal(deveRodarAgora(d('2026-12-20T09:00:00'), false, 8), false)  // domingo
})

test('custo do dia soma as rodadas e o histórico mostra cada dia', async () => {
  const { raiz, projeto } = projetoFalso()
  const pasta = join(raiz, 'saida')
  const ok = (c) => async () => ({ ok: true, custoUSD: c, texto: '{"tarefas":[],"respostas":[],"perguntas":[],"riscos":[]}' })
  await rodadaProjeto(projeto, { pasta, executar: ok(0.3), agora: new Date('2026-12-17T08:00:00') })
  await rodadaProjeto(projeto, { pasta, executar: ok(0.25), agora: new Date('2026-12-18T08:00:00'), origem: 'automatica' })
  const r = await rodadaProjeto(projeto, { pasta, executar: ok(0.5), agora: new Date('2026-12-18T10:00:00') })
  assert.equal(r.custoDiaUSD, 0.75)
  assert.equal(r.rodadas, 2)
  assert.equal(jaRodouAutomaticaHoje('teste', { pasta, agora: new Date('2026-12-18T11:00:00') }), true)
  assert.equal(jaRodouAutomaticaHoje('teste', { pasta, agora: new Date('2026-12-17T11:00:00') }), false)
  assert.deepEqual(historicoCusto('teste', { pasta }), [{ dia: '2026-12-18', custoUSD: 0.75, rodadas: 2 }, { dia: '2026-12-17', custoUSD: 0.3, rodadas: 1 }])
})

import { marcarProposta, descricaoParaFila } from './gerente_rodada.mjs'

test('marcarProposta: na fila ou agora não, uma vez só', async () => {
  const { raiz, projeto } = projetoFalso()
  const pasta = join(raiz, 'saida')
  await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: true, texto: '{"tarefas":[{"titulo":"A | B","item":"tela de login","escopo":["src/"],"mudar":"criar a tela de login com e-mail e senha","teste":"npm test"},{"titulo":"C","item":"tela de login","escopo":["src/"],"mudar":"criar a tela de login com e-mail e senha","teste":"npm test"}]}' }) })
  marcarProposta('teste', 0, 'na fila', { filaId: 'T9' }, { pasta })
  marcarProposta('teste', 1, 'agora não', {}, { pasta })
  const r = lerTrabalhoDoDia('teste', { pasta })
  assert.deepEqual(r.tarefas.map((t) => [t.estado, t.filaId]), [['na fila', 'T9'], ['agora não', undefined]])
  assert.throws(() => marcarProposta('teste', 0, 'agora não', {}, { pasta }), /já está/)
  assert.throws(() => marcarProposta('teste', 5, 'na fila', {}, { pasta }), /não encontrada/)
  assert.throws(() => marcarProposta('teste', 1, 'apagar', {}, { pasta }), /estado inválido/)
  assert.doesNotMatch(descricaoParaFila(r.tarefas[0]), /\|/)
})

// ---- Rodada das 8h: horário certo, lê plano e controle, cada tarefa com motivo tirado do plano ----

import { lerFontes, HORA_GERENTE } from './gerente_rodada.mjs'

test('agenda: semana inteira às 8h, só seg a sex', () => {
  // 14/12/2026 é segunda; 20/12/2026 é domingo.
  const esperado = { 14: true, 15: true, 16: true, 17: true, 18: true, 19: false, 20: false }
  for (const [dia, sim] of Object.entries(esperado)) {
    assert.equal(deveRodarAgora(new Date(`2026-12-${dia}T08:00:00`), false, 8), sim, `dia ${dia}`)
  }
})

test('agenda: hora padrão é 8 e a janela segue a hora combinada', () => {
  if (!process.env.GERENTE_HORA) assert.equal(HORA_GERENTE, 8)
  const d = (h) => new Date(`2026-12-16T${h}:00`)   // quarta
  assert.equal(deveRodarAgora(d('08:59'), false, 9), false)
  assert.equal(deveRodarAgora(d('09:00'), false, 9), true)
  assert.equal(deveRodarAgora(d('12:59'), false, 9), true)
  assert.equal(deveRodarAgora(d('13:00'), false, 9), false)
  assert.equal(deveRodarAgora(d('00:30'), false, 8), false)
  assert.equal(deveRodarAgora(d('23:30'), false, 8), false)
})

test('pedido leva o que está no plano e no controle (pendentes, decidido, trabalhando agora)', () => {
  const { projeto } = projetoFalso()
  const fontes = lerFontes(projeto)
  assert.match(fontes.plano, /tela de login/)
  assert.match(fontes.controle, /Ajustar o rodapé/)
  const p = montarPedido(projeto, resumoGerente({ plano: fontes.plano, controle: fontes.controle }), fontes.perguntas)
  assert.match(p, /- \(Fase 1\) tela de login/)
  assert.match(p, /Sem servidor novo/)
  assert.match(p, /Ajustar o rodapé/)
  assert.match(p, /só proponha tarefas que citem um destes/)
})

test('nenhuma tarefa sem motivo tirado do plano', () => {
  const resumo = resumoGerente({ plano: PLANO, controle: CONTROLE })
  const r = conferirResposta({ tarefas: [
    { titulo: 'Sem item', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    { titulo: 'Item vazio', item: '   ', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    { titulo: 'Pedaço curto', item: 'login', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    { titulo: 'Uma letra', item: 'e', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    { titulo: 'Item já feito', item: 'cadastro', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    { titulo: 'Item inteiro', item: 'tela de login', fase: 7, escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    { titulo: 'Trecho longo', item: 'recuperar senha por e-mail', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    { titulo: 'Com etiqueta', item: '**[ALTA] recuperar senha por e-mail**', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
  ] }, resumo)
  assert.deepEqual(r.tarefas.map((t) => t.titulo), ['Item inteiro', 'Trecho longo', 'Com etiqueta'])
  assert.equal(r.descartes.filter((x) => /não cita um item do plano/.test(x)).length, 5)
  assert.ok(r.tarefas.every((t) => t.item.trim()))
  assert.equal(r.tarefas[0].fase, 1)   // a fase vem do plano, não do que o Claude disse
})

test('rodada grava cada tarefa com o motivo do plano, e a fila recebe esse motivo', async () => {
  const { raiz, projeto } = projetoFalso()
  const pasta = join(raiz, 'saida')
  const texto = JSON.stringify({ tarefas: [
    { titulo: 'Recuperar senha', item: 'recuperar senha por e-mail', escopo: ['src/'], porque: 'pedido antigo', mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
    { titulo: 'Inventada', item: 'tela de pagamento', escopo: ['src/'], mudar: 'trocar o texto do botão na tela', teste: 'npm test' },
  ] })
  const r = await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: true, texto }), agora: new Date('2026-12-18T08:00:00'), origem: 'automatica' })
  assert.equal(r.ok, true)
  assert.deepEqual(r.tarefas.map((t) => t.titulo), ['Recuperar senha'])
  assert.match(r.descartes.join(' '), /Inventada.*não cita um item do plano/)
  const lido = lerTrabalhoDoDia('teste', { pasta, agora: new Date('2026-12-18T09:00:00') })
  assert.equal(lido.automaticaHoje, true)
  assert.match(descricaoParaFila(lido.tarefas[0]), /Motivo \(plano\): recuperar senha por e-mail\. pedido antigo/)
})

test('tarefa sem "o que mudar" ou sem "como testar" é descartada; a fila recebe o que, onde e como testar', () => {
  const resumo = { pendentes: [{ fase: 2, texto: 'tela de cadastro de clientes' }], trabalhando: [] }
  const base = { titulo: 'Cadastro', item: 'tela de cadastro de clientes', escopo: ['src/cadastro/'], prioridade: 'MEDIA' }
  const r = conferirResposta({ tarefas: [{ ...base }, { ...base, titulo: 'B', mudar: 'criar o formulário com nome e e-mail' }, { ...base, titulo: 'C', mudar: 'criar o formulário com nome e e-mail', teste: 'npm test e abrir /cadastro' }] }, resumo)
  assert.equal(r.tarefas.length, 1)
  assert.ok(r.descartes.some((d) => /não diz o que mudar/.test(d)))
  assert.ok(r.descartes.some((d) => /não diz como testar/.test(d)))
  const d = descricaoParaFila(r.tarefas[0])
  assert.match(d, /O que mudar: criar o formulário/); assert.match(d, /Arquivos: src\/cadastro\//); assert.match(d, /Como testar: npm test/)
})

test('rodada que falha (ex.: estourou as voltas) não apaga o trabalho bom de antes', async () => {
  const { raiz, projeto } = projetoFalso()
  const pasta = join(raiz, 'saida-falha')
  const bom = '{"tarefas":[{"titulo":"Tela de login","item":"tela de login","fase":1,"escopo":["src/"],"mudar":"criar a tela de login com e-mail e senha","teste":"npm test"}],"respostas":[],"perguntas":[],"riscos":[]}'
  await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: true, texto: bom, custoUSD: 0.2 }) })
  const r = await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: false, erro: 'error_max_turns', custoUSD: 0.3 }) })
  assert.equal(r.ok, true)
  assert.equal(r.tarefas[0].titulo, 'Tela de login')
  assert.match(r.ultimaFalha.aviso, /error_max_turns/)
  assert.equal(r.rodadas, 2)
  assert.equal(r.custoDiaUSD, 0.5)
  const r3 = await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: true, texto: bom, custoUSD: 0.1 }) })
  assert.equal(r3.ultimaFalha, undefined)
})

test('pedido leva a lista de arquivos e o limite de leituras', () => {
  const { projeto } = projetoFalso()
  const p = montarPedido(projeto, resumoGerente({ plano: PLANO, controle: CONTROLE }), '', ['src/login.mjs', 'README.md'])
  assert.match(p, /ARQUIVOS DO PROJETO:\nsrc\/login\.mjs\nREADME\.md/)
  assert.match(p, /NO MÁXIMO 4 arquivos/)
})

import { deveRodarDeNovo } from './gerente_rodada.mjs'
import { trabalhoPendente } from './pergunta_feita.mjs'

test('agenda de 30 min: qualquer dia e hora; antes de 30 min não; sem última não', () => {
  const sab = (h, m = 0) => new Date(2026, 11, 19, h, m)
  const ult = sab(2, 0).toISOString()
  assert.equal(deveRodarDeNovo(sab(2, 30), ult, { minutos: 30 }), true)
  assert.equal(deveRodarDeNovo(sab(2, 29), ult), false)
  assert.equal(deveRodarDeNovo(sab(23, 40), sab(23, 0).toISOString()), true)
  assert.equal(deveRodarDeNovo(sab(14), ult, { minutos: 60 }), true)
  assert.equal(deveRodarDeNovo(sab(2, 45), ult, { minutos: 60 }), false)
  assert.equal(deveRodarDeNovo(sab(14), null), false)
})

test('pedido leva as entregas juntadas e a instrução de conferir', () => {
  const resumo = resumoGerente({ plano: PLANO, controle: CONTROLE })
  const p = montarPedido({ nome: 'Proj' }, resumo, '', [], [{ titulo: 'Tela de login nova' }])
  assert.match(p, /ENTREGAS JUNTADAS NOS ÚLTIMOS 3 DIAS/)
  assert.match(p, /- Tela de login nova/)
  assert.match(p, /confira no código e no plano/)
})

test('trabalhoPendente: some o coberto por entrega posterior; sensível e com estado ficam', () => {
  const quando = new Date(2026, 11, 14, 10).toISOString()
  const depois = Date.parse(quando) + 3600000
  const r = { ok: true, quando, perguntas: [{ texto: 'Posso fazer relatório mensal exportação planilhas?' }, { texto: 'Apagar banco relatório mensal exportação planilhas servidor?' }, { texto: 'Outra coisa totalmente diferente sobre cores' }],
    tarefas: [{ titulo: 'Exportação planilhas relatório mensal', item: 'x' }, { titulo: 'Exportação planilhas relatório mensal', item: 'x', estado: 'na fila' }, { titulo: 'Algo sem relação nenhuma', item: 'y' }] }
  const entregas = [{ titulo: 'Relatório mensal com exportação para planilhas', quando: depois }]
  const o = trabalhoPendente(r, { pasta: 'x' }, { entregas })
  assert.equal(o.tarefas.length, 2)
  assert.ok(o.tarefas.some((t) => t.estado === 'na fila'))
  assert.equal(o.perguntas.length, 2)
  assert.equal(o.resolvidas, 2)
  const antes = trabalhoPendente(r, { pasta: 'x' }, { entregas: [{ ...entregas[0], quando: Date.parse(quando) - 1000 }] })
  assert.equal(antes.resolvidas, 0)
  assert.equal(r.tarefas.length, 3)
})

test('teto diário de rodadas com IA é 24', async () => {
  const { MAX_RODADAS_DIA } = await import('./gerente_rodada.mjs')
  assert.equal(MAX_RODADAS_DIA, 24)
})

test('rodada pela linha de comando termina (sem ciclo de importação que deixa a rodada pendurada)', async () => {
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const { raiz } = projetoFalso()
  const vazio = join(raiz, 'projetos-vazio.json')
  writeFileSync(vazio, JSON.stringify({ projetos: [] }))
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./gerente_rodada.mjs', import.meta.url)), 'nao-existe'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, PAINEL_PROJETOS: vazio, PAINEL_GERENTE_DADOS: join(raiz, 'ger-cli') } })
  assert.doesNotMatch(`${r.stdout}${r.stderr}`, /unsettled top-level await/)
})

import { impressaoDigital, filaParaDigital, textosAgenda, intervaloAtual, ehErroDeLimite } from './gerente_agenda.mjs'

const base = { commit: 'abc', plano: 'p', controle: 'c', perguntas: '', fila: 'T1:[ ]' }
test('digital: igual não muda; commit novo, pergunta nova, fila mudada e tarefa travada mudam', () => {
  const d = impressaoDigital(base)
  assert.equal(impressaoDigital({ ...base }), d)
  assert.notEqual(impressaoDigital({ ...base, commit: 'def' }), d)
  assert.notEqual(impressaoDigital({ ...base, perguntas: '## nova' }), d)
  assert.notEqual(impressaoDigital({ ...base, fila: filaParaDigital([{ id: 'T1', status: '!' }]) }), impressaoDigital({ ...base, fila: filaParaDigital([{ id: 'T1', status: 'x' }]) }))
})

async function rodar(origem, filaTexto, pasta, executar, extra = {}) {
  const { projeto } = projetoFalso()
  return { projeto, r: await rodadaProjeto(projeto, { pasta, origem, executar, filaTexto, ...extra }) }
}
const OK = (n) => async () => { n.v++; return { ok: true, texto: '{"tarefas":[],"respostas":[],"perguntas":[],"riscos":[]}', custoUSD: 0.1, tokens: 1 } }

test('ronda automática: digital igual pula sem chamar o Claude e registra nada novo; fila diferente roda', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ger-'))
  const { projeto } = projetoFalso()
  const n = { v: 0 }
  await rodadaProjeto(projeto, { pasta, origem: 'automatica', executar: OK(n), filaTexto: 'a' })
  assert.equal(n.v, 1)
  const r2 = await rodadaProjeto(projeto, { pasta, origem: 'automatica', executar: OK(n), filaTexto: 'a' })
  assert.equal(n.v, 1); assert.equal(r2.pulou, true)
  const dia = lerTrabalhoDoDia('teste', { pasta })
  assert.equal(dia.nadaNovo, 1); assert.equal(dia.rodadas, 1); assert.ok(dia.conferidoEm)
  assert.match(readFileSync(join(pasta, 'rodadas.log'), 'utf8'), /nada novo/)
  assert.match(textosAgenda(dia, pasta).ultima, /nada novo/)
  await rodadaProjeto(projeto, { pasta, origem: 'automatica', executar: OK(n), filaTexto: 'b' })
  assert.equal(n.v, 2)
  await rodadaProjeto(projeto, { pasta, origem: 'manual', executar: OK(n), filaTexto: 'b' })
  assert.equal(n.v, 3) // manual sempre roda
})

test('limite de uso: erro de cota liga o intervalo de 60 min e avisa; texto da próxima ronda', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ger-'))
  const { projeto } = projetoFalso()
  const n = { v: 0 }
  await rodadaProjeto(projeto, { pasta, origem: 'automatica', executar: OK(n), filaTexto: 'a', gasto: [], modelos: { metaDiariaUSD: 0 } })
  const r = await rodadaProjeto(projeto, { pasta, origem: 'automatica', executar: async () => ({ ok: false, erro: 'Claude AI usage limit reached' }), filaTexto: 'z', gasto: [], modelos: { metaDiariaUSD: 0 } })
  assert.match(r.avisoLimite, /limite/)
  assert.equal(intervaloAtual(pasta).minutos, 60)
  assert.ok(r.perguntas.some((p) => /60 minutos/.test(p.texto)))
  const t = textosAgenda(lerTrabalhoDoDia('teste', { pasta }), pasta)
  assert.match(t.limite, /60 min por causa do limite de uso/)
  assert.match(t.proxima, /Próxima por volta das \d\d:\d\d/)
  assert.equal(intervaloAtual(pasta, new Date(Date.now() + 2 * 86400000)).minutos, 30)
  assert.ok(ehErroDeLimite('HTTP 429') && ehErroDeLimite('overloaded') && !ehErroDeLimite('erro qualquer'))
})

test('limite de uso: gasto do dia acima de 80% da meta liga 60 min', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ger-'))
  const { projeto } = projetoFalso()
  await rodadaProjeto(projeto, { pasta, origem: 'automatica', executar: OK({ v: 0 }), filaTexto: 'a', modelos: { metaDiariaUSD: 10 }, gasto: [{ quando: new Date().toISOString(), custoUSD: 8.5 }] })
  assert.equal(intervaloAtual(pasta).minutos, 60)
})

test('pedido leva os itens Feito. do plano com a instrução de não repetir', () => {
  const resumo = resumoGerente({ plano: PLANO, controle: CONTROLE })
  const p = montarPedido({ nome: 'Proj' }, resumo, '')
  assert.match(p, /JÁ MARCADOS "Feito\."[\s\S]*- cadastro/)
})

test('rodada pela linha de comando termina (sem ciclo de importação que deixa a rodada pendurada)', async () => {
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const { raiz } = projetoFalso()
  const vazio = join(raiz, 'projetos-vazio.json')
  writeFileSync(vazio, JSON.stringify({ projetos: [] }))
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./gerente_rodada.mjs', import.meta.url)), 'nao-existe'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, PAINEL_PROJETOS: vazio, PAINEL_GERENTE_DADOS: join(raiz, 'ger-cli') } })
  assert.doesNotMatch(`${r.stdout}${r.stderr}`, /unsettled top-level await/)
})

/* ---- auditoria: a chamada do gerente/chat avisa o gancho de parada para não empurrar ---- */
function claudeFalso(raiz) {
  // Faz o papel do "claude": devolve, no formato do --output-format json, as variáveis e os argumentos que recebeu.
  const arq = join(raiz, 'claude-falso.mjs')
  writeFileSync(arq, `process.stdin.resume(); process.stdin.on('data', () => {}); process.stdin.on('end', () => {
  process.stdout.write(JSON.stringify({ result: JSON.stringify({ sem: process.env.PAINELROBO_SEM_EMPURRAO || '', args: process.argv.slice(2) }), total_cost_usd: 0 })) })\n`)
  return `"${process.execPath}" "${arq}"`
}
test('executarClaude: a chamada leva PAINELROBO_SEM_EMPURRAO=1 (o gancho de parada não empurra o gerente nem o chat)', async () => {
  const { executarClaude } = await import('./gerente_rodada.mjs')
  const { raiz } = projetoFalso()
  const antes = process.env.CLAUDE_CMD
  process.env.CLAUDE_CMD = claudeFalso(raiz)
  try {
    const r = await executarClaude('oi', raiz, { registrar: false, minutos: 1 })
    assert.equal(r.ok, true, r.erro)
    assert.equal(JSON.parse(r.texto).sem, '1')
  } finally { if (antes === undefined) delete process.env.CLAUDE_CMD; else process.env.CLAUDE_CMD = antes }
})

test('executarClaude: PowerShell também fica proibido para o gerente (só leitura)', async () => {
  const { executarClaude } = await import('./gerente_rodada.mjs')
  const { raiz } = projetoFalso()
  const antes = process.env.CLAUDE_CMD
  process.env.CLAUDE_CMD = claudeFalso(raiz)
  try {
    const r = await executarClaude('oi', raiz, { registrar: false, minutos: 1 })
    const args = JSON.parse(r.texto).args
    const proibidas = args[args.indexOf('--disallowedTools') + 1].split(' ')
    for (const f of ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch']) assert.ok(proibidas.includes(f), f)
    assert.equal(args[args.indexOf('--allowedTools') + 1], 'Read Grep Glob')
  } finally { if (antes === undefined) delete process.env.CLAUDE_CMD; else process.env.CLAUDE_CMD = antes }
})

test('executarClaude: Claude que sai sem ler o pedido vira falha comum, não derruba o processo', async () => {
  const { raiz } = projetoFalso()
  const sai = join(raiz, 'sai-logo.mjs')
  writeFileSync(sai, 'process.exit(3)\n')
  // Processo separado: no código antigo o erro de escrita (EPIPE) não tinha quem o recebesse e matava o processo.
  const roda = join(raiz, 'roda.mjs')
  writeFileSync(roda, `import { executarClaude } from ${JSON.stringify(new URL('./gerente_rodada.mjs', import.meta.url).href)}
const r = await executarClaude('x'.repeat(8e6), ${JSON.stringify(raiz)}, { registrar: false, minutos: 1 })
console.log('FIM ' + JSON.stringify({ ok: r.ok, erro: String(r.erro).slice(0, 40) }))\n`)
  const { spawnSync } = await import('node:child_process')
  const r = spawnSync(process.execPath, [roda], { encoding: 'utf8', timeout: 60000, env: { ...process.env, CLAUDE_CMD: `"${process.execPath}" "${sai}"` } })
  assert.match(r.stdout, /FIM \{"ok":false,"erro":"saída do Claude ilegível/, `${r.stdout}${r.stderr}`.slice(0, 600))
  assert.equal(r.status, 0)
})

test('conferirResposta descarta escopo que a fila recusaria (espaço, acento, mais de 12 padrões)', () => {
  const resumo = { pendentes: [{ fase: 1, texto: 'tela de login' }], trabalhando: [] }
  const t = (titulo, escopo) => ({ titulo, item: 'tela de login', escopo, mudar: 'criar a tela de login com e-mail e senha', teste: 'npm test' })
  const r = conferirResposta({ tarefas: [
    t('Com espaço', ['docs/guia do usuario.md']), t('Com acento', ['documentação/']), t('Demais', Array.from({ length: 13 }, (_, i) => `src/a${i}.js`)),
    t('Boa', ['painel/', 'docs/*.md', '__tests__/x.test.js']),
  ] }, resumo)
  assert.deepEqual(r.tarefas.map((x) => x.titulo), ['Boa'])
  for (const nome of ['Com espaço', 'Com acento', 'Demais']) assert.ok(r.descartes.some((d) => d.includes(`"${nome}"`) && /fila não aceita/.test(d)), nome)
})

// Auditoria do back end (18/12/2026): rodada que morre sem gravar o arquivo do dia era relançada a cada minuto, sem teto.
test('agenda: projeto recém-lançado espera antes de ser lançado de novo; os outros não esperam', async () => {
  const { podeLancar, ESPERA_RELANCAR_MIN, MAX_RODADA_MIN } = await import('./gerente_agenda.mjs')
  const lancados = new Map()
  const t0 = new Date('2026-12-18T10:00:00')
  assert.equal(podeLancar(lancados, 'alfa', t0), true)
  lancados.set('alfa', t0.getTime())
  assert.equal(podeLancar(lancados, 'alfa', new Date(t0.getTime() + 60_000)), false)
  assert.equal(podeLancar(lancados, 'beta', new Date(t0.getTime() + 60_000)), true)
  assert.equal(podeLancar(lancados, 'alfa', new Date(t0.getTime() + ESPERA_RELANCAR_MIN * 60_000)), true)
  assert.ok(MAX_RODADA_MIN > ESPERA_RELANCAR_MIN)
  const app = (await import('node:fs')).readFileSync(new URL('../robo/robo_app.mjs', import.meta.url), 'utf8')
  assert.match(app, /ag\.podeLancar\(gerenteLancados, x\.apelido, agora\)/)
  assert.match(app, /gerenteLancados\.set\(p\.apelido, agora\.getTime\(\)\)/)
})

test('conferirResposta confere o escopo na pasta do projeto (resumo.raiz)', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'raiz-'))
  mkdirSync(join(raiz, 'painel'), { recursive: true })
  writeFileSync(join(raiz, 'painel', 'a.mjs'), '')
  const resumo = { pendentes: [{ fase: 1, texto: 'tela de login' }], trabalhando: [], raiz }
  const t = (titulo, escopo) => ({ titulo, item: 'tela de login', escopo, mudar: 'criar a tela de login com e-mail e senha', teste: 'npm test' })
  const r = conferirResposta({ tarefas: [
    t('Existe', ['painel/a.mjs']), t('Novo', ['painel/novo.mjs']), t('Curinga', ['painel/*.mjs']),
    t('Sem pasta', ['nada/x.mjs']), t('Curinga ruim', ['nada/*.mjs']),
  ] }, resumo)
  assert.deepEqual(r.tarefas.map((x) => x.titulo), ['Existe', 'Novo', 'Curinga'])
  assert.ok(r.descartes.includes('Sem pasta: escopo com arquivo que não existe (nada/x.mjs)'))
  assert.ok(r.descartes.includes('Curinga ruim: escopo com arquivo que não existe (nada/*.mjs)'))
  const sem = conferirResposta({ tarefas: [t('Sem pasta', ['nada/x.mjs'])] }, { ...resumo, raiz: undefined })
  assert.equal(sem.tarefas.length, 1)
})
