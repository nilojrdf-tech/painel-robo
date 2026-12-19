// Estado do robô (logo da barra de cima): os 4 estados, a prioridade, o título da aba e a barra igual no painel e na tela da fila.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import net from 'node:net'

const raiz = mkdtempSync(join(tmpdir(), 'estado-robo-'))
const dados = join(raiz, 'dados'), ger = join(raiz, 'gerente'), proj = join(raiz, 'projeto')
for (const d of [join(dados, 'estado'), ger, join(proj, 'local')]) mkdirSync(d, { recursive: true })
writeFileSync(join(raiz, 'projetos.json'), JSON.stringify({ projetos: [{ nome: 'Projeto Teste', apelido: 'teste', pasta: proj, controle: 'CONTROLE.md', gerente: true, gerenteAuto: true }] }))
process.env.PAINEL_PROJETOS = join(raiz, 'projetos.json')
process.env.PAINEL_GERENTE_DADOS = ger
process.env.PAINEL_ROBO_DADOS = dados
const { estadoRobo, tituloAba, barraEstadoHtml, textoEspera, arquivoRodando } = await import('./estado_robo.mjs')
const { lerProjetos } = await import('./projetos.mjs')
const lista = lerProjetos().lista
const quarta10h = new Date(2026, 11, 16, 10, 0, 0)
const est = (extra = {}) => estadoRobo({ agora: quarta10h, dados, pastaGerente: ger, lista, ...extra })
const limpar = () => { for (const f of ['PAUSAR', 'FILA_ATUAL.md', 'estado/robo_status.json']) rmSync(join(dados, f), { force: true }); rmSync(join(ger, 'PAUSAR-teste'), { force: true }); rmSync(arquivoRodando('teste', ger), { force: true }); rmSync(join(ger, '2026-12-16'), { recursive: true, force: true }); writeFileSync(join(proj, 'CONTROLE.md'), '# Controle\n\n## Esperando por você\n- Nada.\n') }
const fila = (txt) => writeFileSync(join(dados, 'FILA_ATUAL.md'), txt)

test('pausado: fila pausada e gerente pausado', () => {
  limpar(); writeFileSync(join(dados, 'PAUSAR'), 'x'); writeFileSync(join(ger, 'PAUSAR-teste'), 'x')
  const e = est()
  assert.equal(e.estado, 'pausado'); assert.equal(tituloAba(e), 'PainelRobô')
  assert.match(barraEstadoHtml(e), /Robô pausado/)
})

test('ligado: gerente ligado mostra a próxima rodada; fila pausada com gerente ligado também é ligado', () => {
  limpar(); writeFileSync(join(dados, 'PAUSAR'), 'x')
  const tarde = new Date(2026, 11, 16, 13, 0, 0)
  mkdirSync(join(ger, '2026-12-16'), { recursive: true })
  writeFileSync(join(ger, '2026-12-16', 'teste.json'), JSON.stringify({ quando: new Date(tarde.getTime() - 12 * 60000).toISOString(), ok: true, tarefas: [] }))
  const e = est({ agora: tarde })
  assert.equal(e.estado, 'ligado'); assert.equal(tituloAba(e), 'PainelRobô')
  assert.match(barraEstadoHtml(e), /Gerente ligado · próxima rodada em 18 min/)
  assert.equal(textoEspera(0), 'instantes'); assert.equal(textoEspera(18 * 60000), '18 min'); assert.equal(textoEspera(125 * 60000), '2 h 5 min')
})

test('trabalhando pela fila: status rodando com processo vivo; processo morto não conta', () => {
  limpar(); fila('- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Teste_x | Escrever o teste do aviso. Detalhe longo.\n')
  const st = (pid) => writeFileSync(join(dados, 'estado', 'robo_status.json'), JSON.stringify({ estado: 'rodando', pid, tarefa: 'T1', pasta: 'Teste_x', descricao: 'Escrever o teste do aviso. Detalhe longo.' }))
  st(process.pid)
  let e = est()
  assert.equal(e.estado, 'trabalhando'); assert.equal(tituloAba(e), '● Trabalhando — PainelRobô')
  assert.match(e.agoraTexto, /^Escrever o teste do aviso \(Projeto Teste\)$/)
  const h = barraEstadoHtml(e)
  assert.match(h, /Robô trabalhando/); assert.match(h, /eststripe/); assert.match(h, /estring/)
  st(2147483646)
  e = est(); assert.notEqual(e.estado, 'trabalhando')
})

test('trabalhando pelo gerente: marcador RODANDO com PID vivo; PID morto não conta', () => {
  limpar()
  writeFileSync(arquivoRodando('teste', ger), JSON.stringify({ pid: process.pid, texto: 'montando o plano do dia' }))
  let e = est()
  assert.equal(e.estado, 'trabalhando'); assert.match(e.agoraTexto, /montando o plano do dia \(Projeto Teste\)/)
  assert.match(barraEstadoHtml(e, { formPausa: (a, ac, r) => `<form>${a}${ac}${r}</form>` }), /<form>teste?pausarPausar gerente · [^<]*<\/form>|<form>testepausarPausar gerente · [^<]*<\/form>/)
  writeFileSync(arquivoRodando('teste', ger), JSON.stringify({ pid: 2147483646 }))
  assert.notEqual(est().estado, 'trabalhando')
})

