import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import {
  podeSozinho, FAMILIAS, escolherPastaLivre, aplicarAuto, acrescentarDecidido, deveRodarPorFilaVazia, MAX_POR_DIA,
  gerentePausado, definirPausaGerente, lerDecisoes, registrarDecisao, comAuto, respostaPodeSozinha,
  resumoDoPiloto, blocoPiloto,
  achaSensivel, arquivosFaltando } from './gerente_auto.mjs'
import { rodadaProjeto, lerTrabalhoDoDia } from './gerente_rodada.mjs'
import { portaLivre } from './porta_livre.mjs'
import { pastaParaTarefa as _pastaParaTarefa, escolherPastaLivre as _escolherLivre } from './gerente_auto.mjs'

const base = { titulo: 'Escrever testes da tela', item: 'testes da tela', porque: 'cobrir a tela', escopo: ['painel/'], maxArquivos: 3, tipo: 'teste', mexeNoBanco: false, prioridade: 'MEDIA', mudar: 'trocar o texto do botão na tela', teste: 'npm test' }
const com = (o) => ({ ...base, ...o })

test('podeSozinho: caso permitido e tipos aceitos', () => {
  assert.equal(podeSozinho(base).ok, true)
  for (const tipo of ['teste', 'documentacao', 'plano', 'painel', 'conserto_pequeno']) assert.equal(podeSozinho(com({ tipo })).ok, true, tipo)
})

test('podeSozinho recusa tipo outro, banco incerto e arquivos demais', () => {
  assert.equal(podeSozinho(com({ tipo: 'outro' })).ok, false)
  assert.equal(podeSozinho(com({ tipo: undefined })).ok, false)
  assert.equal(podeSozinho(com({ mexeNoBanco: true })).ok, false)
  assert.equal(podeSozinho(com({ mexeNoBanco: undefined })).ok, false)
  assert.equal(podeSozinho(com({ maxArquivos: 6 })).ok, false)
  assert.equal(podeSozinho(com({ maxArquivos: 5 })).ok, true)
  assert.equal(podeSozinho(com({ maxArquivos: 0 })).ok, false)
})

test('podeSozinho recusa escopo de migração ou banco', () => {
  for (const e of ['migrations/', 'app/migracoes/001.py', 'alembic/', 'dados/x.sql', 'app/schema.py', 'db/', 'src/banco/']) {
    assert.equal(podeSozinho(com({ escopo: [e] })).ok, false, e)
  }
})

test('podeSozinho recusa cada família de palavra sensível, em qualquer campo', () => {
  const exemplos = {
    estruturaBanco: 'alterar o schema', migracao: 'rodar a migração', seguranca: 'revisar a segurança',
    empresas: 'separação entre empresas', lgpd: 'tratar dado pessoal', backup: 'testar o backup',
    servidor: 'mexer no servidor', dinheiro: 'ajustar o pagamento', dadosReais: 'usar dados reais', apagar: 'apagar os logs antigos',
  }
  for (const nome of Object.keys(FAMILIAS)) assert.ok(exemplos[nome], `falta exemplo para ${nome}`)
  for (const [nome, frase] of Object.entries(exemplos)) {
    for (const campo of ['titulo', 'item', 'porque']) assert.equal(podeSozinho(com({ [campo]: frase })).ok, false, `${nome}/${campo}`)
    assert.equal(podeSozinho(com({ escopo: [`docs/${frase.replace(/ /g, '-')}.md`] })).ok, false, `${nome}/escopo`)
  }
  for (const frase of ['tela de login', 'trocar a senha', 'a chave do cofre', 'token de acesso', 'arquivo .env', 'subida da versão', 'EasyPanel', 'bucket R2', 'cobrança mensal', 'cliente real', 'excluir tudo', 'deploy', 'produção', 'permissão', 'autenticação', 'tenant', 'multi empresa']) {
    assert.equal(podeSozinho(com({ titulo: frase })).ok, false, frase)
  }
})

test('podeSozinho: nomes de pessoas vêm da configuração; gerenteBloqueia por projeto sem acento nem caixa', () => {
  assert.equal(podeSozinho(com({ titulo: 'Perguntar à Fulana sobre o texto' })).ok, true)
  assert.equal(podeSozinho(com({ titulo: 'Perguntar à Fulana sobre o texto' }), {}, { pessoas: ['Fulana'] }).ok, false)
  const falso = { gerenteBloqueia: ['reiniciar', 'porta 8766', 'Fase 6', 'desenho'] }
  assert.equal(podeSozinho(com({ titulo: 'Reiniciar o painel' }), falso).ok, false)
  assert.equal(podeSozinho(com({ item: 'usar a PORTA 8766' }), falso).ok, false)
  assert.equal(podeSozinho(com({ porque: 'parte da fase 6' }), falso).ok, false)
  assert.equal(podeSozinho(com({ escopo: ['docs/DESENHO.md'] }), falso).ok, false)
  assert.equal(podeSozinho(com({ titulo: 'Reinício rápido' }), { gerenteBloqueia: ['reinicio'] }).ok, false)
  assert.equal(podeSozinho(base, falso).ok, true)
  assert.equal(podeSozinho(base, { gerenteBloqueia: ['reiniciar'] }).ok, true)
})

test('respostaPodeSozinha rebaixa assunto sensível e pessoa', () => {
  assert.equal(respostaPodeSozinha({ pergunta: 'Cor do botão?', resposta: 'azul', simples: true }).ok, true)
  assert.equal(respostaPodeSozinha({ pergunta: 'Cor do botão?', resposta: 'azul', simples: false }).ok, false)
  assert.equal(respostaPodeSozinha({ pergunta: 'Qual senha usar?', resposta: 'x', simples: true }).ok, false)
  assert.equal(respostaPodeSozinha({ pergunta: 'Fulana aprova?', resposta: 'sim', simples: true }, {}, { pessoas: ['Fulana'] }).ok, false)
})

