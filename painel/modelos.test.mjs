/* Testes da economia de IA: escolha de nível, tarefa crítica, subida após falha, arquivo de padrões,
   respostas sem IA do chat, gasto por dia e aviso de meta. Nunca chama o Claude (executar falso). Dados inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const raiz = mkdtempSync(join(tmpdir(), 'modelos-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const pastaProj = sub('proj')
writeFileSync(join(pastaProj, 'PLANO.md'), '### Fase 1 — Login: em andamento\n- [ ] tela de login\n')
writeFileSync(join(pastaProj, 'CONTROLE.md'), '## Esperando você\n- Escolher a cor\n## Trabalhando agora\n- Ajustar o rodapé\n')
const dados = sub('robo-dados')
writeFileSync(join(dados, 'FILA_ATUAL.md'), '- [ ] T1 | ALTA | Area: painel | Projeto: teste | fazer a tela\n- [~] T2 | ALTA | Area: x | Projeto: teste | revisar o rodapé\n')
const projetos = join(raiz, 'projetos.json')
writeFileSync(projetos, JSON.stringify({ projetos: [{ nome: 'Teste', apelido: 'teste', pasta: pastaProj, plano: 'PLANO.md', controle: 'CONTROLE.md', buscarNovidades: false }] }))
process.env.PAINEL_PROJETOS = projetos
process.env.PAINEL_ROBO_DADOS = dados
process.env.PAINEL_GERENTE_DADOS = sub('gerente')
process.env.CHAT_DADOS = sub('chat')
process.env.PAINEL_MODELOS = join(raiz, 'nao-existe', 'modelos.json')
process.env.PAINEL_GASTO = join(raiz, 'gasto.jsonl')

const M = await import('./modelos.mjs')
const { lerProjetos } = await import('./projetos.mjs')
const lista = lerProjetos().lista

test('sem arquivo valem os padrões embutidos', () => {
  const m = M.lerModelos()
  assert.equal(m.niveis.leve.modelo, 'haiku')
  assert.equal(m.niveis.padrao.modelo, 'sonnet')
  assert.equal(m.niveis.forte.modelo, 'opus')
  assert.equal(m.niveis.sem_ia.modelo, null)
  assert.equal(M.escolher('chat').nivel, 'padrao')
  assert.equal(M.escolher('gerente_planejamento').nivel, 'forte')
  assert.equal(M.escolher('gerente_repeticao').nivel, 'padrao')
  for (const t of ['resumo_logs', 'triagem_avisos', 'resumo_fim_do_dia']) assert.equal(M.escolher(t).nivel, 'leve')
  assert.equal(M.escolher('checagem_rotina').semIA, true)
  assert.equal(M.argsClaude(M.escolher('checagem_rotina')), '')
})

test('lê o arquivo do dono; valor inválido cai no padrão e modelo perigoso é recusado', () => {
  const arq = join(raiz, 'modelos.json')
  writeFileSync(arq, JSON.stringify({ metaDiariaUSD: 3, niveis: { padrao: { modelo: 'haiku', esforco: 'high', turnos: 12 }, forte: { modelo: 'x; rm -rf /', esforco: 'enorme' } }, tarefas: { chat: 'leve' } }))
  const m = M.lerModelos({ arquivo: arq })
  assert.equal(m.metaDiariaUSD, 3)
  assert.equal(m.niveis.padrao.modelo, 'haiku')
  assert.equal(m.niveis.padrao.esforco, 'high')
  assert.equal(m.niveis.padrao.turnos, 12)
  assert.equal(m.niveis.forte.modelo, 'opus')
  assert.equal(m.niveis.forte.esforco, 'high')
  assert.equal(M.escolher('chat', { modelos: m }).nivel, 'leve')
  writeFileSync(arq, '{ quebrado')
  assert.equal(M.lerModelos({ arquivo: arq }).niveis.padrao.modelo, 'sonnet')
})

test('linha de comando leva modelo e esforço; "passarEsforco": false tira só o esforço', () => {
  const sel = M.escolher('fila_comum')
  assert.equal(M.argsClaude(sel), ' --model sonnet --effort medium')
  assert.equal(M.argsClaude({ ...sel, passarEsforco: false }), ' --model sonnet')
  assert.equal(M.argsClaude({ ...sel, modelo: 'a b' }), ' --effort medium')
})

test('tarefa comum roda no padrão; crítica já começa no forte', () => {
  assert.equal(M.escolherFila({ descricao: 'ajustar a cor do botão', prioridade: 'ALTA', escopo: ['painel/'] }).nivel, 'padrao')
  for (const d of ['mudar o esquema do banco', 'nova migração de tabelas', 'corrigir a separação entre empresas', 'campo de LGPD', 'trocar a senha padrão', 'ajustar segurança do login']) {
    const s = M.escolherFila({ descricao: d, prioridade: 'ALTA', escopo: [] })
    assert.equal(s.nivel, 'forte', d)
    assert.match(s.motivo, /crítica/)
  }
  assert.equal(M.escolherFila({ descricao: 'texto simples', prioridade: 'CRITICA', escopo: [] }).nivel, 'forte')
})

test('falhou uma vez no padrão: a próxima sobe para forte, com o motivo e a data', () => {
  const t = { descricao: 'ajustar a cor', prioridade: 'ALTA', escopo: [] }
  const s = M.escolherFila(t, { resultado: 'travou', fim: Date.parse('2026-12-18T15:00:00Z'), ia: { nivel: 'padrao' } })
  assert.equal(s.nivel, 'forte')
  assert.equal(s.motivo, 'subiu para forte: falhou no padrão em 2026-12-18')
  assert.equal(M.escolherFila(t, { resultado: 'travou', ia: { nivel: 'forte' } }).nivel, 'forte')
  assert.equal(M.escolherFila(t, { resultado: 'ok', ia: { nivel: 'padrao' } }).nivel, 'padrao')
})

test('gerente: a 1ª rodada do dia usa o forte e as extras o padrão, com limites', async () => {
  const { rodadaProjeto } = await import('./gerente_rodada.mjs')
  const pasta = sub('saida-gerente')
  const projeto = { apelido: 'teste', nome: 'Teste', pasta: pastaProj, plano: 'PLANO.md', controle: 'CONTROLE.md' }
  const vistos = []
  const executar = async (p, cwd, o) => { vistos.push(o); return { ok: true, texto: 'nada', custoUSD: 0.1 } }
  const agora = new Date('2026-12-18T12:00:00')
  const r1 = await rodadaProjeto(projeto, { executar, pasta, agora })
  const r2 = await rodadaProjeto(projeto, { executar, pasta, agora })
  assert.equal(vistos[0].modelo, 'opus'); assert.equal(vistos[0].tarefa, 'gerente_planejamento')
  assert.equal(vistos[1].modelo, 'sonnet'); assert.equal(vistos[1].tarefa, 'gerente_repeticao')
  assert.equal(vistos[0].turnos, 10); assert.equal(vistos[0].minutos, 5)
  assert.equal(r1.nivel, 'forte'); assert.equal(r2.nivel, 'padrao'); assert.equal(r2.esforco, 'medium')
})

test('registro de gasto soma por dia e por nível; dia antigo vem do histórico', () => {
  const arq = join(raiz, 'g1.jsonl')
  const agora = new Date('2026-12-18T20:00:00')
  M.registrarGasto({ origem: 'chat', tarefa: 'chat', nivel: 'padrao', modelo: 'sonnet', esforco: 'medium', custoUSD: 0.2 }, { arquivo: arq, agora: new Date('2026-12-18T10:00:00') })
  M.registrarGasto({ origem: 'fila', tarefa: 'T1', nivel: 'forte', modelo: 'opus', esforco: 'high', custoUSD: 1.5 }, { arquivo: arq, agora: new Date('2026-12-18T11:00:00') })
  M.registrarGasto({ origem: 'fila', tarefa: 'T2', nivel: 'padrao', modelo: 'sonnet', esforco: 'medium', custoUSD: 0.3 }, { arquivo: arq, agora: new Date('2026-12-17T11:00:00') })
  const reg = M.lerGasto({ arquivo: arq })
  const d = M.gastoPorDia({ dias: 3, agora, registro: reg, historico: { '2026-12-16': { gerente: 2, chat: 0.5 } } })
  assert.deepEqual(d.map((x) => x.dia), ['2026-12-18', '2026-12-17', '2026-12-16'])
  assert.equal(d[0].totalUSD, 1.7)
  assert.deepEqual(d[0].chamadas, { leve: 0, padrao: 1, forte: 1 })
  assert.equal(d[0].porOrigem.fila, 1.5)
  assert.equal(d[1].totalUSD, 0.3)
  assert.equal(d[2].totalUSD, 2.5); assert.equal(d[2].fonte, 'historico')
})

test('aviso de meta: só passa quando o dia estoura; some sem meta', () => {
  const agora = new Date('2026-12-18T20:00:00')
  const reg = [{ quando: '2026-12-18T10:00:00', custoUSD: 5, nivel: 'forte', origem: 'fila' }]
  const base = M.lerModelos()
  assert.equal(M.avisoMeta({ agora, modelos: { ...base, metaDiariaUSD: 8 }, registro: reg, historico: {} }).passou, false)
  const a = M.avisoMeta({ agora, modelos: { ...base, metaDiariaUSD: 4 }, registro: reg, historico: {} })
  assert.equal(a.passou, true); assert.match(a.texto, /passou da meta/)
  assert.equal(M.avisoMeta({ agora, modelos: { ...base, metaDiariaUSD: 0 }, registro: reg, historico: {} }).passou, false)
  const html = M.blocoGastoHtml({ agora, modelos: { ...base, metaDiariaUSD: 4 }, registro: reg, historico: {}, usos: [{ tarefa: 'T9', nivel: 'forte', modelo: 'opus', esforco: 'high', motivo: 'subiu para forte: falhou no padrão em 2026-12-18' }] })
  assert.match(html, /meta-aviso/); assert.match(html, /Gasto de IA/); assert.match(html, /T9/); assert.match(html, /subiu para forte/)
  assert.doesNotMatch(M.blocoGastoHtml({ agora, modelos: { ...base, metaDiariaUSD: 8 }, registro: reg, historico: {}, usos: [] }), /meta-aviso/)
})

test('chat responde status sem chamar o Claude e marca "respondido sem IA"', async () => {
  const S = await import('./chat_semia.mjs')
  assert.equal(S.reconhecerStatus('O que está rodando?'), 'rodando')
  assert.equal(S.reconhecerStatus('o que espera por mim?'), 'espera')
  assert.equal(S.reconhecerStatus('Quanto gastou hoje?'), 'gasto')
  assert.equal(S.reconhecerStatus('faça a tela de login e explique o que está rodando no servidor de produção, por favor'), null)
  assert.equal(S.reconhecerStatus('oi'), null)
  const agora = new Date('2026-12-18T20:00:00')
  const ctx = { lista, dados, pastaGerente: process.env.PAINEL_GERENTE_DADOS, agora, registro: [{ quando: '2026-12-18T10:00:00', custoUSD: 1.25, nivel: 'padrao', origem: 'chat' }], historico: {} }
  const g = S.respostaSemIA('teste', 'quanto gastou hoje?', ctx)
  assert.match(g, /1\.25/); assert.match(g, /respondido sem IA/)
  assert.match(S.respostaSemIA('teste', 'o que espera por mim?', ctx), /Escolher a cor/)
  assert.match(S.respostaSemIA('teste', 'o que está rodando?', ctx), /respondido sem IA/)

  // pelo fluxo do chat: o Claude NÃO é chamado
  const chat = await import('./chat.mjs')
  const pasta = sub('chat2')
  let chamou = false
  const r = chat.enviarDoDono('teste', 'o que espera por mim?', { pasta, lista, dados, comPRs: false, agora, executar: async () => { chamou = true; return { ok: true, texto: 'x' } } })
  await r.promessa
  assert.equal(chamou, false)
  const m = chat.lerMensagens('teste', { pasta })
  assert.equal(m.at(-1).tipo, 'robo'); assert.match(m.at(-1).texto, /respondido sem IA/)
  assert.equal(chat.ocupada('teste', { pasta }), false)
  // pergunta que não é de status segue para o Claude
  const r2 = chat.enviarDoDono('teste', 'explique a fase 1 com calma', { pasta, lista, dados, comPRs: false, agora, executar: async () => { chamou = true; return { ok: true, texto: 'resposta' } } })
  await r2.promessa
  assert.equal(chamou, true)
})

test('as rotinas sem IA não chamam o Claude (nenhum spawn nelas)', () => {
  for (const f of ['painel/simples.mjs', 'painel/avisos.mjs', 'painel/chat_avisos.mjs', 'ganchos/empurrador.mjs', 'painel/chat_semia.mjs', 'painel/estado_robo.mjs']) {
    const txt = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
    assert.doesNotMatch(txt, /claude -p|executarClaude\(|CLAUDE_CMD/, f)
  }
  assert.ok(M.SEM_IA.length >= 6)
})
