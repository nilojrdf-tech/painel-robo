/* Testes do chat com o robô, etapa 2 (agir). Nunca chama o Claude de verdade. Nomes e dados inventados. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const raiz = mkdtempSync(join(tmpdir(), 'chat-acoes-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const pastaProj = sub('proj')
mkdirSync(join(pastaProj, '.trabalho', 'gerente-1'), { recursive: true })
mkdirSync(join(pastaProj, '.trabalho', 'principal'), { recursive: true })
writeFileSync(join(pastaProj, 'PLANO.md'), '### Fase 1 — Telas: em andamento\n- [ ] tela de listagem\n')
writeFileSync(join(pastaProj, 'CONTROLE.md'), '## Esperando você\n- Nada\n## Já decidido\n- Sem servidor novo.\n')
mkdirSync(join(pastaProj, 'src'), { recursive: true })
writeFileSync(join(pastaProj, 'src', 'rodape.js'), '// rodapé\n')
const projetos = join(raiz, 'projetos.json')
const PESSOAS = [{ nome: 'Fulana Souza', projeto: 'teste', papel: 'contadora', assuntos: ['domínio', 'piloto'] }, { nome: 'Beltrana', projeto: 'outro', papel: 'validação', assuntos: ['fiscal'] }]
writeFileSync(projetos, JSON.stringify({ projetos: [{ nome: 'Teste', apelido: 'teste', pasta: pastaProj, plano: 'PLANO.md', controle: 'CONTROLE.md', gerente: true, buscarNovidades: false }], pessoas: PESSOAS }))
process.env.PAINEL_PROJETOS = projetos
process.env.PAINEL_ROBO_DADOS = sub('robo-dados')
process.env.PAINEL_GERENTE_DADOS = sub('gerente')
process.env.CHAT_DADOS = sub('chat-padrao')
process.env.EMPURRADOR_DADOS = sub('empurrador-padrao')

const A = await import('./chat_acoes.mjs')
const chat = await import('./chat.mjs')
const O = await import('./ordens.mjs')
const E = await import('../ganchos/empurrador.mjs')
const { FAMILIAS } = await import('./gerente_auto.mjs')
const { lerProjetos } = await import('./projetos.mjs')
const lista = lerProjetos().lista
const projeto = lista[0]
const pessoas = A.lerPessoasChat(projetos)

/** Um ambiente novo (pastas de chat, gerente e empurrador) e uma fila falsa. */
function ambiente() {
  const pasta = sub(`chat-${Math.random().toString(36).slice(2)}`), pastaGerente = sub(`ger-${Math.random().toString(36).slice(2)}`), pastaEmpurrador = sub(`emp-${Math.random().toString(36).slice(2)}`)
  const tarefas = []
  const est = { ativa: true, pastas: ['Teste/gerente-1', 'Teste/principal'] }
  const fila = { ativa: () => est.ativa, tarefas: () => tarefas, pastas: () => est.pastas, caminhoDe: (p) => join(pastaProj, '.trabalho', p.split('/')[1]),
    adicionar: (d) => { const id = `T${tarefas.length + 1}`; tarefas.push({ id, status: ' ', projeto: 'Teste', pasta: d.pasta.split('/')[1], descricao: d.descricao }); return id } }
  return { pasta, pastaGerente, pastaEmpurrador, fila, tarefas, est, lista, arqProjetos: projetos, opc: { pasta, lista, pastaGerente, pastaEmpurrador, fila, arqProjetos: projetos, comPRs: false } }
}
const tarefa = (o = {}) => ({ tipo: 'fila', titulo: 'Ajustar o rodapé da tela', item: 'tela de listagem', porque: 'item do plano', tipoTarefa: 'painel', mexeNoBanco: false, escopo: ['src/rodape.js'], maxArquivos: 2, prioridade: 'MEDIA', ...o })
const norm = (o) => { const n = A.normalizarAcao(o); assert.ok(!n.erro, n.erro); return n }
const cls = (o) => A.classificar(norm(o), projeto, pessoas)