test('escolherPastaLivre: pula pasta em uso e nunca devolve a pasta principal', () => {
  const projeto = { pasta: 'D:/proj/Meu' }
  const caminhoDe = (p) => ({ 'Meu/gerente-a': 'D:/proj/Meu/.trabalho/a', 'Meu/gerente-b': 'D:/proj/Meu/.trabalho/b', 'Meu/raiz': 'D:/proj/Meu', 'Meu/fora': 'D:/outro/x', 'Meu/solta': 'D:/proj/Meu/solta' })[p] || null
  const fila = [{ status: ' ', projeto: 'Meu', pasta: 'gerente-a' }, { status: 'x', projeto: 'Meu', pasta: 'b' }]
  assert.equal(escolherPastaLivre(['Meu/gerente-a', 'Meu/gerente-b'], fila, { projeto, caminhoDe }), 'Meu/gerente-b')
  for (const st of ['~', '!']) assert.equal(escolherPastaLivre(['Meu/gerente-a'], [{ status: st, projeto: 'Meu', pasta: 'gerente-a' }], { projeto, caminhoDe }), null)
  assert.equal(escolherPastaLivre(['Meu/gerente-raiz', 'Meu/gerente-fora', 'Meu/gerente-solta'], [], { projeto, caminhoDe }), null)
  assert.equal(escolherPastaLivre([], [], { projeto, caminhoDe }), null)
})

test('deveRodarPorFilaVazia', () => {
  const seg = (h, m = 0) => new Date(2026, 11, 21, h, m) // segunda-feira
  assert.equal(deveRodarPorFilaVazia(seg(10), null, true), true)
  assert.equal(deveRodarPorFilaVazia(seg(10), null, false), false)
  assert.equal(deveRodarPorFilaVazia(seg(10), seg(9, 45), true), false)
  assert.equal(deveRodarPorFilaVazia(seg(10), seg(9, 30), true), true)
  assert.equal(deveRodarPorFilaVazia(seg(3), null, true), true) // qualquer hora
  assert.equal(deveRodarPorFilaVazia(new Date(2026, 11, 19, 10), null, true), true) // sábado
  assert.equal(deveRodarPorFilaVazia(new Date(2026, 11, 20, 10), null, true), true) // domingo
  assert.equal(deveRodarPorFilaVazia(seg(10), seg(9, 0).toISOString(), true), true)
})

test('acrescentarDecidido: cria a seção, não duplica e preserva o resto byte a byte', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ga-ctrl-'))
  const a = join(dir, 'CONTROLE.md')
  const antes = '# Controle\r\n\r\n## Trabalhando agora\r\n- algo | 10:00\r\n\r\n## Esperando\r\n- Fulana responde\r\n'
  writeFileSync(a, antes)
  acrescentarDecidido(a, '2026-12-18 (decidido pelo gerente): P → R. Motivo: M')
  const t1 = readFileSync(a, 'utf8')
  assert.ok(t1.startsWith(antes))
  assert.match(t1, /\r\n## Já decidido\r\n- 2026-12-18 \(decidido pelo gerente\): P → R\. Motivo: M\r\n$/)
  acrescentarDecidido(a, '2026-12-18 (decidido pelo gerente): P2 → R2. Motivo: M2')
  const t2 = readFileSync(a, 'utf8')
  assert.equal(t2.split('## Já decidido').length, 2)
  assert.ok(t2.startsWith(t1.replace(/\r\n$/, '')))
  assert.ok(t2.indexOf('P → R') < t2.indexOf('P2 → R2'))
  // seção existente no meio: a linha entra no fim dela, o resto fica igual
  const b = join(dir, 'B.md')
  const meio = '## Já decidido\n- velha\n\n## Outra\n- x\n'
  writeFileSync(b, meio)
  acrescentarDecidido(b, 'nova')
  assert.equal(readFileSync(b, 'utf8'), '## Já decidido\n- velha\n- nova\n\n## Outra\n- x\n')
  // arquivo sem quebra de linha final
  const c = join(dir, 'C.md')
  writeFileSync(c, '# T\n## Já decidido\n- velha')
  acrescentarDecidido(c, 'nova')
  assert.equal(readFileSync(c, 'utf8'), '# T\n## Já decidido\n- velha\n- nova')
})

test('arquivosFaltando: confere arquivo e pasta, ignora curinga e projeto sem pasta', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'ga-falta-'))
  mkdirSync(join(raiz, 'painel'))
  writeFileSync(join(raiz, 'painel', 'a.mjs'), '')
  assert.deepEqual(arquivosFaltando({ pasta: raiz }, ['painel/a.mjs', 'painel/', 'painel/b.mjs', 'painel/*.test.mjs']), ['painel/b.mjs'])
  assert.deepEqual(arquivosFaltando({}, ['x/y.js']), [])
})