test('precisa de você: suas (controle, perguntas, cartões, aprovações) e no total (+ fila [~]/[!]); título com o número', () => {
  limpar()
  writeFileSync(join(proj, 'CONTROLE.md'), '# C\n\n## Esperando por você\n- Decidir A\n- Decidir B\n')
  fila('- [~] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: P | uma\n- [!] T2 | ALTA | Area: b | Depende: nenhuma | Pasta: P | duas\n')
  let e = est()
  assert.equal(e.estado, 'precisa'); assert.equal(e.esperando, 2); assert.equal(e.total, 4)
  assert.deepEqual(e.porProjeto.teste, { suas: 2, total: 2 })   // a fila ("Pasta: P") não casa com o projeto: só entra no total geral
  assert.equal(e.itens.length, e.total); assert.equal(e.itens.filter((i) => i.suas).length, e.esperando)
  assert.equal(tituloAba(e), '(2) PainelRobô')
  const h = barraEstadoHtml(e)
  assert.match(h, /2 suas, 4 no total/); assert.match(h, /Ver agora/)
  fila('- [~] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: P | uma\n'); writeFileSync(join(proj, 'CONTROLE.md'), '')
  const e1 = est(); assert.equal(e1.esperando, 0); assert.equal(e1.total, 1); assert.match(barraEstadoHtml(e1), /0 suas, 1 no total/)
  writeFileSync(join(proj, 'CONTROLE.md'), '# C\n\n## Esperando por você\n- Decidir A\n'); fila('')
  assert.match(barraEstadoHtml(est()), /1 coisa esperando você/)   // tudo é seu: texto simples
})

test('prioridade: trabalhando ganha de precisa, e mostra o contador âmbar', () => {
  limpar(); fila('- [~] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: P | uma\n')
  writeFileSync(arquivoRodando('teste', ger), JSON.stringify({ pid: process.pid }))
  const e = est()
  assert.equal(e.estado, 'trabalhando'); assert.equal(e.esperando, 0); assert.equal(e.total, 1)
  assert.match(barraEstadoHtml(e), /<a class="estcont"[^>]*>0<\/a>/)
  assert.match(barraEstadoHtml(e), /0 suas, 1 no total/)
  assert.match(barraEstadoHtml(e), /eststripe-box/)   // a faixa animada tem o próprio recorte: a barra não corta o menu de projetos
})

async function portaLivre() { return new Promise((ok, er) => { const s = net.createServer().once('error', er).listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) }) }) }

test('a barra é a mesma no painel (gráficos) e na tela da fila', async () => {
  process.env.PAINEL_AO_VIVO = '0' // sem leitura do git em segundo plano: o teste compara duas barras que precisam do mesmo estado fixo
  limpar(); fila('- [~] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: P | uma\n')
  const porta = await portaLivre()
  writeFileSync(join(dados, 'config.json'), JSON.stringify({ pastaBase: '..', porta, intervaloSegundos: 1, somenteTela: true }))
  const R = join(dirname(fileURLToPath(import.meta.url)), '..', 'robo')
  const app = spawn(process.execPath, [join(R, 'robo_app.mjs')], { stdio: 'ignore', env: { ...process.env, ROBO_DADOS: dados } })
  try {
    await new Promise((ok) => setTimeout(ok, 3500))
    const tela = await (await fetch(`http://127.0.0.1:${porta}/`)).text()
    const { barraParaPortal } = await import('./gerar_painel.mjs')
    const painel = barraParaPortal(lista, lista[0])
    const miolo = (h) => /<div class="estbar[^"]*" data-estado="[a-z]+">.*?<div class="estpills">/s.exec(h)?.[0]
    assert.ok(miolo(tela), 'a tela da fila tem a barra')
    assert.equal(miolo(tela), miolo(painel.html))
    delete process.env.PAINEL_AO_VIVO
    const titulo = (h) => /<title>([^<]*)<\/title>/.exec(h)?.[1]
    assert.equal(titulo(tela), '(1) PainelRobô'); assert.equal(painel.titulo, '(1) PainelRobô')
    assert.match(tela, /href="http:\/\/127\.0\.0\.1:\d+\/"[^>]*>← Voltar ao painel/)
  } finally { const saiu = new Promise((ok) => app.once('exit', ok)); app.kill(); await Promise.race([saiu, new Promise((ok) => setTimeout(ok, 5000))]) }
})

test('limpeza', () => rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

test('decisão que existe só na página de gráficos entra na contagem; a repetida do CONTROLE.md não conta duas vezes', async () => {
  const { _definirDecisoesDaPagina } = await import('./estado_robo.mjs')
  mkdirSync(proj, { recursive: true })
  limpar()
  const base = est().esperando
  _definirDecisoesDaPagina('teste', [{ titulo: 'Escolher o banco de dados definitivo', texto: 'só na página' }])
  assert.equal(est().esperando, base + 1)
  _definirDecisoesDaPagina('teste', [])
  assert.equal(est().esperando, base)
})