test('classificar: cada tipo de ação', () => {
  assert.equal(cls(tarefa()).decisao, 'agir')
  assert.equal(cls(tarefa({ tipoTarefa: 'outro' })).decisao, 'cartao')
  assert.equal(cls(tarefa({ mexeNoBanco: true })).decisao, 'cartao')
  assert.equal(cls(tarefa({ maxArquivos: 9 })).decisao, 'cartao')
  assert.equal(cls({ tipo: 'ordem', texto: 'toque o projeto sem parar', minutos: 120 }).decisao, 'agir')
  assert.equal(cls({ tipo: 'pausar' }).decisao, 'agir')
  assert.equal(cls({ tipo: 'retomar' }).decisao, 'agir')
  assert.equal(cls({ tipo: 'responder', pergunta: 'Qual cor do botão?', resposta: 'Verde.', porque: 'padrão' }).decisao, 'agir')
  assert.equal(cls({ tipo: 'mensagem', para: 'Fulana Souza', assunto: 'foto da equipe', texto: 'Oi, pode mandar a foto?' }).decisao, 'agir')
  assert.equal(cls({ tipo: 'mensagem', para: 'fulana', assunto: 'x', texto: 'Oi' }).decisao, 'agir')   // só o primeiro nome, sem acento
})

test('classificar: toda família sensível, o painel em uso e as palavras do projeto viram cartão', () => {
  const exemplos = { estruturaBanco: 'mudar o esquema', migracao: 'rodar a migração', seguranca: 'trocar a senha', empresas: 'por empresa', lgpd: 'ajustar a LGPD', backup: 'fazer backup',
    servidor: 'subir no servidor', dinheiro: 'conferir o pagamento', dadosReais: 'usar dados reais', apagar: 'apagar os arquivos' }
  assert.deepEqual(Object.keys(exemplos).sort(), Object.keys(FAMILIAS).sort())
  for (const [fam, ex] of Object.entries(exemplos)) {
    for (const a of [tarefa({ titulo: ex }), { tipo: 'ordem', texto: ex, minutos: 30 }, { tipo: 'responder', pergunta: 'p?', resposta: ex }, { tipo: 'mensagem', para: 'Fulana Souza', texto: ex }]) {
      const c = cls(a)
      assert.equal(c.decisao, 'cartao', `${fam} / ${a.tipo}: ${JSON.stringify(c)}`)
    }
  }
  for (const ex of ['reiniciar o painel', 'mexer na porta 8766', 'parar o painel em uso', 'restart']) assert.equal(cls({ tipo: 'ordem', texto: ex, minutos: 10 }).decisao, 'cartao', ex)
  assert.equal(A.classificar(norm({ tipo: 'ordem', texto: 'tocar o roxo', minutos: 5 }), { ...projeto, gerenteBloqueia: ['roxo'] }, pessoas).decisao, 'cartao')
})

test('classificar: pessoa fora da lista (ou de outro projeto) é recusada', () => {
  const r = cls({ tipo: 'mensagem', para: 'Sicrana', texto: 'Oi' })
  assert.equal(r.decisao, 'recusar'); assert.match(r.motivo, /a quem enviar/)
  assert.equal(cls({ tipo: 'mensagem', para: 'Beltrana', texto: 'Oi' }).decisao, 'recusar')   // é de outro projeto
  assert.equal(A.classificar({ tipo: 'qualquer' }, projeto, pessoas).decisao, 'recusar')
})