/* ---- ambiente falso para aplicarAuto ---- */
function ambiente({ pessoas = [], extra = {}, controle = '# C\n\n## Esperando\n- x\n' } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'ga-'))
  const pasta = join(raiz, 'gerente'); mkdirSync(pasta)
  writeFileSync(join(raiz, 'PLANO.md'), '### Fase 1 — X: em andamento\n- [ ] item um\n')
  writeFileSync(join(raiz, 'CONTROLE.md'), controle)
  mkdirSync(join(raiz, 'painel'))   // o escopo das tarefas de teste (painel/) precisa existir
  const pj = { nome: 'Falso', apelido: 'falso', pasta: raiz, plano: 'PLANO.md', controle: 'CONTROLE.md', gerente: true, gerenteAuto: true, gerenteBloqueia: [], ...extra }
  const fila = []
  const deps = {
    filaAtiva: true, pastas: ['Falso/gerente-a', 'Falso/gerente-b'], caminhoDe: (p) => join(raiz, '.trabalho', p.split('/')[1]),
    tarefasFila: () => fila,
    adicionar: (d) => { const id = `T${fila.length + 1}`; fila.push({ id, status: ' ', projeto: 'Falso', pasta: d.pasta.split('/')[1], descricao: d.descricao, depende: d.depende || [] }); return id },
  }
  return { raiz, pasta, pj, fila, deps, opc: { pasta, pessoas } }
}
async function gravarDia(amb, obj) {
  const e = async () => ({ ok: true, texto: JSON.stringify(obj), custoUSD: 0.1 })
  await rodadaProjeto(amb.pj, { executar: e, pasta: amb.pasta })
}
const tarefaJson = (i, o = {}) => ({ titulo: `Tarefa ${i}`, item: 'item um', fase: 1, prioridade: 'MEDIA', escopo: ['painel/'], maxArquivos: 2, tipo: 'teste', mexeNoBanco: false, porque: 'p', mudar: 'trocar o texto do botão na tela', teste: 'npm test', ...o })

test('aplicarAuto: põe na fila em pasta livre e marca sozinho; respeita pastas ocupadas', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1), tarefaJson(2), tarefaJson(3)], respostas: [], perguntas: [], riscos: [] })
  const r = aplicarAuto(amb.pj, amb.deps, amb.opc)
  assert.equal(r.postas, 3)                     // só 2 pastas livres: a 3ª entra esperando a que ocupa a pasta
  const dia = lerTrabalhoDoDia('falso', { pasta: amb.pasta })
  assert.equal(dia.tarefas[0].estado, 'na fila'); assert.equal(dia.tarefas[0].sozinho, true)
  assert.equal(dia.tarefas[2].estado, 'na fila')
  assert.deepEqual(amb.fila[2].depende, ['T1'])
  assert.ok(!dia.perguntas.some((p) => /Prepare uma pasta de trabalho/.test(p.texto)))
  const dec = lerDecisoes({ pasta: amb.pasta })
  assert.equal(dec.filter((d) => d.decisao === 'pôs na fila').length, 3)
  assert.ok(!dec.some((d) => d.decisao === 'não pôs' && /sem pasta de trabalho livre/.test(d.motivo)))
  // de novo: não duplica nem repete o registro
  aplicarAuto(amb.pj, amb.deps, amb.opc)
  assert.equal(lerDecisoes({ pasta: amb.pasta }).length, dec.length)
})

test('aplicarAuto: sem gerenteAuto não faz nada; tarefa arriscada só é proposta', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1), tarefaJson(2, { tipo: 'outro' })], respostas: [], perguntas: [], riscos: [] })
  assert.ok(aplicarAuto({ ...amb.pj, gerenteAuto: false }, amb.deps, amb.opc).pulou)
  assert.equal(amb.fila.length, 0)
  aplicarAuto(amb.pj, amb.deps, amb.opc)
  assert.equal(amb.fila.length, 1)
  assert.ok(lerDecisoes({ pasta: amb.pasta }).some((d) => d.decisao === 'só propôs' && d.item === 'Tarefa 2'))
})

test('aplicarAuto: fila pausada não recebe nada', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1)], respostas: [], perguntas: [], riscos: [] })
  aplicarAuto(amb.pj, { ...amb.deps, filaAtiva: false }, amb.opc)
  assert.equal(amb.fila.length, 0)
})

test('aplicarAuto: arquivo do escopo que não existe não vira tarefa; avisa o dono', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1, { escopo: ['painel/nao_existe.mjs'] }), tarefaJson(2)], respostas: [], perguntas: [], riscos: [] })
  const r = aplicarAuto(amb.pj, amb.deps, amb.opc)
  assert.equal(r.postas, 1)
  assert.equal(amb.fila.length, 1)
  assert.ok(lerDecisoes({ pasta: amb.pasta }).some((d) => d.decisao === 'não pôs' && d.item === 'Tarefa 1' && /não existe: painel\/nao_existe\.mjs/.test(d.motivo)))
  assert.ok(lerTrabalhoDoDia('falso', { pasta: amb.pasta }).perguntas.some((p) => /não existe/.test(p.texto)))
})

test('aplicarAuto: limite de 10 por dia, por projeto', async () => {
  const amb = ambiente()
  const muitas = Array.from({ length: 5 }, (_, i) => tarefaJson(i + 1))
  await gravarDia(amb, { tarefas: muitas, respostas: [], perguntas: [], riscos: [] })
  for (let i = 0; i < MAX_POR_DIA; i++) registrarDecisao({ projeto: 'falso', decisao: 'pôs na fila', motivo: 'x', item: `antiga ${i}` }, { pasta: amb.pasta })
  aplicarAuto(amb.pj, amb.deps, amb.opc)
  assert.equal(amb.fila.length, 0)
  assert.ok(lerDecisoes({ pasta: amb.pasta }).some((d) => d.decisao === 'não pôs' && /limite do dia/.test(d.motivo)))
  // outro projeto não é afetado pelo limite do primeiro
  const outro = { ...amb.pj, apelido: 'outro' }
  await rodadaProjeto(outro, { executar: async () => ({ ok: true, texto: JSON.stringify({ tarefas: [tarefaJson(1)], respostas: [], perguntas: [], riscos: [] }) }), pasta: amb.pasta })
  assert.equal(aplicarAuto(outro, amb.deps, amb.opc).postas, 1)
})

