/* Testes dos avisos do chat (etapa 3). Pastas temporárias, dados inventados; nunca chama o Claude nem o gh. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const raiz = mkdtempSync(join(tmpdir(), 'avisos-chat-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const pastaProj = sub('proj')
writeFileSync(join(pastaProj, 'CONTROLE.md'), '## Esperando você\n- Escolher a cor\n')
process.env.PAINEL_PROJETOS = join(raiz, 'projetos.json')
writeFileSync(process.env.PAINEL_PROJETOS, JSON.stringify({ projetos: [{ nome: 'Teste', apelido: 'teste', pasta: pastaProj, controle: 'CONTROLE.md', buscarNovidades: false }] }))
process.env.CHAT_DADOS = sub('chat-env')
process.env.EMPURRADOR_DADOS = sub('empurrador-env')
process.env.PAINEL_GERENTE_DADOS = sub('gerente-env')

const { varrer } = await import('./chat_avisos.mjs')
const chat = await import('./chat.mjs')
const lista = [{ nome: 'Teste', apelido: 'teste', pasta: pastaProj, controle: 'CONTROLE.md' }, { nome: 'Outro', apelido: 'outro', pasta: sub('outra') }]
const T0 = new Date('2026-12-18T12:00:00Z')
const mais = (min) => new Date(T0.getTime() + min * 60000)
let n = 0
const nova = () => ({ pasta: sub('chat' + ++n), dados: sub('dados' + n), pastaGerente: sub('ger' + n) })
const vazio = { rodada: () => null, decisoes: () => [], empurroes: () => [], fantasmas: () => [], esperando: () => [], prs: {} }
const deps = (b, extra = {}) => { const d = { lista, ...b, ...vazio }; for (const [k, f] of Object.entries(extra)) d[k] = typeof f === 'function' && k !== 'rodada' ? (p) => (p.apelido === 'teste' ? f(p) : []) : typeof f === 'function' ? (a) => (a === 'teste' ? f(a) : null) : f; return d }
const textos = (b, c = 'teste') => chat.lerMensagens(c, { pasta: b.pasta }).map((m) => m.texto)

test('1) terminou algo: tarefa [x], rodada com tarefas postas, PR juntado', () => {
  const b = nova(); let fila = []
  const d = deps(b, { fila: (p) => (p.apelido === 'teste' ? fila : []), rodada: (a) => (a === 'teste' ? rodada : null), prs: {} })
  let rodada = null
  varrer({ agora: T0, deps: d })                       // primeira passada: nada
  fila = [{ id: 'T12', status: 'concluída', descricao: 'fazer a tela', motivo: '' }]
  rodada = { ok: true, quando: mais(1).toISOString(), tarefas: [{ estado: 'na fila' }, { estado: 'na fila' }, {}] }
  d.prs = { teste: [{ numero: 7, titulo: 'Tela nova', mergedAt: mais(1).toISOString() }] }
  const r = varrer({ agora: mais(2), deps: d })
  assert.equal(r.enviados, 3)
  const t = textos(b).join('\n')
  assert.match(t, /Terminei a tarefa T12: fazer a tela/)
  assert.match(t, /pôs 2 tarefas na fila/)
  assert.match(t, /PR #7 foi juntado/)
  assert.ok(chat.lerMensagens('teste', { pasta: b.pasta }).every((m) => ['robo', 'aviso'].includes(m.tipo)))
})

test('2) travou: tarefa [!] com o motivo, gerente parou, erro de rodada', () => {
  const b = nova(); let fila = [], decisoes = [], rodada = null
  const d = deps(b, { fila: () => fila, decisoes: () => decisoes, rodada: () => rodada })
  varrer({ agora: T0, deps: d })
  fila = [{ id: 'T3', status: 'travou', descricao: 'x', motivo: 'o teste falhou' }]
  decisoes = [{ quando: mais(1).toISOString(), projeto: 'teste', decisao: 'não pôs', motivo: 'limite do dia (10 tarefas sozinho)', item: 'Tarefa Z' }, { quando: mais(1).toISOString(), projeto: 'outro', decisao: 'não pôs', motivo: 'limite do dia', item: 'b' }]
  rodada = { ok: false, quando: mais(1).toISOString(), aviso: 'o Claude falhou: tempo esgotado' }
  const r = varrer({ agora: mais(2), deps: d })
  assert.equal(r.enviados, 3)
  const t = textos(b).join('\n')
  assert.match(t, /T3 travou: o teste falhou/)
  assert.match(t, /gerente parou: limite do dia/)
  assert.match(t, /rodada do gerente deu erro: o Claude falhou/)
  assert.equal(textos(b, 'outro').length, 0, 'só vale para o projeto do evento')
})

test('3) sessão parou: empurrador deixou parar (dono ou limite) e sessão sem resposta', () => {
  const b = nova(); let emp = [], fan = []
  const d = deps(b, { empurroes: () => emp, fantasmas: () => fan })
  varrer({ agora: T0, deps: d })
  emp = [{ quando: mais(1).toISOString(), sessao: 'abcdef123456', decisao: 'deixou', motivo: 'o que resta depende do dono' },
    { quando: mais(1).toISOString(), sessao: 'zzzz9999aaaa', decisao: 'deixou', motivo: 'limite' },
    { quando: mais(1).toISOString(), sessao: 'qqqq', decisao: 'deixou', motivo: 'a fila acabou' }]
  fan = [{ tipo: 'sessão', sessao: 's-fant', semEventoMs: 45 * 60000 }]
  const r = varrer({ agora: mais(2), deps: d })
  assert.equal(r.enviados, 3)
  const t = textos(b).join('\n')
  assert.match(t, /abcdef12.*depende de você/)
  assert.match(t, /limite foi atingido/)
  assert.match(t, /parou de responder há 45 min/)
})

test('4) precisa do dono: item novo no CONTROLE, pergunta do gerente, cartão esperando', () => {
  const b = nova(); let itens = [], rodada = null
  const d = deps(b, { esperando: () => itens, rodada: () => rodada })
  varrer({ agora: T0, deps: d })
  itens = ['Escolher a cor']
  rodada = { ok: true, quando: mais(1).toISOString(), tarefas: [], perguntas: [{ texto: 'Posso usar a fonte nova?' }] }
  chat.gravarCartao('c1', { id: 'c1', conversa: 'teste', descricao: 'subir o servidor', estado: 'aguardando', criado: mais(-1).toISOString(), vence: mais(60 * 24).toISOString() }, { pasta: b.pasta })
  chat.gravarCartao('c2', { id: 'c2', conversa: 'teste', descricao: 'recente', estado: 'aguardando', criado: mais(170).toISOString(), vence: mais(60 * 24).toISOString() }, { pasta: b.pasta })
  const r = varrer({ agora: mais(180), deps: d })
  assert.equal(r.enviados, 3)
  const t = textos(b).join('\n')
  assert.match(t, /esperando você: Escolher a cor/)
  assert.match(t, /pergunta para você: Posso usar a fonte nova\?.*Responda aqui/)
  assert.match(t, /cartão “subir o servidor” espera a sua decisão há 3 h/)
  assert.ok(!/recente/.test(t), 'cartão novo ainda não vira lembrete')
})

test('não repete o mesmo aviso, e grava o registro com a chave', () => {
  const b = nova(); let fila = []
  const d = deps(b, { fila: () => fila })
  varrer({ agora: T0, deps: d })
  fila = [{ id: 'T1', status: 'travou', descricao: '', motivo: 'm' }]
  assert.equal(varrer({ agora: mais(1), deps: d }).enviados, 1)
  assert.equal(varrer({ agora: mais(2), deps: d }).enviados, 0)
  assert.equal(varrer({ agora: mais(500), deps: d }).enviados, 0)
  fila = [{ id: 'T1', status: 'travou', descricao: '', motivo: 'outro motivo' }]
  assert.equal(varrer({ agora: mais(501), deps: d }).enviados, 1, 'travou de novo por outro motivo é novidade')
  const reg = chat.lerMensagens('teste', { pasta: b.pasta })
  assert.equal(reg.length, 2)
  const linhas = readRegistro(b)
  assert.equal(linhas[0].evento, 'aviso'); assert.match(linhas[0].chave, /^fila:T1:!:/); assert.ok(linhas[0].motivo)
})
import { readFileSync } from 'node:fs'
const readRegistro = (b) => readFileSync(join(b.pasta, 'registro.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))

test('primeira passada: evento velho (mais de 12 h) e estado atual da fila não avisam; evento recente avisa', () => {
  const b = nova()
  const d = deps(b, {
    fila: () => [{ id: 'T9', status: 'travou', descricao: '', motivo: 'antigo' }],
    empurroes: () => [{ quando: mais(-13 * 60).toISOString(), sessao: 'velha', decisao: 'deixou', motivo: 'limite' },
      { quando: mais(-60).toISOString(), sessao: 'nova1234', decisao: 'deixou', motivo: 'o que resta depende do dono' }],
    esperando: () => ['Item que já estava lá'] })
  const r = varrer({ agora: T0, deps: d })
  assert.equal(r.primeira, true)
  assert.equal(r.enviados, 1)
  assert.match(textos(b)[0], /nova123/)
  assert.equal(varrer({ agora: mais(1), deps: d }).enviados, 0, 'o velho marcado como visto não volta')
})

test('vários avisos juntos viram UMA mensagem com a lista curta (nada de "e mais N coisas")', () => {
  const b = nova(); let fila = []
  const d = deps(b, { fila: () => fila })
  varrer({ agora: T0, deps: d })
  fila = Array.from({ length: 14 }, (_, i) => ({ id: `T${i}`, status: 'concluída', descricao: 'x', motivo: '' }))
  const r = varrer({ agora: mais(1), deps: d })
  assert.equal(r.enviados, 14); assert.equal(r.mensagens, 1); assert.equal(r.extras, 0)
  const t = textos(b)
  assert.equal(t.length, 1)
  assert.match(t[0], /^14 avisos:\n• /)
  assert.equal(t[0].split('\n').length, 15)
  assert.ok(!t.some((x) => /e mais/.test(x)))
  assert.equal(varrer({ agora: mais(2), deps: d }).enviados, 0, 'já vistos não voltam')
})

test('limite de 10 mensagens por projeto por hora: depois disso os avisos esperam e saem juntos', () => {
  const b = nova(); let fila = []
  const d = deps(b, { fila: () => fila })
  varrer({ agora: T0, deps: d })
  for (let i = 0; i < 10; i++) { fila = [...fila, { id: `A${i}`, status: 'concluída', descricao: 'x', motivo: '' }]; assert.equal(varrer({ agora: mais(1 + i), deps: d }).mensagens, 1) }
  fila = [...fila, { id: 'B1', status: 'concluída', descricao: 'y', motivo: '' }, { id: 'B2', status: 'concluída', descricao: 'z', motivo: '' }]
  const r = varrer({ agora: mais(20), deps: d })
  assert.equal(r.mensagens, 0); assert.equal(r.extras, 2)
  assert.equal(textos(b).length, 10)
  const r2 = varrer({ agora: mais(90), deps: d })
  assert.equal(r2.mensagens, 1); assert.equal(r2.enviados, 2, 'os que esperaram saem juntos, passada a hora')
  assert.match(textos(b).at(-1), /^2 avisos:/)
})

test('interruptor AVISOS-DESLIGADOS desliga tudo', () => {
  const b = nova(); let fila = []
  const d = deps(b, { fila: () => fila })
  varrer({ agora: T0, deps: d })
  writeFileSync(join(b.pasta, 'AVISOS-DESLIGADOS'), '')
  fila = [{ id: 'T1', status: 'travou', descricao: '', motivo: 'm' }]
  const r = varrer({ agora: mais(1), deps: d })
  assert.equal(r.desligado, true); assert.equal(textos(b).length, 0)
  const { rmSync } = await_fs(); rmSync(join(b.pasta, 'AVISOS-DESLIGADOS'))
  assert.equal(varrer({ agora: mais(2), deps: d }).enviados, 1, 'ligou de novo e o aviso não se perdeu')
})
import * as fsx from 'node:fs'
const await_fs = () => fsx

test('não lidos sobem com os avisos e zeram ao ler; a visão geral soma tudo; a bolinha aparece no botão', () => {
  const b = nova(); let fila = []
  const d = { ...deps(b, { fila: () => fila }), esperando: (p) => (p.apelido === 'outro' ? ['Algo'] : []) }
  varrer({ agora: T0, deps: d })
  fila = [{ id: 'T1', status: 'travou', descricao: '', motivo: 'm' }]
  const d2 = { ...d, esperando: (p) => (p.apelido === 'outro' ? ['Algo', 'Novo'] : []) }
  varrer({ agora: mais(1), deps: d2 })
  chat.guardarMensagem('teste', { tipo: 'dono', texto: 'oi' }, { pasta: b.pasta, agora: mais(2) })
  assert.equal(chat.naoLidos('teste', { pasta: b.pasta }), 1, 'mensagem do dono não conta')
  assert.equal(chat.naoLidos('outro', { pasta: b.pasta }), 1)
  assert.equal(chat.naoLidosTotal({ pasta: b.pasta }), 2)
  assert.equal(chat.estadoDaConversa('geral', { pasta: b.pasta }).naoLidos, 2)
  assert.match(chat.botaoChatHtml({ conversa: 'teste', pasta: b.pasta }), /class="chatn"[^>]*>1</)
  assert.match(chat.botaoChatHtml({ conversa: 'geral', pasta: b.pasta }), /class="chatn"[^>]*>2</)
  chat.marcarLido('teste', { pasta: b.pasta, agora: mais(3) })
  assert.equal(chat.naoLidos('teste', { pasta: b.pasta }), 0)
  assert.equal(chat.naoLidosTotal({ pasta: b.pasta }), 1)
  assert.ok(!/chatn/.test(chat.botaoChatHtml({ conversa: 'teste', pasta: b.pasta })))
  assert.ok(existsSync(join(b.pasta, 'lidos.json')))
  fila = [{ id: 'T1', status: 'travou', descricao: '', motivo: 'm' }, { id: 'T2', status: 'concluída', descricao: '', motivo: '' }]
  varrer({ agora: mais(5), deps: d2 })
  assert.equal(chat.naoLidos('teste', { pasta: b.pasta }), 1, 'volta a subir com aviso novo')
})

test('a fila lida de verdade: [!] com MOTIVO anotado vira o texto do aviso', () => {
  const b = nova()
  writeFileSync(join(b.dados, 'FILA_ATUAL.md'), '- [ ] T1 | ALTA | Area: x | Projeto: teste | pendente\n')
  const d = { lista, ...b, ...vazio }
  varrer({ agora: T0, deps: d })
  writeFileSync(join(b.dados, 'FILA_ATUAL.md'), '- [!] T1 | ALTA | Area: x | Projeto: teste | pendente\n  - MOTIVO: testes falharam em 3 arquivos\n- [x] T2 | ALTA | Area: x | Projeto: nenhum | de outro\n')
  assert.equal(varrer({ agora: mais(1), deps: d }).enviados, 1)
  assert.match(textos(b)[0], /T1 travou: testes falharam em 3 arquivos/)
})
