/* Testes dos cartões móveis: validação, gravar/ler/apagar por página, página montada na ordem salva e POST /acao/layout
   (servidor de verdade, projetos inventados, pastas temporárias). */
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import http from 'node:http'
import { validarPedido, limparLayout, faixas, IDS } from './cartoes.mjs'
import { portaLivre } from './porta_livre.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = mkdtempSync(join(tmpdir(), 'cartoes-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const pasta = sub('proj')
for (const a of [['init', '-q', '-b', 'main'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'inicio']]) spawnSync('git', a, { cwd: pasta })
writeFileSync(join(raiz, 'projetos.json'), JSON.stringify({ projetos: [{ nome: 'Ficticio', apelido: 'ficticio', pasta, cor: '#336699', buscarNovidades: false }] }))
const layouts = sub('layouts')
const PORTA = await portaLivre()
let filho
const pedir = (caminho, { metodo = 'GET', corpo = null, origin = `http://127.0.0.1:${PORTA}`, extra = {} } = {}) => new Promise((ok, falha) => {
  const h = { host: `127.0.0.1:${PORTA}`, ...extra }
  if (origin) h.origin = origin
  if (corpo != null) { h['content-type'] = 'application/json'; h['content-length'] = Buffer.byteLength(corpo) }
  const r = http.request({ host: '127.0.0.1', port: PORTA, path: caminho, method: metodo, headers: h }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ status: res.statusCode, corpo: b })) })
  r.on('error', falha); if (corpo != null) r.write(corpo); r.end()
})
const salvar = (o, op) => pedir('/acao/layout', { metodo: 'POST', corpo: JSON.stringify(o), ...op })
const ordemNaPagina = (html) => [...html.matchAll(/<div class="cm(?: [^"]*)?" id="cm-([a-z-]+)"/g)].map((m) => m[1]).filter((id) => id !== 'andamento')

before(async () => {
  filho = spawn(process.execPath, [join(aqui, 'painel-servidor.mjs')], { stdio: 'ignore', env: { ...process.env,
    PAINEL_AO_VIVO: '0', PAINEL_PORTA: String(PORTA), PAINEL_PROJETOS: join(raiz, 'projetos.json'), PAINEL_ROBO_DADOS: sub('robo'), PAINEL_ATIVIDADE: sub('atividade'),
    PAINEL_PROGRESSO: sub('progresso'), PAINEL_GERENTE_DADOS: sub('gerente'), CHAT_DADOS: sub('chat'), PAINEL_RESOLVIDOS: sub('resolvidos'), PAINEL_LAYOUTS: layouts } })
  for (let i = 0; i < 50; i++) { try { await pedir('/novo.css'); return } catch { await new Promise((r) => setTimeout(r, 200)) } }
  throw new Error('servidor de teste não subiu')
})
after(() => { filho?.kill() })

test('validação: ids desconhecidos, repetidos, largura e altura fora do limite são recusados', () => {
  const ok = { pagina: 'geral', ordem: ['sessoes', 'esperando'], itens: { sessoes: { w: 1, h: 300, min: true } } }
  assert.equal(validarPedido(JSON.stringify(ok)).ok, true)
  const ruim = (o) => assert.equal(validarPedido(JSON.stringify(o)).ok, false)
  ruim({ ...ok, ordem: ['nao-existe'] })
  ruim({ ...ok, ordem: ['pronto'] })                                  // id de projeto numa página geral
  ruim({ ...ok, ordem: ['esperando', 'esperando'] })
  ruim({ ...ok, itens: { esperando: { w: 3 } } })
  ruim({ ...ok, itens: { esperando: { w: 1, h: 5 } } })
  ruim({ ...ok, itens: { esperando: { w: 1, h: 99999 } } })
  ruim({ ...ok, itens: { esperando: { w: 1, h: 100.5 } } })
  ruim({ ...ok, itens: { esperando: { min: 'sim' } } })
  ruim({ ...ok, itens: { esperando: { w: 1, col: 3 } } })
  ruim({ ...ok, itens: { esperando: { w: 1, col: 0 } } })
  ruim({ ...ok, itens: { esperando: { w: 1, col: '1' } } })
  assert.equal(validarPedido(JSON.stringify({ ...ok, itens: { esperando: { w: 1, col: 2 } } })).ok, true)
  assert.equal(limparLayout('geral', { ordem: ['esperando'], itens: { esperando: { w: 1, col: 2 } } }).layout.itens.esperando.col, 2)
  assert.equal('col' in limparLayout('geral', { ordem: ['esperando'], itens: { esperando: { w: 1 } } }).layout.itens.esperando, false)
  assert.equal(validarPedido('{"pagina":"geral","ordem":[],"itens":{"__proto__":{"w":7}}}').ok, false)
  ruim({ ...ok, pagina: 'p/../x' })
  ruim({ ...ok, pagina: 'qualquer' })
  ruim({ ...ok, ordem: Array.from({ length: 21 }, (_, i) => `x${i}`) })
  assert.equal(validarPedido('{ não é json').ok, false)
  assert.equal(validarPedido('x'.repeat(5000)).ok, false)
  assert.equal(validarPedido(JSON.stringify(ok), ['outro']).ok, true)  // "geral" não depende da lista de projetos
  assert.equal(validarPedido(JSON.stringify({ pagina: 'p/fantasma', ordem: ['pronto'] }), ['ficticio']).ok, false)
  assert.equal(limparLayout('robo', { ordem: IDS.robo, itens: {} }).ok, true)
})