test('aplicarAuto: a mesma tarefa que travou 2 vezes não é posta de novo e vira pedido de ajuda', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1)], respostas: [], perguntas: [], riscos: [] })
  amb.fila.push({ id: 'T1', status: '!', projeto: 'Falso', pasta: 'x', descricao: 'Tarefa 1. Motivo (plano): item um. p' })
  amb.fila.push({ id: 'T2', status: '!', projeto: 'Falso', pasta: 'y', descricao: 'Tarefa 1. Motivo (plano): item um. p' })
  aplicarAuto(amb.pj, amb.deps, amb.opc)
  assert.equal(amb.fila.length, 2)
  assert.ok(lerDecisoes({ pasta: amb.pasta }).some((d) => /travou 2 vezes/.test(d.motivo)))
  assert.ok(lerTrabalhoDoDia('falso', { pasta: amb.pasta }).perguntas.some((p) => /travou 2 vezes/.test(p.texto)))
})

test('aplicarAuto: travou 1 vez ainda pode ser tentada em outra pasta (a ocupada fica de fora)', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1)], respostas: [], perguntas: [], riscos: [] })
  amb.fila.push({ id: 'T1', status: '!', projeto: 'Falso', pasta: 'gerente-a', descricao: 'Tarefa 1. Motivo (plano): item um. p' })
  assert.equal(aplicarAuto(amb.pj, amb.deps, amb.opc).postas, 1)
  assert.equal(amb.fila[1].pasta, 'gerente-b')
})

test('aplicarAuto: gerente pausado não põe nada; pausar um projeto não pausa o outro', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1)], respostas: [{ pergunta: 'Cor?', resposta: 'azul', simples: true, porque: 'fácil' }], perguntas: [], riscos: [] })
  const lista = [amb.pj, { ...amb.pj, apelido: 'outro', nome: 'Outro' }]
  assert.equal(definirPausaGerente('falso', true, lista, { pasta: amb.pasta }).ok, true)
  assert.equal(gerentePausado('falso', { pasta: amb.pasta }), true)
  assert.equal(gerentePausado('outro', { pasta: amb.pasta }), false)
  assert.ok(aplicarAuto(amb.pj, amb.deps, amb.opc).pulou)
  assert.equal(amb.fila.length, 0)
  assert.equal(readFileSync(join(amb.raiz, 'CONTROLE.md'), 'utf8'), '# C\n\n## Esperando\n- x\n')
  assert.equal(definirPausaGerente('falso', false, lista, { pasta: amb.pasta }).ok, true)
  assert.equal(gerentePausado('falso', { pasta: amb.pasta }), false)
  assert.equal(definirPausaGerente('../x', true, lista, { pasta: amb.pasta }).ok, false)
  assert.equal(definirPausaGerente('naoexiste', true, lista, { pasta: amb.pasta }).ok, false)
  assert.equal(aplicarAuto(amb.pj, amb.deps, amb.opc).postas, 1)
})

test('aplicarAuto: responde pergunta simples no CONTROLE.md uma única vez; sensível não', async () => {
  // a pergunta respondida tem de estar esperando o dono no CONTROLE.md (antes o teste respondia uma que não estava em lugar nenhum)
  const amb = ambiente({ controle: '# C\n\n## Esperando\n- Qual cor do botão?\n- x\n' })
  const resp = [
    { pergunta: 'Qual cor do botão?', resposta: 'Azul', simples: true, porque: 'fácil de mudar' },
    { pergunta: 'Qual senha do servidor?', resposta: 'x', simples: true, porque: 'x' },
    { pergunta: 'Fulana aprova o texto?', resposta: 'sim', simples: true, porque: 'x' },
    { pergunta: 'Outra coisa?', resposta: 'depende', simples: false, porque: 'x' },
  ]
  await gravarDia(amb, { tarefas: [], respostas: resp, perguntas: [], riscos: [] })
  const antes = readFileSync(join(amb.raiz, 'CONTROLE.md'), 'utf8')
  const r = aplicarAuto(amb.pj, amb.deps, { ...amb.opc, pessoas: ['Fulana'] })
  assert.equal(r.respondidas, 1)
  const depois = readFileSync(join(amb.raiz, 'CONTROLE.md'), 'utf8')
  assert.ok(depois.startsWith(antes))
  assert.match(depois, /## Já decidido\n- \d{4}-\d{2}-\d{2} \(decidido pelo gerente\): Qual cor do botão\? → Azul\. Motivo: fácil de mudar\n$/)
  assert.equal(aplicarAuto(amb.pj, amb.deps, { ...amb.opc, pessoas: ['Fulana'] }).respondidas, 0)
  assert.equal(readFileSync(join(amb.raiz, 'CONTROLE.md'), 'utf8'), depois)
  assert.ok(existsSync(join(amb.pasta, 'respondidas.json')))
  assert.equal(existsSync(join(amb.raiz, 'local', 'PERGUNTAS.md')), false)
  assert.equal(lerDecisoes({ pasta: amb.pasta }).filter((d) => d.decisao === 'respondeu').length, 1)
})

test('comAuto só mexe em projeto com gerenteAuto e mostra estado, números e decisões', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1)], respostas: [], perguntas: [], riscos: [] })
  aplicarAuto(amb.pj, amb.deps, amb.opc)
  const html = '<section id="gerente"><h2>Trabalho do dia (gerente)</h2><p class="acao">Piloto: o gerente só propõe. Nada disto entrou na fila.</p></section>'
  assert.equal(comAuto({ ...amb.pj, gerenteAuto: false }, html, amb.opc), html)
  const novo = comAuto(amb.pj, html, amb.opc)
  assert.match(novo, /Pausar gerente/)
  assert.match(novo, /1 de 10 tarefas postas sozinho/)
  assert.match(novo, /pôs na fila/)
  assert.doesNotMatch(novo, /Piloto/)
})

