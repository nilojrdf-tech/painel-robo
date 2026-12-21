/* Chat: a ação "responder" só vira decisão se a pergunta está PENDENTE no projeto certo. Dados temporários, nomes inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const raiz = mkdtempSync(join(tmpdir(), 'chat-resp-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const CONTROLE_INICIAL = '## Esperando você\n- Qual a cor do botão de salvar?\n- Qual cor do rodapé da página?\n- Posso pagar a fatura do servidor?\n## Já decidido\n- Sem servidor novo.\n'
function projetoNovo(nome, controle = CONTROLE_INICIAL) {
  const pasta = sub(nome)
  writeFileSync(join(pasta, 'CONTROLE.md'), controle)
  return { nome, apelido: nome, pasta, controle: 'CONTROLE.md', plano: 'PLANO.md' }
}
const A = await import('./chat_acoes.mjs')
const { lerDecisoes } = await import('./gerente_auto.mjs')
const { gravarOrdem } = await import('./ordens.mjs')
const agora = new Date('2026-12-21T12:00:00')
const resp = (pergunta, resposta = 'Verde.') => ({ tipo: 'responder', projeto: 'x', pergunta, resposta, porque: 'padrão' })
function amb(pj = projetoNovo(`p${Math.random().toString(36).slice(2, 6)}`)) {
  return { pj, ctx: { pasta: sub(`c${Math.random()}`), pastaGerente: sub(`g${Math.random()}`), pastaEmpurrador: sub(`e${Math.random()}`), agora, entregas: [] } }
}
const controleDe = (pj) => readFileSync(join(pj.pasta, 'CONTROLE.md'), 'utf8')

test('responder: pergunta pendente no CONTROLE.md entra como decisão', async () => {
  const { pj, ctx } = amb()
  const r = await A.executar(resp('Qual a cor do botão de salvar?'), pj, ctx)
  assert.equal(r.ok, true)
  assert.match(controleDe(pj), /Qual a cor do botão de salvar\? → Verde\./)
  assert.equal(lerDecisoes({ pasta: ctx.pastaGerente }).filter((d) => d.decisao === 'respondeu').length, 1)
})

test('responder: pergunta pendente só em local/PERGUNTAS.md também vale', async () => {
  const { pj, ctx } = amb()
  mkdirSync(join(pj.pasta, 'local'), { recursive: true })
  writeFileSync(join(pj.pasta, 'local', 'PERGUNTAS.md'), '- Qual o nome do arquivo de exportação?\n')
  assert.equal((await A.executar(resp('Qual o nome do arquivo de exportação?', 'saida.csv'), pj, ctx)).ok, true)
})

test('responder: pergunta que não existe é recusada e nada é registrado como decisão', async () => {
  const { pj, ctx } = amb()
  const antes = controleDe(pj)
  const r = await A.executar(resp('Qual o tamanho da fonte do menu lateral?', '14px'), pj, ctx)
  assert.equal(r.ok, false)
  assert.match(r.texto, /não está entre as pendentes/)
  assert.doesNotMatch(r.texto, /^Anotei/)
  assert.equal(controleDe(pj), antes)
  const d = lerDecisoes({ pasta: ctx.pastaGerente })
  assert.equal(d.filter((x) => x.decisao === 'respondeu').length, 0)
  assert.equal(d.filter((x) => x.decisao === 'não respondeu (chat)').length, 1)
})

test('responder: pergunta pendente de OUTRO projeto é recusada', async () => {
  const a = amb(), b = amb()
  writeFileSync(join(b.pj.pasta, 'CONTROLE.md'), '## Esperando você\n- Qual a cor do cabeçalho da loja virtual?\n## Já decidido\n')
  const r = await A.executar(resp('Qual a cor do cabeçalho da loja virtual?'), a.pj, a.ctx)
  assert.equal(r.ok, false)
  assert.doesNotMatch(controleDe(a.pj), /cabeçalho da loja/)
})

test('responder: pergunta do trabalho do dia do gerente conta; a já resolvida por entrega não', async () => {
  const { pj, ctx } = amb()
  const dia = join(ctx.pastaGerente, '2026-12-21'); mkdirSync(dia, { recursive: true })
  writeFileSync(join(dia, `${pj.apelido}.json`), JSON.stringify({ ok: true, quando: '2026-12-21T08:00:00', perguntas: [{ texto: 'Qual idioma usar nas mensagens de erro?' }, { texto: 'Qual formato de data usar nos relatórios mensais?' }], tarefas: [] }))
  assert.equal((await A.executar(resp('Qual idioma usar nas mensagens de erro?', 'português'), pj, ctx)).ok, true)
  const entregas = [{ titulo: 'Definir formato de data nos relatórios mensais', quando: Date.parse('2026-12-21T10:00:00') }]
  const r = await A.executar(resp('Qual formato de data usar nos relatórios mensais?', 'dd/mm/aaaa'), pj, { ...ctx, entregas })
  assert.equal(r.ok, false)
})

test('responder: pergunta repetida é recusada (e a decisão não é registrada duas vezes)', async () => {
  const { pj, ctx } = amb()
  assert.equal((await A.executar(resp('Qual a cor do botão de salvar?'), pj, ctx)).ok, true)
  const r = await A.executar(resp('Qual a cor do botão de salvar?', 'Azul.'), pj, ctx)
  assert.equal(r.ok, false)
  assert.match(r.texto, /já foi respondida/)
  assert.equal((controleDe(pj).match(/botão de salvar\? →/g) || []).length, 1)
  assert.equal(lerDecisoes({ pasta: ctx.pastaGerente }).filter((d) => d.decisao === 'respondeu').length, 1)
})

test('responder: pergunta já decidida no CONTROLE.md (outra origem) é recusada', async () => {
  const { pj, ctx } = amb(projetoNovo(`q${Math.random().toString(36).slice(2, 6)}`, '## Esperando você\n- Qual a cor do botão de salvar?\n## Já decidido\n- 2026-12-20 (decidido pelo dono): Qual a cor do botão de salvar? → Azul.\n'))
  const r = await A.executar(resp('Qual a cor do botão de salvar?'), pj, ctx)
  assert.equal(r.ok, false)
})

test('responder: assunto sensível não é respondido sozinho; só pelo cartão confirmado', async () => {
  const { pj, ctx } = amb()
  const a = A.normalizarAcao(resp('Posso pagar a fatura do servidor?', 'Sim, pague.'))
  assert.equal(A.classificar(a, pj, []).decisao, 'cartao')
  const direto = await A.executar(a, pj, ctx)   // sem confirmação do dono
  assert.equal(direto.ok, false)
  assert.match(direto.texto, /sensível/)
  assert.doesNotMatch(controleDe(pj), /fatura do servidor\? →/)
  assert.equal(lerDecisoes({ pasta: ctx.pastaGerente }).filter((d) => d.decisao === 'respondeu').length, 0)
})

test('responder: limite diário por projeto', async () => {
  assert.equal(typeof A.MAX_RESPOSTAS_CHAT, 'number')
  const ps = Array.from({ length: A.MAX_RESPOSTAS_CHAT + 1 }, (_, i) => `Qual o valor padrão número ${i} do formulário?`)
  const { pj, ctx } = amb(projetoNovo(`l${Math.random().toString(36).slice(2, 6)}`, `## Esperando você\n${ps.map((p) => `- ${p}`).join('\n')}\n## Já decidido\n`))
  for (let i = 0; i < A.MAX_RESPOSTAS_CHAT; i++) assert.equal((await A.executar(resp(ps[i], `valor ${i}`), pj, ctx)).ok, true, ps[i])
  const r = await A.executar(resp(ps.at(-1), 'x'), pj, ctx)
  assert.equal(r.ok, false)
  assert.match(r.texto, /limite do dia/)
  assert.doesNotMatch(controleDe(pj), /número 10 do formulário\? →/)
})

test('processarAcoes: resposta recusada não vira aviso de decisão tomada', async () => {
  const { pj, ctx } = amb()
  const res = await A.processarAcoes(pj.apelido, [{ ...resp('Qual o tamanho da fonte do menu lateral?', '14px'), projeto: pj.apelido }], { ...ctx, lista: [pj], arqProjetos: join(raiz, 'nada.json') })
  assert.equal(res[0].ok, false)
  const { lerMensagens } = await import('./chat.mjs')
  const msgs = lerMensagens(pj.apelido, { pasta: ctx.pasta })
  assert.ok(msgs.every((m) => !/^Anotei/.test(m.texto)))
  assert.match(msgs.at(-1).texto, /Não anotei/)
})
