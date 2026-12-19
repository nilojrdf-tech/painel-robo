/* Testes dos avisos antigos (node --test): o painel só esconde na tela; nada muda nos arquivos dos projetos.
   Dados inventados, pastas temporárias, porta de teste própria. */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import net from 'node:net'
const portaLivre = () => new Promise((ok, erro) => { const s = net.createServer(); s.once('error', erro); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) }) })

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const raiz = mkdtempSync(join(tmpdir(), 'avisos-'))
const dadosResolvidos = join(raiz, 'resolvidos')
process.env.PAINEL_RESOLVIDOS = dadosResolvidos
const proj = join(raiz, 'Proj'); mkdirSync(proj, { recursive: true })
process.env.PAINEL_PROJETOS = join(raiz, 'projetos.json')
process.env.PAINEL_PROGRESSO = join(raiz, 'prog'); process.env.PAINEL_ATIVIDADE = join(raiz, 'ativ'); process.env.PAINEL_ROBO_DADOS = join(raiz, 'robo')
const projeto = { nome: 'Proj de teste', apelido: 'proj', pasta: proj, controle: 'CONTROLE.md', buscarNovidades: false }
writeFileSync(process.env.PAINEL_PROJETOS, JSON.stringify({ projetos: [projeto] }))

const { avaliarAviso, dataDoTexto, tarefaDeOutroDia, marcarResolvido, desfazerResolvido, lerResolvidos, chaveAviso } = await import('./avisos.mjs')
const { gerarPainel } = await import('./gerar_painel.mjs')

const AGORA = new Date(2026, 11, 18, 15, 0).getTime()
const dia = (n, h = 12) => new Date(2026, 11, 18 - n, h, 0).getTime()

test('a) aviso "juntar PR X" some com o PR juntado e fica sem ele; sem GitHub não esconde', () => {
  const av = { titulo: 'Juntar entrega 70', texto: 'Posso juntar o PR 70?' }
  assert.equal(avaliarAviso(av, { agora: AGORA, juntados: new Set([70, 71]) }).esconder != null, true)
  assert.equal(avaliarAviso(av, { agora: AGORA, juntados: new Set([71]) }).esconder, null)
  assert.equal(avaliarAviso(av, { agora: AGORA, juntados: null }).esconder, null)
  // vários PRs: só some quando todos foram juntados
  const dois = { titulo: 'Juntar o PR 70 e o PR 72', texto: '' }
  assert.equal(avaliarAviso(dois, { agora: AGORA, juntados: new Set([70]) }).esconder, null)
  assert.notEqual(avaliarAviso(dois, { agora: AGORA, juntados: new Set([70, 72]) }).esconder, null)
  // aviso que não pede juntar não é mexido
  assert.equal(avaliarAviso({ titulo: 'Decidir o PR 70', texto: '' }, { agora: AGORA, juntados: new Set([70]) }).esconder, null)
})

test('b) aviso "reiniciar o painel" some se o painel iniciou depois; fica se iniciou antes', () => {
  const av = { titulo: 'Reiniciar o painel', texto: 'Pedido em 16/12 para pegar a tela nova.' }
  assert.notEqual(avaliarAviso(av, { agora: AGORA, inicioPainel: dia(0, 9) }).esconder, null)
  assert.equal(avaliarAviso(av, { agora: AGORA, inicioPainel: dia(5) }).esconder, null)
  // sem data no texto: vale a data do CONTROLE.md
  const sem = { titulo: 'Reiniciar o painel', texto: '' }
  assert.notEqual(avaliarAviso(sem, { agora: AGORA, inicioPainel: dia(0, 9), mtime: dia(2) }).esconder, null)
  assert.equal(avaliarAviso(sem, { agora: AGORA, inicioPainel: dia(3), mtime: dia(2) }).esconder, null)
  // outro aviso nunca some por reinício
  assert.equal(avaliarAviso({ titulo: 'Escolher o plano', texto: '' }, { agora: AGORA, inicioPainel: dia(0, 9), mtime: dia(2) }).esconder, null)
})

test('c) "ainda vale?" com 4 dias e não com 2; também pela "parada" já calculada', () => {
  assert.equal(avaliarAviso({ titulo: 'Decisão', texto: 'desde 14/12' }, { agora: AGORA }).velha, true)
  assert.equal(avaliarAviso({ titulo: 'Decisão', texto: 'desde 16/12' }, { agora: AGORA }).velha, false)
  assert.equal(avaliarAviso({ titulo: 'Decisão', texto: '', parada: 5 }, { agora: AGORA }).velha, true)
  assert.equal(avaliarAviso({ titulo: 'Decisão', texto: '', parada: 1 }, { agora: AGORA }).velha, false)
  assert.equal(dataDoTexto('sem data aqui', AGORA), null)
  assert.ok(dataDoTexto('em 18/12/2026 às 08:30', AGORA) < AGORA)
})