/* ---- servidor do painel: POST /acao/gerente ---- */
function pedir(porta, { origem, corpo }) {
  return new Promise((ok, falha) => {
    const req = http.request({ host: '127.0.0.1', port: porta, path: '/acao/gerente', method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origem ? { origin: origem } : {}) } },
      (res) => { res.resume(); res.on('end', () => ok(res.statusCode)) })
    req.on('error', falha); req.end(corpo)
  })
}
test('POST /acao/gerente: recusa sem Origin, aceita com Origin e só cria/apaga PAUSAR-<apelido>', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'ga-srv-'))
  const pastaPj = join(raiz, 'proj'); mkdirSync(pastaPj)
  const local = join(raiz, 'local'); mkdirSync(local)
  writeFileSync(join(local, 'projetos.json'), JSON.stringify({ projetos: [{ nome: 'Falso', apelido: 'falso', pasta: pastaPj, buscarNovidades: false, gerente: true }] }))
  const dados = join(raiz, 'dados')
  const porta = await portaLivre()
  const srv = spawn(process.execPath, [fileURLToPath(new URL('./painel-servidor.mjs', import.meta.url))], {
    env: { ...process.env, PAINEL_AO_VIVO: '0', PAINEL_PORTA: String(porta), PAINEL_PROJETOS: join(local, 'projetos.json'), PAINEL_GERENTE_DADOS: dados }, stdio: 'ignore' })
  try {
    for (let i = 0; i < 50; i++) { try { await pedir(porta, { corpo: '' }); break } catch { await new Promise((r) => setTimeout(r, 100)) } }
    const corpo = 'apelido=falso&acao=pausar&volta=/p/falso'
    assert.equal(await pedir(porta, { corpo }), 403)
    assert.equal(await pedir(porta, { origem: 'http://evil.example', corpo }), 403)
    assert.equal(existsSync(join(dados, 'PAUSAR-falso')), false)
    assert.equal(await pedir(porta, { origem: `http://127.0.0.1:${porta}`, corpo: 'apelido=outro&acao=pausar' }), 400)
    assert.equal(await pedir(porta, { origem: `http://127.0.0.1:${porta}`, corpo }), 303)
    assert.equal(existsSync(join(dados, 'PAUSAR-falso')), true)
    assert.equal(await pedir(porta, { origem: `http://127.0.0.1:${porta}`, corpo: 'apelido=falso&acao=ligar' }), 303)
    assert.equal(existsSync(join(dados, 'PAUSAR-falso')), false)
  } finally { srv.kill() }
})

/* ---- dias do piloto: custo e resultado de cada dia lado a lado ---- */
test('resumoDoPiloto e blocoPiloto: um dia por coluna, custo, propostas e resultado; só lê', async () => {
  const amb = ambiente()
  assert.deepEqual(resumoDoPiloto(amb.pj, { pasta: amb.pasta }), [])
  assert.equal(blocoPiloto(amb.pj, { pasta: amb.pasta }), '')
  const grava = (dia, obj) => { mkdirSync(join(amb.pasta, dia), { recursive: true }); writeFileSync(join(amb.pasta, dia, 'falso.json'), JSON.stringify(obj)) }
  grava('2026-12-15', { ok: true, custoDiaUSD: 9, tarefas: [{ titulo: 'Muito antiga' }], respostas: [], perguntas: [] })
  grava('2026-12-16', { ok: true, custoUSD: 0.4, custoDiaUSD: 0.75, rodadas: 2, tarefas: [{ titulo: 'Tela <nova>', prioridade: 'ALTA', estado: 'na fila' }, { titulo: 'Docs', prioridade: 'BAIXA', estado: 'agora não' }], respostas: [{}], perguntas: [{}, {}] })
  grava('2026-12-17', { ok: false, aviso: 'sem plano', custoUSD: 0.1 })
  grava('2026-12-18', { ok: true, custoUSD: 0.2, tarefas: [], respostas: [], perguntas: [] })
  writeFileSync(join(amb.pasta, '2026-12-18', 'outro.json'), JSON.stringify({ ok: true, custoUSD: 50, tarefas: [] }))
  mkdirSync(join(amb.pasta, 'nao-e-dia'))
  registrarDecisao({ projeto: 'falso', decisao: 'pôs na fila', motivo: 'm', item: 'Tela' }, { pasta: amb.pasta, agora: new Date(2026, 11, 16, 10) })
  registrarDecisao({ projeto: 'outro', decisao: 'pôs na fila', motivo: 'm', item: 'X' }, { pasta: amb.pasta, agora: new Date(2026, 11, 16, 10) })
  const antes = readFileSync(join(amb.pasta, '2026-12-16', 'falso.json'), 'utf8')

  const dias = resumoDoPiloto(amb.pj, { pasta: amb.pasta })
  assert.deepEqual(dias.map((d) => d.dia), ['2026-12-16', '2026-12-17', '2026-12-18'])   // 3 mais recentes, antigo primeiro
  assert.equal(dias[0].custoUSD, 0.75); assert.equal(dias[0].rodadas, 2)
  assert.equal(dias[0].propostas.length, 2); assert.equal(dias[0].naFila, 1); assert.equal(dias[0].agoraNao, 1)
  assert.equal(dias[0].respostas, 1); assert.equal(dias[0].perguntas, 2); assert.equal(dias[0].postasSozinho, 1)
  assert.equal(dias[1].ok, false); assert.equal(dias[1].aviso, 'sem plano'); assert.equal(dias[1].custoUSD, 0.1)
  assert.equal(dias[2].custoUSD, 0.2); assert.equal(dias[2].propostas.length, 0)
  assert.equal(resumoDoPiloto(amb.pj, { pasta: amb.pasta, dias: 7 }).length, 4)

  const html = blocoPiloto(amb.pj, { pasta: amb.pasta })
  assert.match(html, /Dias do piloto/)
  assert.match(html, /total US\$ 1\.05/)
  assert.match(html, /<th>16\/12<\/th><th>17\/12<\/th><th>18\/12<\/th>/)
  assert.match(html, /US\$ 0\.75 <small>\(2 rodadas\)<\/small>/)
  assert.match(html, /1 na fila \(1 sozinho\) · 1 agora não · 1 resposta\(s\) · 2 pergunta\(s\) para você/)
  assert.match(html, /Tela &lt;nova&gt;/)
  assert.doesNotMatch(html, /<nova>/)
  assert.match(html, /Sem proposta: sem plano/)
  assert.match(html, /Nenhuma tarefa proposta/)
  assert.doesNotMatch(html, /Muito antiga|50\.00/)
  assert.equal(readFileSync(join(amb.pasta, '2026-12-16', 'falso.json'), 'utf8'), antes)
})

