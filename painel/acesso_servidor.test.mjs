import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import { portaLivre } from './porta_livre.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
const SENHA = 'senha-de-teste-bem-grande-9'
const raiz = mkdtempSync(join(tmpdir(), 'acesso-srv-'))
const sub = (n) => { const d = join(raiz, n); mkdirSync(d, { recursive: true }); return d }
writeFileSync(join(raiz, 'projetos.json'), JSON.stringify({ projetos: [] }))
const roboDir = sub('robo'); mkdirSync(join(roboDir, 'estado'), { recursive: true })
writeFileSync(join(roboDir, 'FILA_ATUAL.md'), '- [ ] T1 | ALTA | Area: geral | Depende: nenhuma | Pasta: ficticio | uma tarefa de teste\n')

// Sobe o painel com o endereço da rede privada ligado (o IP de teste não existe na máquina: o segundo servidor falha ao escutar e só o
// 127.0.0.1 fica de pé). Um pedido com cabeçalho de intermediário (X-Forwarded-For) é tratado como "de fora", como o do endereço da rede privada.
async function subir(extraEnv = {}, robo = roboDir) {
  const porta = await portaLivre()
  const filho = spawn(process.execPath, [join(aqui, 'painel-servidor.mjs')], { stdio: process.env.DEPURAR ? 'inherit' : 'ignore', env: { ...process.env, PAINEL_AO_VIVO: '0',
    PAINEL_PORTA: String(porta), PAINEL_PROJETOS: join(raiz, 'projetos.json'), PAINEL_ROBO_DADOS: robo, PAINEL_ATIVIDADE: sub('atividade'), PAINEL_PROGRESSO: sub('progresso'),
    PAINEL_ANDAMENTO: join(raiz, 'andamento.json'), PAINEL_GERENTE_DADOS: sub('gerente'), CHAT_DADOS: sub('chat'), PAINEL_RESOLVIDOS: sub('resolvidos'),
    PAINEL_ACESSO: sub('acesso' + porta), PAINEL_TAILSCALE_IP: '100.64.0.1', PAINEL_SENHA_REDE: SENHA, ...extraEnv } })
  const pedir = (caminho, { metodo = 'GET', headers = {}, corpo, fora = true } = {}) => new Promise((ok, falha) => {
    const h = { host: `127.0.0.1:${porta}`, ...(fora ? { 'x-forwarded-for': '100.64.0.9' } : {}), ...headers }
    const r = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: h }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ status: res.statusCode, corpo: b, h: res.headers })) })
    r.on('error', falha); r.end(corpo)
  })
  for (let i = 0; i < 60; i++) { try { await pedir('/versao.json', { fora: false }); return { porta, filho, pedir } } catch { await new Promise((r) => setTimeout(r, 200)) } }
  filho.kill(); throw new Error('servidor de teste não subiu')
}
const origem = (s) => `http://127.0.0.1:${s.porta}`
const form = (o) => new URLSearchParams(o).toString()
const POST = { 'content-type': 'application/x-www-form-urlencoded' }
async function entrar(s, senha = SENHA, extra = {}) {
  return s.pedir('/entrar', { metodo: 'POST', headers: { ...POST, origin: origem(s), ...extra }, corpo: form({ senha, volta: '/novo/robo' }) })
}
const sc = (r) => [].concat(r.h['set-cookie'] || []).join('; ')
const cookieDe = (r) => /painel_sessao=[^;]+/.exec(sc(r))?.[0]

let s
before(async () => { s = await subir() })
after(() => { s?.filho.kill() })

test('uso local (sem intermediário) continua sem senha', async () => {
  assert.equal((await s.pedir('/versao.json', { fora: false })).status, 200)
  assert.equal((await s.pedir('/novo/robo', { fora: false })).status, 200)
})

test('de fora: leitura sem senha é recusada (401 para máquinas, redireciona para a entrada no navegador)', async () => {
  for (const c of ['/versao.json', '/novo', '/novo/robo', '/api/andamento', '/chat/geral.json', '/avisos.json', '/novo.css']) {
    const r = await s.pedir(c); assert.equal(r.status, 401, c); assert.doesNotMatch(r.corpo, /PainelRob|tarefa de teste/)
  }
  const nav = await s.pedir('/novo/robo', { headers: { accept: 'text/html' } })
  assert.equal(nav.status, 303); assert.match(nav.h.location, /^\/entrar\?volta=%2Fnovo%2Frobo$/)
  assert.equal((await s.pedir('/entrar')).status, 200)
  assert.equal((await s.pedir('/app.webmanifest')).status, 200, 'o app instalável precisa do manifesto antes de entrar')
})

test('de fora: ações sem senha são recusadas e nada é gravado, mesmo com Origin certa', async () => {
  for (const [rota, corpo] of [['/acao/fila', 'acao=pausar'], ['/acao/gerente', 'apelido=x&acao=pausar'], ['/acao/chat', 'conversa=geral&texto=oi'], ['/acao/proposta', 'apelido=x&titulo=y&decisao=fila'], ['/acao/layout', '{}'], ['/acao/ganchos', 'acao=ligar']]) {
    const r = await s.pedir(rota, { metodo: 'POST', headers: { ...POST, origin: origem(s) }, corpo }); assert.equal(r.status, 401, rota)
  }
  assert.equal(existsSync(join(roboDir, 'PAUSAR')), false)
})

