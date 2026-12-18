/* Testes do app instalável (Fase 8): manifest, ícones, service worker, /avisos.json e CSP das páginas /novo.
   Sobe o servidor de verdade numa porta de teste, com projeto inventado e pastas temporárias. */
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import http from 'node:http'
import { SERVICE_WORKER, manifesto, PASTA_ICONES, avisosDesde } from './app.mjs'
import { VERSAO } from './versao.mjs'
import { portaLivre } from './porta_livre.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = mkdtempSync(join(tmpdir(), 'app-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const proj = sub('proj'), chat = sub('chat')
writeFileSync(join(raiz, 'projetos.json'), JSON.stringify({ projetos: [{ nome: 'Ficticio Um', apelido: 'ficticio-um', pasta: proj, buscarNovidades: false }] }))
const agora = Date.now()
writeFileSync(join(chat, 'registro.jsonl'), [
  { quando: new Date(agora - 60_000).toISOString(), conversa: 'ficticio-um', evento: 'aviso', chave: 'seg:x', motivo: 'tarefa da fila travou' },
  { quando: new Date(agora - 50_000).toISOString(), conversa: 'ficticio-um', evento: 'resposta', motivo: 'conversa' },
  { quando: new Date(agora - 40_000).toISOString(), conversa: 'outro-que-nao-existe', evento: 'aviso', motivo: 'x' },
  { quando: new Date(agora - 99_000_000).toISOString(), conversa: 'geral', evento: 'aviso', motivo: 'velho' },
].map((r) => JSON.stringify(r)).join('\n') + '\n')
const PORTA = await portaLivre()
let filho
const pedir = (caminho, { metodo = 'GET', headers = {} } = {}) => new Promise((ok, falha) => {
  const r = http.request({ host: '127.0.0.1', port: PORTA, path: caminho, method: metodo, headers: { host: `127.0.0.1:${PORTA}`, ...headers } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ status: res.statusCode, corpo: b, h: res.headers })) })
  r.on('error', falha); r.end()
})
before(async () => {
  filho = spawn(process.execPath, [join(aqui, 'painel-servidor.mjs')], { stdio: 'ignore', env: { ...process.env, PAINEL_AO_VIVO: '0', PAINEL_PORTA: String(PORTA), PAINEL_PROJETOS: join(raiz, 'projetos.json'),
    PAINEL_ROBO_DADOS: sub('robo'), PAINEL_ATIVIDADE: sub('atividade'), PAINEL_PROGRESSO: sub('progresso'), PAINEL_GERENTE_DADOS: sub('gerente'), CHAT_DADOS: chat, PAINEL_RESOLVIDOS: sub('resolvidos') } })
  for (let i = 0; i < 50; i++) { try { await pedir('/novo.css'); return } catch { await new Promise((r) => setTimeout(r, 200)) } }
  throw new Error('servidor de teste não subiu')
})
after(() => { filho?.kill() })