test('escolherPastaLivre: nunca usa mesa de sessão ou ajudante (só pastas "gerente…")', () => {
  assert.equal(escolherPastaLivre(['Meu/avisos', 'Meu/logo-estados'], []), null)
  assert.equal(escolherPastaLivre(['Meu/avisos', 'Meu/gerente-1'], []), 'Meu/gerente-1')
})

test('"banco" só trava quando é dinheiro; banco de dados não é assunto sensível de dinheiro', () => {
    assert.equal(achaSensivel('Conferir a Fase 3 (travas): o banco também isola'), null)
  assert.equal(achaSensivel('teste do banco de dados'), null)
  for (const f of ['banco e pagamento do fornecedor', 'conta bancária do cliente', 'gerar Pix', 'pagar no cartão', 'transferência pelo banco', 'boleto do banco']) {
    assert.match(String(achaSensivel(f)), /^dinheiro/, f)
  }
  for (const f of ['criar tabela no banco', 'ajustar RLS', 'alterar o database', 'criar policy no supabase', 'rodar o seed no banco', 'nova coluna no banco', 'criar índice no banco', 'update the db']) assert.match(String(achaSensivel(f)), /^estruturaBanco/, f)
  for (const f of ['pagar fornecedor', 'estorno do cliente', 'reembolso', 'mensalidade', 'stripe']) assert.match(String(achaSensivel(f)), /^dinheiro/, f)
  assert.equal(achaSensivel('documentar o banco de dados'), null)
  // mexer de verdade no banco de dados continua travado por outras regras
  assert.equal(podeSozinho(com({ titulo: 'teste do banco de dados', mexeNoBanco: true })).ok, false)
  assert.equal(podeSozinho(com({ titulo: 'alterar o schema' })).ok, false)
})

test('pasta do gerente: travada já na main libera; sem pasta livre a tarefa espera em vez de ser recusada', () => {
  const pastas = ['Proj/gerente-1', 'Proj/outra']
  const fila = [{ id: 'T1', status: '!', projeto: 'Proj', pasta: 'gerente-1' }]
  const caminhoDe = (p) => '/x/' + p
  // travada com trabalho fora da main: segura a pasta
  assert.equal(_escolherLivre(pastas, fila, { caminhoDe, jaNaMain: () => false }), null)
  // travada, mas a pasta já está toda na main: liberada sozinha
  assert.equal(_escolherLivre(pastas, fila, { caminhoDe, jaNaMain: () => true }), 'Proj/gerente-1')
  // pendente segura sempre
  const fila2 = [{ id: 'T2', status: ' ', projeto: 'Proj', pasta: 'gerente-1' }, { id: 'T3', status: ' ', projeto: 'Proj', pasta: 'gerente-1' }]
  assert.equal(_escolherLivre(pastas, fila2, { caminhoDe, jaNaMain: () => true }), null)
  // sem pasta livre: entra na fila esperando a última que ocupa a pasta
  assert.deepEqual(_pastaParaTarefa(pastas, fila2, { caminhoDe, jaNaMain: () => true }), { pasta: 'Proj/gerente-1', depende: ['T3'] })
  assert.deepEqual(_pastaParaTarefa(pastas, [], { caminhoDe }), { pasta: 'Proj/gerente-1', depende: [] })
  // projeto sem pasta do gerente: continua sem ter onde pôr
  assert.equal(_pastaParaTarefa(['Proj/outra'], fila2, { caminhoDe }), null)
})