test('normalizar: no máximo 5 ações, limites de tamanho, tipo desconhecido ignorado', () => {
  const seis = Array.from({ length: 6 }, () => ({ tipo: 'pausar' }))
  const r = A.normalizarAcoes(seis)
  assert.equal(r.acoes.length, 5); assert.equal(r.ignoradas.length, 1)
  const q = A.normalizarAcoes([{ tipo: 'formatar_disco' }, { tipo: 'ordem', texto: 'x'.repeat(900), minutos: 99999 }, { tipo: 'ordem', texto: 'sem validade' }, 'lixo', null])
  assert.equal(q.acoes.length, 1); assert.equal(q.acoes[0].texto.length, 300); assert.equal(q.acoes[0].minutos, 720)
  assert.equal(q.ignoradas.length, 4)
  assert.ok(A.normalizarAcao({ tipo: 'mensagem', para: 'F', texto: 'y'.repeat(5000) }).texto.length <= A.LIM.mensagem)
  assert.equal(A.normalizarAcao({ tipo: 'fila', titulo: 't', mexeNoBanco: 'false' }).mexeNoBanco, true)   // na dúvida, mexe
})

test('executar fila: só pasta do gerente, fila pausada, limite de 10 por dia, sem duplicar, registra', async () => {
  const e = ambiente()
  const ctx = { ...e.opc, agora: new Date() }
  const r = await A.executar(norm(tarefa()), projeto, ctx)
  assert.equal(r.ok, true); assert.match(r.texto, /Pus na fila: T1/)
  assert.equal(e.tarefas[0].pasta, 'gerente-1')
  const dec = readFileSync(join(e.pastaGerente, 'decisoes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(dec[0].decisao, 'pôs na fila (chat)'); assert.equal(dec[0].projeto, 'teste')
  // a mesma tarefa de novo: não duplica
  const d = await A.executar(norm(tarefa()), projeto, ctx)
  assert.equal(d.ok, false); assert.match(d.texto, /já existe/)
  // só a pasta "principal" (não é do gerente): não põe
  e.est.pastas = ['Teste/principal']; e.tarefas.length = 0
  const p = await A.executar(norm(tarefa({ titulo: 'Outra tarefa diferente' })), projeto, ctx)
  assert.equal(p.ok, false); assert.match(p.texto, /pasta de trabalho livre/); assert.equal(e.tarefas.length, 0)
  // fila pausada
  e.est.pastas = ['Teste/gerente-1']; e.est.ativa = false
  const z = await A.executar(norm(tarefa({ titulo: 'Mais uma tarefa' })), projeto, ctx)
  assert.equal(z.ok, false); assert.match(z.texto, /pausada/)
  // limite do dia: 10 já postas
  e.est.ativa = true
  const e2 = ambiente()
  const linhas = Array.from({ length: 10 }, (_, i) => JSON.stringify({ quando: new Date().toISOString(), projeto: 'teste', decisao: i % 2 ? 'pôs na fila' : 'pôs na fila (chat)', motivo: 'm', item: `i${i}` })).join('\n') + '\n'
  writeFileSync(join(e2.pastaGerente, 'decisoes.jsonl'), linhas)
  const l = await A.executar(norm(tarefa()), projeto, { ...e2.opc, forcado: true })   // nem confirmado passa do limite
  assert.equal(l.ok, false); assert.match(l.texto, /limite do dia/); assert.equal(e2.tarefas.length, 0)
})

test('executar fila: arquivo do escopo que não existe não entra na fila e registra o motivo', async () => {
  const e = ambiente()
  const r = await A.executar(norm(tarefa({ escopo: ['src/nao_existe.js'] })), projeto, e.opc)
  assert.equal(r.ok, false)
  assert.match(r.texto, /arquivo que não existe: src\/nao_existe\.js/)
  assert.equal(e.tarefas.length, 0)
})

test('ordem tem validade e aparece; vencida some; o empurrador a enxerga', async () => {
  const e = ambiente()
  const agora = new Date('2026-12-18T13:00:00')
  const r = await A.executar(norm({ tipo: 'ordem', texto: 'toque o projeto sem parar', minutos: 120 }), projeto, { ...e.opc, agora })
  assert.equal(r.ok, true); assert.match(r.texto, /valendo até 15:00/)
  const ordens = O.lerOrdens(e.pasta)
  assert.equal(ordens.length, 1); assert.equal(ordens[0].projeto, 'teste')
  assert.equal(O.ordensValidas('teste', new Date('2026-12-18T14:59:00'), ordens).length, 1)
  assert.equal(O.ordensValidas('teste', new Date('2026-12-18T15:01:00'), ordens).length, 0)   // vencida
  assert.equal(O.ordensValidas('outro', agora, ordens).length, 0)
  assert.equal(E.ordemValida('teste', new Date('2026-12-18T14:00:00').getTime(), ordens), true)
  assert.equal(E.ordemValida('teste', new Date('2026-12-18T16:00:00').getTime(), ordens), false)
  assert.match(O.ordensHtml('teste', { pasta: e.pasta, agora }), /Valendo até 15:00: toque o projeto sem parar/)
  assert.equal(O.ordensHtml('teste', { pasta: e.pasta, agora: new Date('2026-12-18T16:00:00') }), '')
  assert.equal(chat.estadoDaConversa('teste', { pasta: e.pasta, agora }).ordens.length, 1)
  // validade máxima de 12 h
  const g = O.gravarOrdem({ projeto: 'teste', texto: 'longa', minutos: 5000 }, { pasta: e.pasta, agora })
  assert.equal(Date.parse(g.ate) - agora.getTime(), 720 * 60000)
})

test('responder: anota no CONTROLE.md com a marca do chat', async () => {
  writeFileSync(join(pastaProj, 'CONTROLE.md'), '## Esperando você\n- Qual a cor do botão?\n## Já decidido\n- Sem servidor novo.\n')
  const e = ambiente()
  const r = await A.executar(norm({ tipo: 'responder', pergunta: 'Qual a cor do botão?', resposta: 'Verde.', porque: 'segue o padrão' }), projeto, e.opc)
  assert.equal(r.ok, true)
  assert.match(readFileSync(join(pastaProj, 'CONTROLE.md'), 'utf8'), /\(decidido pelo gerente, pelo chat\): Qual a cor do botão\? → Verde\./)
})

/* ---- fluxo completo, com um Claude falso que devolve ações ---- */
const claudeCom = (obj) => async () => ({ ok: true, texto: JSON.stringify(obj), custoUSD: 0.01 })
const esperar = (r) => r.promessa

test('fluxo: resposta com plano, ações que agem, cartão e mensagem pronta, nesta ordem', async () => {
  const e = ambiente()
  const acoes = [tarefa(), tarefa({ titulo: 'Mexer no banco de dados', mexeNoBanco: true }), { tipo: 'mensagem', para: 'Fulana Souza', assunto: 'foto da equipe', texto: 'Oi! Pode mandar a foto da equipe?' }, { tipo: 'mensagem', para: 'Sicrana', texto: 'Oi' }, { tipo: 'inventada' }]
  const r = chat.enviarDoDono('teste', 'vou ficar fora, toque o projeto', { ...e.opc, executar: claudeCom({ resposta: 'Certo, vou tocar.', plano: 'Ponho o rodapé na fila.\nPreparo a mensagem.', acoes, resumo: null }) })
  await esperar(r)
  const m = chat.lerMensagens('teste', { pasta: e.pasta })
  assert.deepEqual(m.map((x) => x.tipo), ['dono', 'robo', 'aviso', 'aviso', 'cartao', 'aviso', 'cartao', 'aviso'])
  assert.match(m[1].texto, /Certo, vou tocar\.\n\nO que vou fazer:\nPonho o rodapé/)
  assert.equal(m[1].acoes.length, 5)
  assert.match(m[2].texto, /Ignorei/)
  assert.match(m[3].texto, /Pus na fila: T1/)
  const est = chat.estadoDaConversa('teste', { pasta: e.pasta })
  const cartoes = est.mensagens.filter((x) => x.tipo === 'cartao')
  assert.equal(cartoes.length, 2)
  assert.equal(cartoes.find((x) => x.cartao.acao.tipo === 'fila').cartao.estado, 'aguardando')
  assert.equal(cartoes.find((x) => x.cartao.acao.tipo === 'mensagem').cartao.estado, 'pronta')
  assert.ok(est.mensagens.some((x) => x.tipo === 'aviso' && /a quem devo enviar/.test(x.texto)))
  assert.ok(est.mensagens.some((x) => x.tipo === 'aviso' && /Ignorei/.test(x.texto)))
  assert.equal(e.tarefas.length, 1)
  assert.equal(readFileSync(join(e.pasta, 'mensagens.jsonl'), 'utf8').trim().split('\n').length, 1)
  const reg = readFileSync(join(e.pasta, 'registro.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.evento === 'acao')
  assert.deepEqual(reg.map((x) => x.decisao).sort(), ['agiu', 'agiu', 'cartao', 'ignorada', 'recusou'].sort())
  assert.ok(reg.every((x) => x.motivo))
  // HTML: botões do cartão, "Copiar" da mensagem pronta, tudo escapado
  const html = chat.painelChatHtml({ conversa: 'teste', nome: 'Teste', volta: '/p/teste' }, { pasta: e.pasta })
  assert.match(html, /name="decisao" value="confirmar">Confirmar<\/button>/)
  assert.match(html, /value="cancelar" class="sec">Cancelar/)
  assert.match(html, /class="copiar">Copiar/)
  assert.match(html, /Mensagem pronta para Fulana Souza/)
})

test('"sim" digitado nunca confirma um cartão; o botão confirma uma vez só', async () => {
  const e = ambiente()
  await esperar(chat.enviarDoDono('teste', 'põe a tarefa do banco', { ...e.opc, executar: claudeCom({ resposta: 'Preciso de confirmação.', acoes: [tarefa({ titulo: 'Ajustar o banco', mexeNoBanco: true })] }) }))
  const id = Object.keys(chat.lerCartoes(e.pasta))[0]
  assert.equal(chat.lerCartoes(e.pasta)[id].estado, 'aguardando')
  for (const t of ['sim', 'confirmo', 'Confirmar', 'pode fazer']) {
    // mesmo que o Claude (enganado) tente confirmar com texto, nada muda no cartão
    await esperar(chat.enviarDoDono('teste', t, { ...e.opc, executar: claudeCom({ resposta: 'Ok, feito!', acoes: [] }) }))
  }
  assert.equal(chat.lerCartoes(e.pasta)[id].estado, 'aguardando')
  assert.equal(e.tarefas.length, 0)
  // o botão
  const r1 = await A.decidirCartao('teste', id, 'confirmar', e.opc)
  assert.equal(r1.ok, true); assert.equal(e.tarefas.length, 1)
  const r2 = await A.decidirCartao('teste', id, 'confirmar', e.opc)
  assert.equal(r2.ok, false); assert.match(r2.motivo, /já foi decidido/)
  const r3 = await A.decidirCartao('teste', id, 'cancelar', e.opc)
  assert.equal(r3.ok, false)
  assert.equal(e.tarefas.length, 1)
  assert.equal(chat.lerCartoes(e.pasta)[id].estado, 'confirmado')
  const reg = readFileSync(join(e.pasta, 'registro.jsonl'), 'utf8')
  assert.match(reg, /confirmado pelo dono/)
  const dec = readFileSync(join(e.pastaGerente, 'decisoes.jsonl'), 'utf8')
  assert.match(dec, /confirmado pelo dono/)
  assert.equal((await A.decidirCartao('teste', 'naoexiste', 'confirmar', e.opc)).naoAchou, true)
  assert.equal((await A.decidirCartao('teste', id, 'talvez', e.opc)).ok, false)
})

test('cartão cancelado não executa; cartão vencido (24 h) não executa; confirmar respeita a fila pausada', async () => {
  const e = ambiente()
  await esperar(chat.enviarDoDono('teste', 'a', { ...e.opc, executar: claudeCom({ resposta: 'ok', acoes: [tarefa({ titulo: 'Ajustar o banco', mexeNoBanco: true })] }) }))
  const id = Object.keys(chat.lerCartoes(e.pasta))[0]
  assert.equal((await A.decidirCartao('teste', id, 'cancelar', e.opc)).ok, true)
  assert.equal(chat.lerCartoes(e.pasta)[id].estado, 'cancelado'); assert.equal(e.tarefas.length, 0)
  const f = ambiente()
  await esperar(chat.enviarDoDono('teste', 'a', { ...f.opc, executar: claudeCom({ resposta: 'ok', acoes: [tarefa({ titulo: 'Ajustar o banco', mexeNoBanco: true })] }) }))
  const id2 = Object.keys(chat.lerCartoes(f.pasta))[0]
  const depois = new Date(Date.now() + 25 * 3600 * 1000)
  assert.equal(chat.estadoDaConversa('teste', { pasta: f.pasta, agora: depois }).mensagens.find((x) => x.cartao).cartao.estado, 'vencido')
  const v = await A.decidirCartao('teste', id2, 'confirmar', { ...f.opc, agora: depois })
  assert.equal(v.ok, false); assert.match(v.motivo, /vencido/); assert.equal(f.tarefas.length, 0)
  const g = ambiente()
  await esperar(chat.enviarDoDono('teste', 'a', { ...g.opc, executar: claudeCom({ resposta: 'ok', acoes: [tarefa({ titulo: 'Ajustar o banco', mexeNoBanco: true })] }) }))
  g.est.ativa = false
  const r = await A.decidirCartao('teste', Object.keys(chat.lerCartoes(g.pasta))[0], 'confirmar', g.opc)
  assert.equal(r.ok, false); assert.equal(g.tarefas.length, 0)
})

test('"pare" e "pode seguir" agem na hora, sem chamar o Claude', async () => {
  const e = ambiente()
  const naoChama = async () => { throw new Error('o Claude não podia ser chamado') }
  O.gravarOrdem({ projeto: 'teste', texto: 'tocar', minutos: 60 }, { pasta: e.pasta })
  await esperar(chat.enviarDoDono('teste', 'Pare!', { ...e.opc, executar: naoChama }))
  assert.ok(existsSync(join(e.pastaGerente, 'PAUSAR-teste')))
  assert.ok(existsSync(join(e.pastaEmpurrador, 'PAUSAR-teste')))
  assert.equal(O.ordensValidas('teste', new Date(), O.lerOrdens(e.pasta)).length, 0)   // a ordem foi encerrada
  assert.equal(E.empurradorPausado('teste', e.pastaEmpurrador), true)
  let m = chat.lerMensagens('teste', { pasta: e.pasta })
  assert.deepEqual(m.map((x) => x.tipo), ['dono', 'robo']); assert.match(m[1].texto, /Pausei/)
  assert.equal(chat.custoDoDia('teste', { pasta: e.pasta }), 0)
  await esperar(chat.enviarDoDono('teste', 'pode seguir', { ...e.opc, executar: naoChama }))
  assert.ok(!existsSync(join(e.pastaGerente, 'PAUSAR-teste')))
  assert.ok(!existsSync(join(e.pastaEmpurrador, 'PAUSAR-teste')))
  m = chat.lerMensagens('teste', { pasta: e.pasta })
  assert.match(m.at(-1).texto, /Religuei/)
  // na visão geral vale para os projetos com gerente
  await esperar(chat.enviarDoDono('geral', 'pausar', { ...e.opc, executar: naoChama }))
  assert.ok(existsSync(join(e.pastaGerente, 'PAUSAR-teste')))
  // frase maior NÃO é comando curto
  assert.equal(chat.reconhecerRapido('pare de usar azul no rodapé'), null)
  assert.equal(chat.reconhecerRapido('continua'), 'retomar')
})