test('de fora: senha errada recusa; certa dá cookie HttpOnly/SameSite=Strict; com o cookie lê e age (Origin continua obrigatória)', async () => {
  const ruim = await entrar(s, 'senha-errada-aqui'); assert.equal(ruim.status, 401); assert.equal(cookieDe(ruim), undefined)
  assert.equal((await s.pedir('/entrar', { metodo: 'POST', headers: POST, corpo: form({ senha: SENHA }) })).status, 403, 'login sem Origin é recusado')
  assert.equal((await entrar(s, SENHA, { origin: 'http://evil.example' })).status, 403)
  const bom = await entrar(s); assert.equal(bom.status, 303); assert.equal(bom.h.location, '/novo/robo')
  assert.match(sc(bom), /HttpOnly/); assert.match(sc(bom), /SameSite=Strict/)
  const c = cookieDe(bom)
  assert.equal((await s.pedir('/versao.json', { headers: { cookie: c } })).status, 200)
  const pg = await s.pedir('/novo/robo', { headers: { cookie: c } }); assert.equal(pg.status, 200); assert.match(pg.corpo, /<h1>Robô<\/h1>/)
  assert.equal((await s.pedir('/acao/fila', { metodo: 'POST', headers: { ...POST, cookie: c }, corpo: 'acao=pausar' })).status, 403, 'cookie sem Origin: recusado')
  assert.equal((await s.pedir('/acao/fila', { metodo: 'POST', headers: { ...POST, cookie: c, origin: 'http://evil.example' }, corpo: 'acao=pausar' })).status, 403)
  assert.equal((await s.pedir('/acao/fila', { metodo: 'POST', headers: { ...POST, cookie: c, origin: origem(s), 'sec-fetch-site': 'cross-site' }, corpo: 'acao=pausar' })).status, 403)
  assert.equal(existsSync(join(roboDir, 'PAUSAR')), false)
  assert.equal((await s.pedir('/acao/fila', { metodo: 'POST', headers: { ...POST, cookie: c, origin: origem(s) }, corpo: 'acao=pausar&volta=/novo/robo' })).status, 303)
  assert.equal(existsSync(join(roboDir, 'PAUSAR')), true, 'a ação remota autenticada vale')
  await s.pedir('/acao/fila', { metodo: 'POST', headers: { ...POST, cookie: c, origin: origem(s) }, corpo: 'acao=ligar' })
  assert.equal(existsSync(join(roboDir, 'PAUSAR')), false)
  // Bearer, para scripts
  assert.equal((await s.pedir('/versao.json', { headers: { authorization: `Bearer ${SENHA}` } })).status, 200)
  // a página do robô, vista de fora, não oferece link para a porta do robô fora de .so-local, e mostra o motivo
  assert.match(pg.corpo, /so-remoto/); assert.doesNotMatch(pg.corpo.replace(/<span class="so-local">.*?<\/span>/gs, ''), /127\.0\.0\.1:8770/)
  // sair
  const sair = await s.pedir('/sair', { headers: { cookie: c } }); assert.match(sc(sair), /Max-Age=0/)
})

test('de fora: 5 senhas erradas bloqueiam a origem (429), inclusive a senha certa depois', async () => {
  const t = await subir()
  try {
    for (let i = 0; i < 5; i++) await entrar(t, 'errada-' + i)
    const r = await entrar(t); assert.equal(r.status, 429); assert.ok(Number(r.h['retry-after']) > 0); assert.equal(cookieDe(r), undefined)
    assert.equal((await t.pedir('/versao.json', { headers: { authorization: `Bearer ${SENHA}` } })).status, 429)
    assert.equal((await t.pedir('/versao.json', { fora: false })).status, 200, 'o uso local não é bloqueado')
  } finally { t.filho.kill() }
})

test('sem senha válida o acesso de fora NÃO abre (falha fechada); o local segue', async () => {
  const t = await subir({ PAINEL_SENHA_REDE: 'curta' })
  try {
    const r = await t.pedir('/versao.json'); assert.equal(r.status, 403); assert.match(r.corpo, /acesso remoto desligado/)
    assert.equal((await t.pedir('/entrar')).status, 403)
    assert.equal((await t.pedir('/versao.json', { fora: false })).status, 200)
  } finally { t.filho.kill() }
})

test('somenteTela: o servidor recusa pausar/ligar a fila e propostas, mesmo chamado direto; a tela mostra o motivo', async () => {
  const dados = sub('robo-so-tela'); writeFileSync(join(dados, 'FILA_ATUAL.md'), '- [ ] T1 | ALTA | Area: geral | Depende: nenhuma | Pasta: ficticio | uma tarefa de teste\n')
  writeFileSync(join(dados, 'config.json'), JSON.stringify({ somenteTela: true }))
  const t = await subir({}, dados)
  try {
    const o = origem(t)
    for (const acao of ['pausar', 'ligar']) assert.equal((await t.pedir('/acao/fila', { metodo: 'POST', fora: false, headers: { ...POST, origin: o }, corpo: `acao=${acao}` })).status, 409)
    assert.equal(existsSync(join(dados, 'PAUSAR')), false)
    const pr = await t.pedir('/acao/proposta', { metodo: 'POST', fora: false, headers: { ...POST, origin: o }, corpo: 'apelido=x&titulo=y&decisao=fila' }); assert.equal(pr.status, 409)
    const pg = await t.pedir('/novo/robo', { fora: false })
    assert.match(pg.corpo, /data-somente-tela/); assert.doesNotMatch(pg.corpo, /<form[^>]*action="\/acao\/fila"/, 'sem botão que não funciona')
  } finally { t.filho.kill() }
  // outra instância (o robô) compartilha a mesma pasta de dados: o mesmo arquivo manda
  writeFileSync(join(dados, 'config.json'), '{ quebrado')
  const q = await subir({}, dados)
  try { assert.equal((await q.pedir('/acao/fila', { metodo: 'POST', fora: false, headers: { ...POST, origin: origem(q) }, corpo: 'acao=pausar' })).status, 409, 'config quebrada = somente tela, como no robô') } finally { q.filho.kill() }
})
