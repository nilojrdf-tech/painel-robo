/* Testes da página de projeto (node --test): o Painel Robô como serviço separado (só as tarefas das
   pastas do projeto) e o cache em memória (mesmo resultado; invalidado pelo fetch e pelo "Atualizar").
   Dados inventados. O projeto "com robô" é este próprio repositório (só leitura: git log, status...). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const raiz = mkdtempSync(join(tmpdir(), 'pagina-'))
const pasta = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const dadosRobo = pasta('robo-dados')
mkdirSync(join(dadosRobo, 'estado'), { recursive: true })
writeFileSync(join(dadosRobo, 'FILA_ATUAL.md'), [
  '# Fila',
  `- [ ] T1 | ALTA | Area: painel | Pasta: ${basename(repo)} | tarefa deste projeto`,
  '- [!] T2 | MEDIA | Area: outra | Pasta: OutroProjeto_x | tarefa de outro projeto',
  '  - MOTIVO: travou lá',
].join('\n'))
// Robô "rodando" com um PID que não existe: vira "morreu", mas numa pasta de OUTRO projeto.
writeFileSync(join(dadosRobo, 'estado', 'robo_status.json'), JSON.stringify({ estado: 'rodando', pid: 999999, tarefa: 'T2', pasta: 'OutroProjeto_x', etapa: 1 }))
writeFileSync(join(raiz, 'projetos.json'), JSON.stringify({ projetos: [] }))
process.env.PAINEL_AO_VIVO = '0'
process.env.PAINEL_PROJETOS = join(raiz, 'projetos.json')
process.env.PAINEL_ROBO_DADOS = dadosRobo
process.env.PAINEL_PROGRESSO = pasta('progresso')
process.env.PAINEL_ATIVIDADE = pasta('atividade')

const { gerarPainel, roboDoProjeto, comCache, invalidarCache, buscarOrigem, paginaGuardada } = await import('./gerar_painel.mjs')
const { lerRobo } = await import('./robo.mjs')

const comRobo = { nome: 'Com robô', apelido: 'com-robo', pasta: repo, buscarNovidades: true }
const semRobo = { nome: 'Sem robô', apelido: 'sem-robo', pasta: pasta('SemRobo'), buscarNovidades: true }

test('roboDoProjeto: só as tarefas das pastas do projeto; status e erro de fora não entram', () => {
  const r = lerRobo()
  assert.equal(r.avaliadas.length, 2)
  const meu = roboDoProjeto(r, [{ pasta: repo }])
  assert.deepEqual(meu.avaliadas.map((t) => t.id), ['T1'])
  assert.equal(meu.status, null)   // o robô está noutra pasta
  assert.deepEqual(roboDoProjeto(r, [{ pasta: join(raiz, 'Nada') }]), { ausente: true })
  assert.deepEqual(roboDoProjeto({ erro: 'arquivo ilegível' }, [{ pasta: repo }]), { ausente: true })
})

test('projeto com tarefas no robô: seção de serviço separado só com as dele', async () => {
  const { html } = await gerarPainel(comRobo, { servidor: true, projetos: [comRobo, semRobo] })
  assert.match(html, /3\. Fila de tarefas do PainelRobô — tarefas deste projeto/)
  assert.match(html, /href="\/robo"/)
  assert.match(html, /<b>T1<\/b>/)
  assert.doesNotMatch(html, /<b>T2<\/b>/)
  assert.doesNotMatch(html, /parou no meio/)   // o "morreu" é de outra pasta: fica na aba /robo
  assert.match(html, /4\. Em andamento/)
  assert.match(html, /6\. Fases do plano/)
  // Modo simples é o padrão; o técnico fica atrás do botão "Detalhes técnicos".
  assert.match(html, /<button id="modo"[^>]*>.*Detalhes técnicos/)
  assert.match(html, /html:not\(\.tecnico\) \.tec\{display:none!important\}/)
  assert.match(html, /<section id="esperando-s" class="simp">/)
  assert.match(html, /<section id="esperando" class="tec">/)
  assert.match(html, /<p class="nota tec" style="text-align:center">Gerado por/)
})

test('projeto sem tarefas no robô: a seção some e a numeração se ajusta', async () => {
  const { html, visao } = await gerarPainel(semRobo, { servidor: true, projetos: [comRobo, semRobo] })
  assert.doesNotMatch(html, /id="fila-robo"/)
  assert.doesNotMatch(html, /Fila de tarefas do PainelRobô — tarefas/)
  assert.doesNotMatch(html, /parou no meio|Não deu para ler o robô/)
  assert.ok(!visao.esperando.some((e) => e.tipo === 'robô'))
  assert.match(html, /3\. Em andamento/)
  assert.match(html, /5\. Fases do plano/)
  assert.match(html, /href="\/robo"[^>]*>Fila de tarefas<\/a>/)   // o botão da fila continua na barra de cima (o estado agora está no logo)
  assert.match(html, /<title>[^<]*PainelRobô<\/title>/)
})

test('comCache: devolve o mesmo resultado, uma busca só, e invalidarCache força ler de novo', async () => {
  let n = 0
  const fn = async () => ({ n: ++n })
  const [a, b] = await Promise.all([comCache('t|x', 60_000, fn), comCache('t|x', 60_000, fn)])
  assert.equal(n, 1)
  assert.equal(a, b)
  assert.equal(await comCache('t|x', 60_000, fn), a)
  assert.equal(n, 1)
  invalidarCache('t|')
  assert.deepEqual(await comCache('t|x', 60_000, fn), { n: 2 })
})

test('página guardada: 2ª visita usa o cache; o git fetch e o "Atualizar" invalidam; projetos não se misturam', async () => {
  const p1 = await gerarPainel(semRobo, { servidor: true })
  const p2 = await gerarPainel(semRobo, { servidor: true })
  assert.equal(p2.dados.lidoEm, p1.dados.lidoEm)
  assert.equal(p2.dados.wt, p1.dados.wt)
  assert.ok(paginaGuardada(semRobo))
  // Outro projeto: outra chave, outros dados.
  const c = await gerarPainel(comRobo, { servidor: true })
  assert.notEqual(c.dados.wt, p1.dados.wt)
  assert.ok(c.dados.wt.lista.length >= 1)
  assert.equal(p1.dados.wt.lista.length, 0)
  // git fetch (aqui falha: a pasta não é repositório) invalida só aquele projeto.
  await buscarOrigem(semRobo)
  assert.equal(paginaGuardada(semRobo), null)
  assert.ok(paginaGuardada(comRobo))
  const p3 = await gerarPainel(semRobo, { servidor: true })
  assert.ok(p3.dados.lidoEm > p1.dados.lidoEm)
  // "Atualizar" (forcar) lê de novo.
  await new Promise((ok) => setTimeout(ok, 5))
  const p4 = await gerarPainel(semRobo, { servidor: true, forcar: true })
  assert.ok(p4.dados.lidoEm > p3.dados.lidoEm)
  assert.match(p4.html, /href="\?atualizar=1"/)
})

test('modo simples: um botão de verdade com dois estados (aria-pressed)', async () => {
  const { html } = await gerarPainel(semRobo, { servidor: true, forcar: true })
  assert.match(html, /<button id="modo" class="btn modo" type="button" aria-pressed="false"[^>]*>.*Modo simples.*Detalhes técnicos/)
  assert.match(html, /setAttribute\('aria-pressed'/)
  assert.doesNotMatch(html, /Voltar ao modo simples/)
})

test('barra de cima para a página de gráficos: isolada por prefixo e sem tocar na página do portal', async () => {
  const { barraParaPortal, escoparCss } = await import('./gerar_painel.mjs')
  assert.equal(escoparCss(':root{--a:1}.x,.y{b:2}@media(prefers-color-scheme:dark){:root{--a:2}.x{b:3}}', '#p'),
    '#p{--a:1}#p .x,#p .y{b:2}@media(prefers-color-scheme:dark){#p{--a:2}#p .x{b:3}}')
  const b = barraParaPortal([{ apelido: 'meu', nome: 'Meu', painelBonito: 'x.html' }], { apelido: 'meu', nome: 'Meu', painelBonito: 'x.html' })
  assert.match(b.html, /^<div id="painel-barra"><nav class="topo">/)
  assert.match(b.html, /href="\/p\/meu\/graficos"/)
  assert.match(b.html, /id="tema"/)
  assert.match(b.html, /class="seletor"/)
  assert.match(b.estilo, /#painel-barra :where\(\*\)\{all:revert\}/)
  // toda regra do estilo começa pelo prefixo (nada solto que atinja a página do portal)
  const css = b.estilo.replace(/^<style>|<\/style>$/g, '')
  assert.ok(!/(^|\})\s*[.a-z]/.test(css.replace(/@media[^{]*\{/g, '')), 'regra sem prefixo')
})

test('página de gráficos: barra entra por fora, caixa de copiar ganha frase simples e Esc', async () => {
  const { paginaImplantacao } = await import('./implantacao.mjs')
  const proj = { apelido: 'este', nome: 'Este', pasta: repo, painelBonito: 'painel/marca/IDENTIDADE.md' }
  const { writeFileSync: wf } = await import('node:fs')
  const dir = pasta('portal'); wf(join(dir, 'p.html'), '<!DOCTYPE html><html><head><title>t</title></head><body><h1>x</h1></body></html>')
  const html = await paginaImplantacao({ ...proj, pasta: dir, painelBonito: 'p.html' }, 'NONCE', { estilo: '<style>#painel-barra{}</style>', html: '<div id="painel-barra">BARRA</div>' })
  assert.match(html, /<body>\n<div id="painel-barra">BARRA<\/div>/)
  assert.ok(html.indexOf('#painel-barra{}') < html.indexOf('painelrobo-tema'), 'estilo antes do script de tema')
  assert.match(html, /Selecionei o texto: aperte Ctrl\+C para copiar/)
  assert.match(html, /e\.key!=='Escape'/)
})