test('POST /acao/layout: recusa origem de fora, sem origem e corpo grande', async () => {
  const o = { pagina: 'geral', ordem: ['sessoes', 'esperando'], itens: {} }
  assert.equal((await salvar(o, { origin: 'http://evil.example' })).status, 403)
  assert.equal((await salvar(o, { origin: null })).status, 403)
  assert.equal((await salvar(o, { extra: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  assert.equal((await salvar({ ...o, lixo: 'x'.repeat(6000) })).status, 413)
  assert.equal((await salvar({ pagina: 'geral', ordem: ['nao-existe'] })).status, 400)
  assert.equal((await salvar({ pagina: 'p/fantasma', ordem: ['pronto'] })).status, 400)
  assert.equal(existsSync(join(layouts, 'layouts.json')), false)       // nada recusado foi gravado
})

test('gravar, a página monta na ordem e nos tamanhos salvos, e "Voltar ao padrão" apaga', async () => {
  const padrao = ordemNaPagina((await pedir('/novo/p/ficticio')).corpo)
  assert.ok(padrao.length >= 3, `padrão: ${padrao}`)
  const nova = [...padrao].reverse()
  const itens = Object.fromEntries(nova.map((id) => [id, { w: 1, h: null, min: false, col: 1 }]))
  itens[nova[0]] = { w: 1, h: 321, min: false, col: 1 }; itens[nova[1]] = { w: 2, h: null, min: true, col: 1 }
  const rs = await salvar({ pagina: 'p/ficticio', ordem: nova, itens }); assert.equal(rs.status, 200, `${rs.corpo} ${nova}`)
  const salvo = JSON.parse(readFileSync(join(layouts, 'layouts.json'), 'utf8'))
  assert.deepEqual(salvo['p/ficticio'].ordem, nova)
  const pag = (await pedir('/novo/p/ficticio')).corpo
  assert.deepEqual(ordemNaPagina(pag), nova)
  assert.match(pag, new RegExp(`id="cm-${nova[0]}" data-cid="${nova[0]}" data-w="1" data-h="321" style="--h:321px"`))
  assert.match(pag, new RegExp(`id="cm-${nova[1]}" data-cid="${nova[1]}" data-w="2" data-min="1"`))
  // por página: a visão geral não mudou
  assert.deepEqual(ordemNaPagina((await pedir('/novo')).corpo).slice(0, 1), ['esperando'])
  assert.match(pag, /class="cm-reset"[^>]*>Voltar ao padrão</)
  // cartão que sumiu do layout salvo ou novo entra no fim; id desconhecido no arquivo é ignorado (volta ao padrão)
  writeFileSync(join(layouts, 'layouts.json'), JSON.stringify({ 'p/ficticio': { ordem: ['xxx'], itens: {} } }))
  assert.deepEqual(ordemNaPagina((await pedir('/novo/p/ficticio')).corpo), padrao)
  assert.equal((await salvar({ pagina: 'p/ficticio', ordem: nova, itens })).status, 200)
  assert.equal((await salvar({ pagina: 'p/ficticio', apagar: true })).status, 200)
  assert.deepEqual(ordemNaPagina((await pedir('/novo/p/ficticio')).corpo), padrao)
  assert.equal('p/ficticio' in JSON.parse(readFileSync(join(layouts, 'layouts.json'), 'utf8')), false)
})

test('a tela principal e a fila do robô também montam os cartões; script com nonce, sem nada externo', async () => {
  const g = await pedir('/novo'), r = await pedir('/novo/robo')
  assert.match(g.corpo, /class="nv-grade" data-pagina="geral"/)
  assert.match(r.corpo, /class="nv-grade" data-pagina="robo"|class="titulo-linha"/)   // sem fila lida, a página do robô mostra só o aviso
  assert.match(g.corpo, /<script nonce="[^"]+">\(function cartoesCliente/)
  assert.doesNotMatch(g.corpo, /<script(?![^>]*nonce)[^>]*>/)
})

const it = (id, w = 1, col) => ({ c: { id }, it: col ? { col } : {}, w })
const ids = (l) => l.map((x) => x.c.id)

test('formato antigo (sem col) é lido e convertido: alterna coluna 1, 2, 1, 2 dentro de cada faixa', () => {
  const f = faixas([it('a'), it('b'), it('c'), it('d', 2), it('e'), it('f')])
  assert.equal(f.length, 3)
  assert.deepEqual([ids(f[0].duas[0]), ids(f[0].duas[1])], [['a', 'c'], ['b']])
  assert.equal(ids([f[1].larga])[0], 'd')
  assert.deepEqual([ids(f[2].duas[0]), ids(f[2].duas[1])], [['e'], ['f']])
  assert.equal(limparLayout('geral', { ordem: ['esperando', 'alertas'], itens: { esperando: { w: 1, h: null } } }).ok, true)  // layout antigo continua válido
})

test('montagem: col explícita manda; largo é faixa própria entre as duas colunas', () => {
  const f = faixas([it('a', 1, 2), it('b', 1, 2), it('c', 1, 1), it('d', 2, 1), it('e', 1, 1)])
  assert.deepEqual([ids(f[0].duas[0]), ids(f[0].duas[1])], [['c'], ['a', 'b']])
  assert.equal(f[1].larga.c.id, 'd')
  assert.deepEqual([ids(f[2].duas[0]), ids(f[2].duas[1])], [['e'], []])
})

test('página montada com duas colunas explícitas, na ordem e coluna salvas; layout antigo também abre', async () => {
  const padrao = ordemNaPagina((await pedir('/novo/p/ficticio')).corpo)
  assert.ok(padrao.length >= 4)
  const [a, b, c, d] = padrao
  const itens = { [a]: { w: 1, col: 2 }, [b]: { w: 1, col: 2 }, [c]: { w: 1, col: 1 }, [d]: { w: 1, col: 2 } }
  assert.equal((await salvar({ pagina: 'p/ficticio', ordem: [c, a, b, d], itens })).status, 200)
  let html = (await pedir('/novo/p/ficticio')).corpo
  assert.match(html, /<div class="nv-duas">/)
  const pos = (id) => html.indexOf('id="cm-' + id + '"')
  const marca = (n) => html.indexOf('data-col="' + n + '"')
  assert.ok(pos(c) > marca(1) && pos(c) < marca(2), 'c na coluna 1')
  assert.ok(pos(a) > marca(2) && pos(b) > pos(a) && pos(d) > pos(b), 'a, b, d na coluna 2, nessa ordem')
  // layout antigo gravado à mão (sem col): a página abre, uma faixa de duas colunas
  writeFileSync(join(layouts, 'layouts.json'), JSON.stringify({ 'p/ficticio': { ordem: [d, c, b, a], itens: {} } }))
  html = (await pedir('/novo/p/ficticio')).corpo
  assert.deepEqual(ordemNaPagina(html).slice(0, 4).sort(), [a, b, c, d].sort())
  assert.match(html, /<div class="nv-col" data-col="1">/)
  await salvar({ pagina: 'p/ficticio', apagar: true })
})