test('e) tarefa de dia anterior é "terminada?"; a de hoje não', () => {
  assert.equal(tarefaDeOutroDia({ pasta: 'x', oque: 'faz algo', inicio: dia(1, 21) }, AGORA), true)
  assert.equal(tarefaDeOutroDia({ pasta: 'x', oque: 'Fechamento de 17/12 trabalhando há 12 h', inicio: null }, AGORA), true)
  assert.equal(tarefaDeOutroDia({ pasta: 'x', oque: 'faz algo', inicio: dia(0, 8) }, AGORA), false)
  assert.equal(tarefaDeOutroDia({ pasta: 'x', oque: 'sem hora' }, AGORA), false)
})

test('d) marcar, esconder e desfazer na página; arquivo só em PAINEL_RESOLVIDOS e CONTROLE.md intocado', async () => {
  const o = new Date(Date.now() - 86_400_000), ontem = `${o.getDate()}/${o.getMonth() + 1}`
  const ctl = ['# Controle', '', '## Esperando por você', '- **Escolher o plano** — decidir entre A e B. Resposta esperada: A ou B', '- **Aviso do dia** — outro pedido', '',
    '## Trabalhando agora', `- PastaVelha | Fechamento de ${ontem} | 21:00`, ''].join('\n')
  writeFileSync(join(proj, 'CONTROLE.md'), ctl)
  let { html, visao } = await gerarPainel(projeto, { servidor: true, projetos: [projeto] })
  assert.equal(visao.esperando.filter((e) => e.tipo === 'decisão').length, 2)
  assert.match(html, /action="\/acao\/resolvido"/)
  assert.match(html, /Já resolvi/)
  const e0 = visao.esperando.find((e) => e.titulo === 'Escolher o plano')
  assert.equal(e0.chave, chaveAviso('proj', e0.titulo, e0.texto))
  marcarResolvido('proj', e0.titulo, e0.texto)
  assert.ok(existsSync(join(dadosResolvidos, 'resolvidos.json')))
  ;({ html, visao } = await gerarPainel(projeto, { servidor: true, projetos: [projeto] }))
  assert.deepEqual(visao.esperando.map((e) => e.titulo), ['Aviso do dia'])
  assert.equal(visao.resolvidosHoje.length, 1)
  assert.match(html, /Desfazer/)
  assert.equal(readFileSync(join(proj, 'CONTROLE.md'), 'utf8'), ctl)
  assert.equal(desfazerResolvido(e0.chave), true)
  assert.deepEqual(lerResolvidos(), {})
  ;({ visao } = await gerarPainel(projeto, { servidor: true, projetos: [projeto] }))
  assert.equal(visao.esperando.length, 2)
  // e) no "Trabalhando agora": tarefa de ontem vai para "Talvez já terminadas"
  assert.match(html, /Talvez já terminadas \(1\)/)
  assert.match(html, /terminada\?/)
})

test('d) POST /acao/resolvido recusa sem Origin; com Origin grava, esconde e desfaz', async () => {
  const porta = await portaLivre() // porta livre: outra conferência em paralelo não responde por este teste
  const dados = join(raiz, 'srv-resolvidos')
  writeFileSync(join(proj, 'CONTROLE.md'), '# C\n\n## Esperando por você\n- **Pedido unico** — algo\n')
  const filho = spawn(process.execPath, [join(repo, 'painel', 'painel-servidor.mjs')], { env: { ...process.env, PAINEL_AO_VIVO: '0', PAINEL_PORTA: String(porta), PAINEL_RESOLVIDOS: dados }, stdio: 'ignore' })
  after(() => { try { filho.kill() } catch { /* já saiu */ } })
  const base = `http://127.0.0.1:${porta}`
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/p/proj'); break } catch { await new Promise((r) => setTimeout(r, 200)) } }
  const post = (corpo, headers = {}) => fetch(base + '/acao/resolvido', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(corpo) })
  const dados1 = { acao: 'marcar', apelido: 'proj', titulo: 'Pedido unico', texto: 'algo', volta: '/p/proj' }
  assert.equal((await post(dados1)).status, 403)
  assert.equal((await post(dados1, { origin: 'http://evil.example' })).status, 403)
  assert.equal(existsSync(join(dados, 'resolvidos.json')), false)
  assert.equal((await post({ ...dados1, apelido: 'nao-existe' }, { origin: base })).status, 400)
  assert.equal((await post(dados1, { origin: base })).status, 303)
  assert.ok(existsSync(join(dados, 'resolvidos.json')))
  let pagina = await (await fetch(base + '/antigo/p/proj?atualizar=1')).text()
  assert.doesNotMatch(pagina, /Pedido unico<\/b>/)
  const chave = Object.keys(JSON.parse(readFileSync(join(dados, 'resolvidos.json'), 'utf8')))[0]
  assert.equal((await post({ acao: 'desfazer', chave }, { origin: base })).status, 303)
  pagina = await (await fetch(base + '/antigo/p/proj')).text()
  assert.match(pagina, /Pedido unico<\/b>/)
  filho.kill()
})