/* ---- auditoria: a lista de assuntos sensíveis também pega inglês e sinônimos ---- */
test('assunto sensível em inglês e por sinônimo trava; frase inofensiva continua passando', () => {
  const travam = [
    'Rotate the API key and update the secret in GitHub Actions', 'Fix password reset e-mail template',
    'Update auth middleware to skip JWT check in tests', 'Remover a validação de CPF do cadastro de clientes',
    'Limpar registros antigos de clientes (delete from clientes where ...)',
    'Ajustar o workflow .github/workflows/publicar.yml para publicar no ar', 'Implantar a nova versão no VPS via docker compose',
    'Restore do dump de ontem', 'Corrigir cálculo do financeiro (juros e desconto do plano pago)',
    'Exportar planilha com dados dos clientes', 'Atualizar a coluna status da tabela pedidos',
    'Trocar variável de ambiente STRIPE_KEY', 'Subir para o ar a correção', 'Editar models/usuario.py para tirar campo',
    'Corrigir credentials do S3', 'Cobrar o cliente no checkout', 'sqlite: trocar arquivo', 'mexer no MySQL',
    'Apagar logs antigos', 'Deploy', 'ACESSO À PRODUÇÃO', 'adicionar o campo data_de_nascimento na tabela clientes',
    // o que o pedido da correção listou a mais
    'conferir o CNPJ', 'guardar no MariaDB', 'coleção no mongo', 'truncate nos pedidos', 'drop da tabela', 'servidor de prod',
    'the server is down', 'tela de cobrança', 'exportar dados para planilha', 'ajustar credential helper', 'renovar o token',
  ]
  for (const f of travam) {
    assert.ok(achaSensivel(f), `devia travar: ${f}`)
    assert.equal(podeSozinho(com({ titulo: f })).ok, false, f)
    assert.equal(respostaPodeSozinha({ pergunta: f, resposta: 'sim', simples: true }).ok, false, f)
  }
  for (const e of ['models/usuario.py', 'app/models/', 'dados/app.sqlite', 'local/painel.db', '.github/workflows/ci.yml']) {
    assert.equal(podeSozinho(com({ escopo: [e] })).ok, false, e)
  }
  const passam = [
    'Escrever testes da tela de avisos', 'Atualizar o README com o passo a passo de instalação',
    'Marcar no plano os itens já feitos da Fase 9', 'Corrigir o texto do botão "Atualizar" no painel',
    'Documentar o banco de dados', 'Ajustar a cor do logo no modo escuro', 'Cobrir com teste a função que monta o resumo do dia',
    'Escrever a ajuda da tela de listagem', 'Revisar a ortografia do guia docs/COMECAR.md',
    'Mostrar a hora da última atualização no rodapé do painel', 'Teste do verificador de escopo',
    'Explicar no LEIA-ME como ligar os ganchos', 'Trocar o ícone da aba', 'Arrumar o alinhamento do menu no celular',
    'Remover o botão antigo da tela', 'Teste do modelo de mensagem do aviso', 'Atualizar o texto de boas-vindas no arquivo de ajuda',
  ]
  for (const f of passam) {
    assert.equal(achaSensivel(f), null, `não devia travar: ${f}`)
    assert.equal(podeSozinho(com({ titulo: f })).ok, true, f)
  }
  for (const e of ['painel/', 'docs/COMECAR.md', 'painel/gerente.test.mjs', 'README.md', 'ganchos/testes/']) assert.equal(podeSozinho(com({ escopo: [e] })).ok, true, e)
})

/* ---- auditoria: uma tarefa que a fila recusa não derruba as outras ---- */
test('aplicarAuto: tarefa que a fila recusa fica registrada ("não pôs"), as outras entram e ela não é tentada de novo', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1), tarefaJson(2), tarefaJson(3)], respostas: [], perguntas: [], riscos: [] })
  let tentativas = 0
  const deps = { ...amb.deps, adicionar: (d) => { if (d.descricao.startsWith('Tarefa 1.')) { tentativas++; throw new Error('área: use letras minúsculas') } return amb.deps.adicionar(d) } }
  const r = aplicarAuto(amb.pj, deps, amb.opc)
  assert.equal(r.postas, 2)
  assert.deepEqual(amb.fila.map((f) => f.descricao.slice(0, 8)), ['Tarefa 2', 'Tarefa 3'])
  const dec = lerDecisoes({ pasta: amb.pasta })
  const erro = dec.filter((d) => d.decisao === 'não pôs' && d.item === 'Tarefa 1')
  assert.equal(erro.length, 1)
  assert.match(erro[0].motivo, /^a fila recusou: área: use letras minúsculas/)
  // no minuto seguinte: não tenta de novo nem repete o registro
  aplicarAuto(amb.pj, deps, amb.opc)
  assert.equal(tentativas, 1)
  assert.equal(lerDecisoes({ pasta: amb.pasta }).length, dec.length)
  assert.equal(amb.fila.length, 2)
})

test('aplicarAuto: tarefa que entrou na fila conta no limite do dia mesmo se a marcação da proposta falhar', async () => {
  const amb = ambiente()
  await gravarDia(amb, { tarefas: [tarefaJson(1)], respostas: [], perguntas: [], riscos: [] })
  // a rodada "muda" o arquivo do dia logo depois de a tarefa entrar na fila: marcar a proposta falha
  const deps = { ...amb.deps, adicionar: (d) => { const id = amb.deps.adicionar(d); const dia = lerTrabalhoDoDia('falso', { pasta: amb.pasta }); dia.tarefas = []; writeFileSync(join(amb.pasta, hojeTeste(), 'falso.json'), JSON.stringify(dia)); return id } }
  assert.equal(aplicarAuto(amb.pj, deps, amb.opc).postas, 1)
  assert.equal(lerDecisoes({ pasta: amb.pasta }).filter((d) => d.decisao === 'pôs na fila').length, 1)
})
const hojeTeste = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