test('manifest: campos certos, ícones existem e não há nome de projeto', async () => {
  const r = await pedir('/app.webmanifest')
  assert.equal(r.status, 200); assert.match(r.h['content-type'], /application\/manifest\+json/)
  const m = JSON.parse(r.corpo)
  assert.equal(m.name, 'PainelRobô'); assert.equal(m.short_name, 'PainelRobô'); assert.equal(m.start_url, '/novo'); assert.equal(m.scope, '/'); assert.equal(m.display, 'standalone')
  assert.match(m.theme_color, /^#[0-9A-F]{6}$/i); assert.match(m.background_color, /^#[0-9A-F]{6}$/i)
  for (const t of ['192x192', '512x512']) for (const p of ['any', 'maskable']) assert.ok(m.icons.some((i) => i.sizes === t && i.purpose === p && i.type === 'image/png'), `${p} ${t}`)
  for (const i of m.icons) { const ic = await pedir(i.src); assert.equal(ic.status, 200); assert.equal(ic.h['content-type'], 'image/png'); assert.match(i.src, /\?v=[0-9a-f]{10}$/) }
  assert.ok(existsSync(join(PASTA_ICONES, 'apple-touch-icon.png')))
  assert.doesNotMatch(r.corpo, /Ficticio|ficticio/)
  const semV = (o) => JSON.stringify(o).replace(/\?v=[0-9a-f]{10}/g, '')
  assert.equal(semV(manifesto()), semV(m))
  assert.equal((await pedir('/app/icones/../novo.css')).status, 404); assert.equal((await pedir('/app/icones/nao-existe.png')).status, 404)
})

test('service worker: sem cache nenhum, assume na hora, content-type certo, escopo "/" e no-store', async () => {
  const r = await pedir('/sw.js')
  assert.equal(r.status, 200); assert.match(r.h['content-type'], /javascript/); assert.equal(r.h['service-worker-allowed'], '/'); assert.equal(r.h['cache-control'], 'no-store')
  assert.equal(r.corpo, SERVICE_WORKER)
  assert.match(r.corpo, /skipWaiting\(\)/); assert.match(r.corpo, /clients\.claim\(\)/); assert.match(r.corpo, /caches\.delete/)
  // nada de guardar cópia: nem página, nem arquivo, nem selo "sem conexão"
  assert.doesNotMatch(r.corpo, /caches\.open|\.put\(|\.add\(|addAll|respondWith|Sem conexão/)
  assert.match(r.corpo, /notificationclick/)
  assert.match((await pedir('/novo')).corpo, /register\('\/sw\.js',\{scope:'\/',updateViaCache:'none'\}\)/)
})

test('versão: /versao.json, ?v= nos arquivos de visual (cache longo só com a versão certa), rodapé e meta', async () => {
  const j = await pedir('/versao.json')
  assert.equal(j.status, 200); assert.deepEqual(JSON.parse(j.corpo), { versao: JSON.parse(j.corpo).versao }); assert.match(JSON.parse(j.corpo).versao, /^[0-9a-f]{10}$/)
  assert.equal((await pedir('/versao.json', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  assert.equal((await pedir('/versao.json', { metodo: 'POST' })).status, 404)
  const id = JSON.parse(j.corpo).versao
  const pg = await pedir('/novo')
  assert.match(pg.corpo, new RegExp(`<meta name="painel-versao" content="${id}">`))
  assert.match(pg.corpo, new RegExp(`href="/novo\\.css\\?v=${id}"`)); assert.match(pg.corpo, new RegExp(`rel="manifest" href="/app\\.webmanifest\\?v=${id}"`)); assert.match(pg.corpo, new RegExp(`apple-touch-icon\\.png\\?v=${id}`))
  assert.match(pg.corpo, /id="versao-rodape">versão \d\d\/\d\d \d\d:\d\d</); assert.match(pg.corpo, /id="faixa-versao"[^>]*hidden/)
  assert.match(pg.corpo, /fetch\('\/versao\.json'/)
  for (const u of ['/novo.css', '/app.webmanifest', '/app/icones/icone-192.png']) {
    assert.equal((await pedir(u)).h['cache-control'], 'no-store', u)                                   // sem ?v=: nunca guarda
    assert.match((await pedir(`${u}?v=${id}`)).h['cache-control'], /immutable/, u)                       // com a versão certa: para sempre
    assert.equal((await pedir(`${u}?v=velha`)).h['cache-control'], 'no-store', u)                       // versão errada: nunca
  }
  assert.match((await pedir(`/novo.css?v=${id}`)).corpo, new RegExp(`inter\\.woff2\\?v=${id}`))
  assert.equal(VERSAO.id.length, 10)
})

test('/avisos.json: só leitura, só título, projeto e quando; filtra por "desde"', async () => {
  const r = await pedir(`/avisos.json?desde=${agora - 3600_000}`)
  assert.equal(r.status, 200); assert.match(r.h['content-type'], /application\/json/)
  const j = JSON.parse(r.corpo)
  assert.equal(j.avisos.length, 1)
  assert.deepEqual(Object.keys(j.avisos[0]).sort(), ['projeto', 'quando', 'titulo'])
  assert.equal(j.avisos[0].projeto, 'ficticio-um'); assert.equal(j.avisos[0].titulo, 'Ficticio Um: tarefa da fila travou')
  assert.ok(!r.corpo.includes(raiz.replace(/\\/g, '\\\\')) && !r.corpo.includes('seg:x'))   // sem caminho nem chave interna
  assert.equal(JSON.parse((await pedir(`/avisos.json?desde=${agora}`)).corpo).avisos.length, 0)
  assert.equal((await pedir('/avisos.json', { metodo: 'POST' })).status, 404)
  assert.equal((await pedir('/avisos.json', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  assert.equal(avisosDesde('lixo', [], { pasta: join(raiz, 'vazio'), agora }).avisos.length, 0)
})

test('páginas /novo: manifest, theme-color, apple-touch-icon, botão de avisos e CSP com manifest-src e worker-src', async () => {
  for (const c of ['/novo', '/novo/p/ficticio-um', '/novo/robo', '/novo/atividade']) {
    const r = await pedir(c)
    assert.match(r.corpo, /<link rel="manifest" href="\/app\.webmanifest\?v=[0-9a-f]{10}">/); assert.match(r.corpo, /name="theme-color"/); assert.match(r.corpo, /rel="apple-touch-icon"/)
    assert.match(r.corpo, /id="avisos-tela"/); assert.match(r.corpo, /serviceWorker\.register\('\/sw\.js'/)
    assert.match(r.h['content-security-policy'], /manifest-src 'self'/); assert.match(r.h['content-security-policy'], /worker-src 'self'/)
    assert.doesNotMatch(r.h['content-security-policy'], /https?:\/\/(?!127)/)
  }
  const velha = await pedir('/antigo')
  assert.doesNotMatch(velha.h['content-security-policy'], /worker-src/)
})
