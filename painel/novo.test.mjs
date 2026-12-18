/* Testes da tela nova (/novo, /novo/p/<apelido>, /novo/robo): sobe o servidor de verdade numa porta de teste, com
   projetos inventados e pastas temporárias (nada real). Só GET; nenhum POST novo; o que vem de arquivos é escapado. */
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import http from 'node:http'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = mkdtempSync(join(tmpdir(), 'novo-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const gitInit = (p) => { for (const a of [['init', '-q', '-b', 'main'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'inicio']]) spawnSync('git', a, { cwd: p }) }

const semControle = sub('sem-controle'); gitInit(semControle)
const comLogo = sub('com-logo'); gitInit(comLogo)
writeFileSync(join(comLogo, 'CONTROLE.md'), '## Esperando por você\n- **<img src=x onerror=alert(1)>** — decidir <script>alert(2)</script> & "aspas"\n## Trabalhando agora\n- nada\n## Já decidido\n- nada\n')
writeFileSync(join(comLogo, 'PLANO.md'), '### Fase 1 — Início\n1. item um [x]\n2. item dois\n### Fase 2 — Depois\n1. item\n')
sub('logos')
// PNG mínimo de 1x1
writeFileSync(join(raiz, 'logos', 'x.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))
writeFileSync(join(raiz, 'projetos.json'), JSON.stringify({ projetos: [
  { nome: 'Ficticio Um', apelido: 'ficticio-um', pasta: semControle, cor: '#336699', buscarNovidades: false },
  { nome: 'Logo & Cia', apelido: 'logo-cia', gerente: true, pasta: comLogo, controle: 'CONTROLE.md', plano: 'PLANO.md', logo: 'logos/x.png', cor: '#993366', buscarNovidades: false },
] }))
const atividadeDir = sub('atividade'), gerenteDir = sub('gerente')
const agora = new Date()
const hojeISO = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`
mkdirSync(join(gerenteDir, hojeISO), { recursive: true })
writeFileSync(join(gerenteDir, hojeISO, 'logo-cia.json'), JSON.stringify({ ok: true, quando: agora.toISOString(), custoUSD: 0.5, custoDiaUSD: 0.5,
  tarefas: [{ prioridade: 'ALTA', titulo: '<script>alert(3)</script> tarefa', fase: '1', item: 'item', porque: 'porque <b>x</b>', escopo: ['src/**'], maxArquivos: 3 }, { prioridade: 'MEDIA', titulo: 'Já na fila', item: 'i', porque: 'p', escopo: ['a'], maxArquivos: 2, estado: 'na fila', sozinho: true, filaId: 'T9' }],
  perguntas: [{ texto: 'Qual banco <i>recebe</i>?', sugestao: 'Perguntar' }] }))
writeFileSync(join(atividadeDir, 'eventos.jsonl'), JSON.stringify({ hora: agora.toISOString(), evento: 'PermissionRequest', session_id: 'abcdef123456', agent_id: null, agent_type: null, ferramenta: 'Bash<x>', id_uso: null, pasta: comLogo, projeto: 'com-logo', descricao: null }) + '\n')
const roboDir = sub('robo')
mkdirSync(join(roboDir, 'estado'), { recursive: true })
writeFileSync(join(roboDir, 'FILA_ATUAL.md'), '- [ ] T1 | ALTA | Area: geral | Depende: nenhuma | Pasta: ficticio | testes do <b>carrinho</b>\n- [!] T2 | MEDIA | Area: x | Depende: nenhuma | Pasta: ficticio | travou aqui\n  - MOTIVO: 9 arquivos\n')
writeFileSync(join(roboDir, 'DESCOBERTAS.md'), '# Memória\n- [global] lição aprovada ok  (T0, 01/01)\n')
writeFileSync(join(roboDir, 'estado', 'descobertas_pendentes.json'), JSON.stringify([{ chave: 'k', texto: 'proposta <i>nova</i>', area: 'global', tarefa: 'T1', quando: Date.now() }]))
const PORTA = 8700 + Math.floor(Math.random() * 90)
let filho
const pedir = (caminho, { metodo = 'GET', host = `127.0.0.1:${PORTA}` } = {}) => new Promise((ok, falha) => {
  const r = http.request({ host: '127.0.0.1', port: PORTA, path: caminho, method: metodo, headers: { host } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ status: res.statusCode, corpo: b, h: res.headers })) })
  r.on('error', falha); r.end()
})

before(async () => {
  filho = spawn(process.execPath, [join(aqui, 'painel-servidor.mjs')], { stdio: 'ignore', env: { ...process.env,
    PAINEL_PORTA: String(PORTA), PAINEL_PROJETOS: join(raiz, 'projetos.json'), PAINEL_ROBO_DADOS: roboDir, PAINEL_ATIVIDADE: atividadeDir,
    PAINEL_PROGRESSO: sub('progresso'), PAINEL_GERENTE_DADOS: gerenteDir, CHAT_DADOS: sub('chat'), PAINEL_RESOLVIDOS: sub('resolvidos') } })
  for (let i = 0; i < 50; i++) { try { await pedir('/novo.css'); return } catch { await new Promise((r) => setTimeout(r, 200)) } }
  throw new Error('servidor de teste não subiu')
})
after(() => { filho?.kill() })

test('as 3 rotas respondem 200 com projeto inventado, sem CONTROLE.md e sem logo (inicial colorida)', async () => {
  const geral = await pedir('/novo'), proj = await pedir('/novo/p/ficticio-um'), fila = await pedir('/novo/robo')
  for (const r of [geral, proj, fila]) { assert.equal(r.status, 200); assert.match(r.h['content-type'], /text\/html/) }
  assert.match(proj.corpo, /<h1>.*Ficticio Um/)
  assert.match(proj.corpo, /Este projeto não tem CONTROLE\.md/)
  assert.match(proj.corpo, /class="nv-ini" style="background:#336699"[^>]*>F</)   // sem logo: a inicial na cor do projeto
  assert.match(geral.corpo, /Visão geral/)
  assert.match(fila.corpo, /<h1>Robô<\/h1>/)
  assert.equal((await pedir('/novo/p/nao-existe')).status, 404)
  assert.equal((await pedir('/novo/p/ficticio-um/?atualizar=1')).status, 302)
})

test('tema claro e escuro: CSS próprio com os tokens, o mesmo botão de tema e a barra de estado do robô com o chat', async () => {
  const css = await pedir('/novo.css')
  assert.equal(css.status, 200); assert.match(css.h['content-type'], /text\/css/); assert.match(css.h['cache-control'], /max-age/)
  assert.match(css.corpo, /--s1:#F7F6F2/); assert.match(css.corpo, /--s1:#11171D/)
  assert.match(css.corpo, /@media \(prefers-color-scheme: dark\)\{:root\{/)
  const g = await pedir('/novo')
  assert.match(g.corpo, /<link rel="stylesheet" href="\/novo\.css">/)
  assert.match(g.corpo, /id="tema"/); assert.match(g.corpo, /painelrobo-tema/)   // SCRIPT_TEMA e BOTAO_TEMA de marca/tema.mjs
  assert.match(g.corpo, /class="estbar est-[a-z]+"/)                          // barraEstadoHtml: o logo dos 4 estados
  assert.match(g.corpo, /Conversar com o robô/); assert.match(g.corpo, /id="chat"/)
  assert.match(g.h['content-security-policy'], /style-src 'self' 'unsafe-inline'/)
  assert.match(g.h['content-security-policy'], /script-src 'nonce-/)
})

test('logo do projeto: o mesmo de hoje, com alt; modo simples/detalhes (classe tec) continua', async () => {
  const p = await pedir('/novo/p/logo-cia')
  assert.match(p.corpo, /<img class="nv-img" src="\/logo\/logos\/x\.png" alt="Logo &amp; Cia">/)
  assert.match(p.corpo, /<button id="modo"/); assert.match(p.corpo, /class="[^"]*\btec\b/)
  assert.match(p.corpo, /Fases do plano/)
  assert.match(p.corpo, />50%</)   // fase 1 com item marcado: 1 de 2 itens = 50%; a fase 2 sem marca fica "—"
})

test('dados de arquivos são escapados (nada de HTML solto)', async () => {
  for (const c of ['/novo', '/novo/p/logo-cia']) {
    const r = await pedir(c)
    assert.doesNotMatch(r.corpo, /<img src=x onerror/); assert.doesNotMatch(r.corpo, /<script>alert/)
    assert.match(r.corpo, /&lt;img src=x onerror=alert\(1\)&gt;/)
  }
})

test('nenhum POST novo: só GET nas rotas novas e só formulários que já existiam', async () => {
  for (const c of ['/novo', '/novo/p/ficticio-um', '/novo/robo', '/novo.css']) assert.equal((await pedir(c, { metodo: 'POST' })).status, 404)
  const antigos = new Set(['/acao/chat', '/acao/gerente', '/acao/ganchos', '/acao/resolvido'])
  for (const c of ['/novo', '/novo/p/logo-cia', '/novo/robo']) {
    const r = await pedir(c)
    for (const m of r.corpo.matchAll(/<form[^>]*action="([^"]+)"/g)) assert.ok(antigos.has(m[1]), `formulário novo: ${m[1]}`)
  }
  assert.equal((await pedir('/novo', { host: 'evil.example' })).status, 403)
})

test('atividade: geral e por projeto respondem 200; aprovação pendente aparece só no projeto dono; escapado', async () => {
  const g = await pedir('/novo/atividade'), p = await pedir('/novo/p/logo-cia/atividade'), v = await pedir('/novo/p/ficticio-um/atividade')
  for (const r of [g, p, v]) assert.equal(r.status, 200)
  assert.match(g.corpo, /Aprovações pendentes · 1/); assert.match(p.corpo, /Aprovações pendentes · 1/)
  assert.match(p.corpo, /Bash&lt;x&gt;/); assert.doesNotMatch(p.corpo, /Bash<x>/)
  assert.match(v.corpo, /Aprovações pendentes · 0/)          // atividade vazia para este projeto
  assert.match(v.corpo, /Nenhuma sessão trabalhando agora/)
  assert.match(g.corpo, /href="\/novo\/atividade"/)
  assert.equal((await pedir('/novo/p/nao-existe/atividade')).status, 404)
})

test('plano do dia: projeto com gerente mostra propostas, estados, pergunta; sem gerente avisa; links, sem POST novo', async () => {
  const p = await pedir('/novo/p/logo-cia'), s = await pedir('/novo/p/ficticio-um'), g = await pedir('/novo')
  assert.match(p.corpo, /id="gerente"/); assert.match(p.corpo, /Plano do dia/)
  assert.match(p.corpo, /&lt;script&gt;alert\(3\)&lt;\/script&gt; tarefa/); assert.doesNotMatch(p.corpo, /<script>alert\(3\)/)
  assert.match(p.corpo, /pôs sozinho na fila/); assert.match(p.corpo, /Qual banco &lt;i&gt;recebe/)
  assert.match(p.corpo, /Pôr na fila \(na tela do robô\)/); assert.match(p.corpo, /Pausar gerente/)
  assert.match(s.corpo, /não tem gerente ligado/)
  assert.match(g.corpo, /id="plano-dia"/); assert.match(g.corpo, /1 esperando você/)
})

test('fila: lições em quarentena e botões que levam à tela do robô (sem POST novo)', async () => {
  const f = await pedir('/novo/robo')
  assert.equal(f.status, 200)
  assert.match(f.corpo, /Lições para aprovar · 1/); assert.match(f.corpo, /proposta &lt;i&gt;nova&lt;\/i&gt;/)
  assert.match(f.corpo, /Aprovar \(na tela do robô\)/); assert.match(f.corpo, /Nova tarefa/)
  assert.match(f.corpo, /testes do &lt;b&gt;carrinho/)
  assert.doesNotMatch(f.corpo, /<form[^>]*action="\/(fila|robo|memoria)/)
})