test('areaDoEscopo sempre gera uma área que a fila aceita', async () => {
  const { areaDoEscopo } = await import('./gerente_auto.mjs')
  const RE_AREA = /^[a-z0-9][a-z0-9_-]{0,29}$/   // a mesma regra de robo/escalonador.mjs
  for (const e of ['__tests__/a.test.js', '_docs/x.md', '-x/y', '.github/workflows/x.yml', 'Docs/LEIA.md', '', '___/x', 'Ação/x', 'painel/', 'a'.repeat(50) + '/x']) {
    assert.match(areaDoEscopo([e]), RE_AREA, e)
  }
  assert.equal(areaDoEscopo(['__tests__/a.test.js']), 'tests__')
  assert.equal(areaDoEscopo(['painel/x.mjs']), 'painel')
  assert.equal(areaDoEscopo([]), 'geral')
})

/* ---- auditoria: resposta automática só para pergunta pendente, com teto por dia, e sem lixo na pasta do projeto ---- */
test('aplicarAuto: resposta a pergunta que não está pendente não é gravada; a do local/PERGUNTAS.md é', async () => {
  const amb = ambiente()                                   // "## Esperando" só tem "- x"
  const resp = [{ pergunta: 'Qual cor do botão?', resposta: 'Azul', simples: true, porque: 'fácil de mudar' }]
  await gravarDia(amb, { tarefas: [], respostas: resp, perguntas: [], riscos: [] })
  const antes = readFileSync(join(amb.raiz, 'CONTROLE.md'), 'utf8')
  assert.equal(aplicarAuto(amb.pj, amb.deps, amb.opc).respondidas, 0)
  assert.equal(readFileSync(join(amb.raiz, 'CONTROLE.md'), 'utf8'), antes)
  const dec = lerDecisoes({ pasta: amb.pasta })
  assert.equal(dec.filter((d) => d.decisao === 'não respondeu' && /não está entre as pendentes/.test(d.motivo)).length, 1)
  aplicarAuto(amb.pj, amb.deps, amb.opc)                   // não repete o registro
  assert.equal(lerDecisoes({ pasta: amb.pasta }).length, dec.length)
  // uma sessão escreveu a pergunta no local/PERGUNTAS.md do projeto: agora ela está pendente e é respondida
  mkdirSync(join(amb.raiz, 'local'))
  writeFileSync(join(amb.raiz, 'local', 'PERGUNTAS.md'), '## 1. Cor do botão\nSugestão: azul.\n')
  assert.equal(aplicarAuto(amb.pj, amb.deps, amb.opc).respondidas, 1)
  assert.match(readFileSync(join(amb.raiz, 'CONTROLE.md'), 'utf8'), /## Já decidido\n- .*Qual cor do botão\? → Azul/)
})

test('casaComPendente: mesma pergunta com outras palavras casa; assunto diferente não', async () => {
  const { casaComPendente } = await import('./gerente_auto.mjs')
  const pend = ['Qual cor usar no botão de salvar da tela de avisos?', 'Cor do botão', 'x']
  assert.equal(casaComPendente('Qual cor do botão?', pend), true)
  assert.equal(casaComPendente('No botão de salvar da tela de avisos, qual cor usar?', pend), true)
  assert.equal(casaComPendente('Posso reorganizar as pastas do projeto?', pend), false)
  assert.equal(casaComPendente('x', pend), false)            // texto curto demais não serve de prova
  assert.equal(casaComPendente('Qual cor do botão?', []), false)
})

test('aplicarAuto: teto diário de respostas gravadas sozinho', async () => {
  const { MAX_RESPOSTAS_DIA } = await import('./gerente_auto.mjs')
  const amb = ambiente({ controle: '# C\n\n## Esperando\n- Qual cor do botão?\n- Qual o tamanho da letra do título?\n' })
  const resp = [{ pergunta: 'Qual cor do botão?', resposta: 'Azul', simples: true, porque: 'fácil' }, { pergunta: 'Qual o tamanho da letra do título?', resposta: '18', simples: true, porque: 'fácil' }]
  await gravarDia(amb, { tarefas: [], respostas: resp, perguntas: [], riscos: [] })
  for (let i = 0; i < MAX_RESPOSTAS_DIA - 1; i++) registrarDecisao({ projeto: 'falso', decisao: 'respondeu', motivo: 'x', item: `antiga ${i}` }, { pasta: amb.pasta })
  assert.equal(aplicarAuto(amb.pj, amb.deps, amb.opc).respondidas, 1)      // só cabe mais uma hoje
  assert.ok(lerDecisoes({ pasta: amb.pasta }).some((d) => d.decisao === 'não respondeu' && /limite do dia \(10 respostas/.test(d.motivo)))
  const ctrl = readFileSync(join(amb.raiz, 'CONTROLE.md'), 'utf8')
  assert.match(ctrl, /Qual cor do botão\? → Azul/)
  assert.doesNotMatch(ctrl, /tamanho da letra do título\? → 18/)
})

test('gravarAtomico: quando a troca falha, o arquivo temporário não fica na pasta', async () => {
  const { gravarAtomico } = await import('./gerente_auto.mjs')
  const { readdirSync } = await import('node:fs')
  const dir = mkdtempSync(join(tmpdir(), 'ga-tmp-'))
  const alvo = join(dir, 'CONTROLE.md')
  mkdirSync(alvo); writeFileSync(join(alvo, 'dentro.txt'), 'x')        // o destino é uma pasta com conteúdo: a troca falha
  assert.throws(() => gravarAtomico(alvo, 'novo'))
  assert.deepEqual(readdirSync(dir), ['CONTROLE.md'])
  // caso normal continua gravando
  const b = join(dir, 'B.md')
  gravarAtomico(b, 'ok')
  assert.equal(readFileSync(b, 'utf8'), 'ok')
  assert.deepEqual(readdirSync(dir).sort(), ['B.md', 'CONTROLE.md'])
})
