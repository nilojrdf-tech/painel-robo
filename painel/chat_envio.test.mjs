/* Chat: envio sem perder mensagem. Servidor de verdade (porta livre), Claude falso, dados temporários. */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { portaLivre } from './porta_livre.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = mkdtempSync(join(tmpdir(), 'chat-envio-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const pastaProj = sub('proj')
writeFileSync(join(pastaProj, 'PLANO.md'), '### Fase 1 — Login: em andamento\n- [ ] tela\n')
writeFileSync(join(pastaProj, 'CONTROLE.md'), '## Esperando você\n- Nada\n')
const projetos = join(raiz, 'projetos.json')
writeFileSync(projetos, JSON.stringify({ projetos: [{ nome: 'Teste', apelido: 'teste', pasta: pastaProj, plano: 'PLANO.md', controle: 'CONTROLE.md', buscarNovidades: false }] }))
const lento = join(raiz, 'claude-lento.mjs')
writeFileSync(lento, `let e='';process.stdin.on('data',d=>e+=d).on('end',()=>{setTimeout(()=>console.log(JSON.stringify({result:JSON.stringify({resposta:'ok',resumo:null}),total_cost_usd:0,usage:{}})),2500)})\n`)

const filhos = []
async function subir(chatDados) {
  const porta = await portaLivre()
  const env = { ...process.env, PAINEL_PROJETOS: projetos, PAINEL_ROBO_DADOS: sub('rd' + porta), PAINEL_GERENTE_DADOS: sub('g' + porta), CHAT_DADOS: chatDados, PAINEL_AO_VIVO: '0', PAINEL_PORTA: String(porta), CLAUDE_CMD: `"${process.execPath}" "${lento}"` }
  const f = spawn(process.execPath, [join(aqui, 'painel-servidor.mjs')], { env, stdio: 'ignore' }); filhos.push(f)
  const base = `http://127.0.0.1:${porta}`
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/chat/geral.json')).ok) return base } catch { /* subindo */ } await new Promise((r) => setTimeout(r, 250)) }
  throw new Error('painel não subiu')
}
after(() => filhos.forEach((f) => { try { f.kill() } catch { /* ok */ } }))
const enviar = (base, corpo, { js = true } = {}) => fetch(base + '/acao/chat', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, ...(js ? { 'x-painel-fetch': '1' } : {}) }, body: new URLSearchParams(corpo).toString() })

test('aceitação: com script vem JSON ok; sem script continua 303 com redirect', async () => {
  const base = await subir(sub('chat-a'))
  const a = await enviar(base, { conversa: 'teste', texto: 'olá' })
  assert.equal(a.status, 200)
  assert.deepEqual(await a.json(), { ok: true })
  // espera a resposta terminar (2,5 s) e envia sem script
  for (let i = 0; i < 40; i++) { if (!(await (await fetch(base + '/chat/teste.json')).json()).pensando) break; await new Promise((r) => setTimeout(r, 250)) }
  const b = await enviar(base, { conversa: 'teste', texto: 'de novo', volta: '/p/teste' }, { js: false })
  assert.equal(b.status, 303)
  assert.equal(b.headers.get('location'), '/p/teste#chat')
})

test('recusa (ocupada): 409, motivo claro, nada novo gravado; sem script a página mostra o texto', async () => {
  const base = await subir(sub('chat-b'))
  assert.equal((await enviar(base, { conversa: 'teste', texto: 'primeira' })).status, 200)
  const r = await enviar(base, { conversa: 'teste', texto: 'segunda' })
  assert.equal(r.status, 409)
  const j = await r.json()
  assert.equal(j.ok, false); assert.equal(j.motivo, 'ocupada'); assert.match(j.texto, /NÃO foi enviada/)
  const p = await enviar(base, { conversa: 'teste', texto: 'terceira <b>x</b>' }, { js: false })
  assert.equal(p.status, 409)
  const html = await p.text()
  assert.match(html, /NÃO foi enviada/); assert.ok(html.includes('terceira &lt;b&gt;x&lt;/b&gt;'))
  const m = (await (await fetch(base + '/chat/teste.json')).json()).mensagens.filter((x) => x.tipo === 'dono')
  assert.deepEqual(m.map((x) => x.texto), ['primeira'])
})

