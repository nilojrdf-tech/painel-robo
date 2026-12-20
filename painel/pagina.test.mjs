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