test('erro de gravação: 500 com texto, nunca 303 nem ok', async () => {
  const pasta = sub('chat-erro'); mkdirSync(join(pasta, 'teste.jsonl'))   // o histórico é uma pasta: gravar falha (EISDIR)
  const base = await subir(pasta)
  const r = await enviar(base, { conversa: 'teste', texto: 'oi' })
  assert.equal(r.status, 500)
  const j = await r.json()
  assert.equal(j.ok, false); assert.equal(j.motivo, 'erro'); assert.match(j.texto, /NÃO foi enviada/)
  const p = await enviar(base, { conversa: 'teste', texto: 'oi' }, { js: false })
  assert.equal(p.status, 500)
})

test('continua recusando pedido de outra origem e mensagem vazia', async () => {
  const base = await subir(sub('chat-c'))
  const fora = await fetch(base + '/acao/chat', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://evil.example', 'x-painel-fetch': '1' }, body: 'conversa=teste&texto=oi' })
  assert.equal(fora.status, 403)
  assert.equal((await enviar(base, { conversa: 'teste', texto: '   ' })).status, 400)
})

/* ---- o script do navegador: o rascunho só some quando o servidor confirma ---- */
const { SCRIPT_ENVIO, painelChatHtml, MARCA_NONCE } = await import('./chat.mjs')
const enviarChat = new Function(`${SCRIPT_ENVIO}; return enviarChat`)()
function ambiente(resposta) {
  const guardado = { rascunho: 'minha mensagem' }, avisos = []; let cham = 0
  const o = { texto: { value: 'minha mensagem' }, storage: { removeItem: (k) => { delete guardado[k]; guardado.removido = k } }, chave: 'k', url: '/acao/chat', corpo: 'texto=x', aviso: (m) => avisos.push(m), ok: () => { cham++ },
    fetch: async (url, init) => { assert.equal(init.headers['x-painel-fetch'], '1'); if (resposta instanceof Error) throw resposta; return resposta } }
  return { o, avisos, guardado, n: () => cham }
}
const resp = (status, corpo) => ({ ok: status >= 200 && status < 300, status, json: async () => { if (corpo === undefined) throw new Error('sem json'); return corpo } })

test('rascunho: aceito limpa o campo e o armazenamento', async () => {
  const x = ambiente(resp(200, { ok: true }))
  assert.equal(await enviarChat(x.o), true)
  assert.equal(x.o.texto.value, ''); assert.equal(x.guardado.removido, 'k'); assert.equal(x.n(), 1)
})
test('rascunho: texto digitado durante o envio continua após a confirmação', async () => {
  const x = ambiente(resp(200, { ok: true }))
  let confirmar
  x.o.fetch = () => new Promise((resolve) => { confirmar = resolve })
  const envio = enviarChat(x.o)
  x.o.texto.value = 'próxima mensagem'
  confirmar(resp(200, { ok: true }))
  assert.equal(await envio, true)
  assert.equal(x.o.texto.value, 'próxima mensagem')
  assert.equal(x.guardado.removido, undefined)
  assert.equal(x.n(), 1)
})
test('rascunho: ocupada (409) mantém o texto e avisa que NÃO foi enviada', async () => {
  const x = ambiente(resp(409, { ok: false, motivo: 'ocupada', texto: 'A conversa está ocupada: sua mensagem NÃO foi enviada.' }))
  assert.equal(await enviarChat(x.o), false)
  assert.equal(x.o.texto.value, 'minha mensagem'); assert.equal(x.guardado.removido, undefined); assert.equal(x.n(), 0)
  assert.match(x.avisos.at(-1), /ocupada.*NÃO foi enviada/)
})
test('rascunho: erro 500, resposta sem JSON e falha de rede mantêm o texto', async () => {
  for (const r of [resp(500, { ok: false, texto: 'Erro ao gravar: NÃO foi enviada.' }), resp(500), resp(200), new Error('rede')]) {
    const x = ambiente(r)
    assert.equal(await enviarChat(x.o), false)
    assert.equal(x.o.texto.value, 'minha mensagem'); assert.match(x.avisos.at(-1), /NÃO foi enviada/)
  }
})
test('HTML: formulário simples (POST /acao/chat) e área de aviso continuam; script com nonce e sem apagar no submit', () => {
  const h = painelChatHtml({ conversa: 'geral' })
  assert.match(h, /<form class="enviar" method="post" action="\/acao\/chat">/)
  assert.match(h, /class="chaterro" role="alert" hidden/)
  assert.ok(h.includes(`<script nonce="${MARCA_NONCE}">`))
  assert.ok(!h.includes('sessionStorage.removeItem(ch)})'))
})
