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
import { readFileSync } from 'node:fs'
import { portaLivre } from './porta_livre.mjs'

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
// Andamento de mentira: o do PainelRobô (PAINEL_ANDAMENTO) e o de um projeto (<pasta>/local/progresso/painel.json).
const arqAnd = join(raiz, 'andamento-geral.json')
const dadosAnd = { concluidas: 3, tarefas: [{ nome: 'Tarefa de teste', situacao: 'trabalhando', percentual: 50 }, { nome: 'Outra', situacao: 'fila', percentual: 0 }] }
writeFileSync(arqAnd, JSON.stringify(dadosAnd))
mkdirSync(join(semControle, 'local', 'progresso'), { recursive: true })
writeFileSync(join(semControle, 'local', 'progresso', 'painel.json'), JSON.stringify(dadosAnd))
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
const PORTA = await portaLivre()
let filho
const pedir = (caminho, { metodo = 'GET', host = `127.0.0.1:${PORTA}` } = {}) => new Promise((ok, falha) => {
  const r = http.request({ host: '127.0.0.1', port: PORTA, path: caminho, method: metodo, headers: { host } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ status: res.statusCode, corpo: b, h: res.headers })) })
  r.on('error', falha); r.end()
})

before(async () => {
  filho = spawn(process.execPath, [join(aqui, 'painel-servidor.mjs')], { stdio: process.env.DEPURAR ? 'inherit' : 'ignore', env: { ...process.env, PAINEL_AO_VIVO: '0',
    PAINEL_PORTA: String(PORTA), PAINEL_ANDAMENTO: arqAnd, PAINEL_PROJETOS: join(raiz, 'projetos.json'), PAINEL_ROBO_DADOS: roboDir, PAINEL_ATIVIDADE: atividadeDir,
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
  assert.match(proj.corpo, /class="nv-ini" style="background:#336699;color:#[0-9A-F]{6}"[^>]*>F</)   // sem logo: a inicial na cor do projeto
  assert.match(geral.corpo, /Visão geral/)
  assert.match(fila.corpo, /<h1>Robô<\/h1>/)
  assert.equal((await pedir('/novo/p/nao-existe')).status, 404)
  assert.equal((await pedir('/novo/p/ficticio-um/?atualizar=1')).status, 302)
})

test('tema claro e escuro: CSS próprio com os tokens, o mesmo botão de tema e a barra de estado do robô com o chat', async () => {
  const css = await pedir('/novo.css')
  assert.equal(css.status, 200); assert.match(css.h['content-type'], /text\/css/); assert.equal(css.h['cache-control'], 'no-store')   // sem ?v= nunca guarda (com a versão certa: imutável, ver app.test.mjs)
  assert.match(css.corpo, /--s1:#F7F6F2/); assert.match(css.corpo, /--s1:#11171D/)
  assert.match(css.corpo, /@media \(prefers-color-scheme: dark\)\{:root\{/)
  const g = await pedir('/novo')
  assert.match(g.corpo, /<link rel="stylesheet" href="\/novo\.css\?v=[0-9a-f]{10}">/)
  assert.match(g.corpo, /id="tema"/); assert.match(g.corpo, /painelrobo-tema/)   // SCRIPT_TEMA e BOTAO_TEMA de marca/tema.mjs
  assert.match(g.corpo, /class="estbar est-[a-z]+"/)                          // barraEstadoHtml: o logo dos 4 estados
  assert.match(g.corpo, /Chat_IA/); assert.match(g.corpo, /id="chat"/)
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
  const antigos = new Set(['/acao/chat', '/acao/gerente', '/acao/fila', '/acao/ganchos', '/acao/resolvido', '/acao/proposta'])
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
  assert.match(p.corpo, /action="\/acao\/proposta"/); assert.match(p.corpo, />Pôr na fila</); assert.match(p.corpo, />Agora não</); assert.match(p.corpo, /Pausar gerente/)
  assert.doesNotMatch(p.corpo, /127\.0\.0\.1:8770/, 'as propostas não mandam para a porta do robô')
  assert.match(s.corpo, /não tem gerente ligado/)
  assert.match(g.corpo, /id="plano-dia"/); assert.match(g.corpo, /1 para decidir/)
})

test('fila: lições em quarentena e botões que levam à tela do robô (sem POST novo)', async () => {
  const f = await pedir('/novo/robo')
  assert.equal(f.status, 200)
  assert.match(f.corpo, /Lições para aprovar · 1/); assert.match(f.corpo, /proposta &lt;i&gt;nova&lt;\/i&gt;/)
  assert.match(f.corpo, /Aprovar \(na tela do robô\)/); assert.match(f.corpo, /Nova tarefa/)
  // o que só existe no computador do painel fica dentro de .so-local, com o motivo ao lado para quem entra de fora
  assert.match(f.corpo, /<span class="so-local"><a class="btn prim" href="http:\/\/127\.0\.0\.1:\d+\/#memoria"/); assert.match(f.corpo, /class="so-remoto mut"/)
  assert.match(f.corpo, /action="\/acao\/fila"/, 'pausar e ligar a fila são do painel')
  assert.doesNotMatch(f.corpo, /\(na tela do robô\)<\/a><a class="btn prim" href="http:\/\/127[^>]*>Nova tarefa<\/a>/)
  assert.match(f.corpo, /testes do &lt;b&gt;carrinho/)
  assert.doesNotMatch(f.corpo, /<form[^>]*action="\/(fila|robo|memoria)/)
})

/* ---------- auditoria do front ---------- */
const sem = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ')

test('"esperando": UMA regra e UMA fonte; o mesmo par aparece no topo, no seletor, na visão geral, no cartão e no projeto', async () => {
  // fixture: com-logo tem 1 decisão (CONTROLE.md) + 1 pergunta do gerente + 1 aprovação de sessão = 3 suas; a fila tem 1 tarefa travada = +1 no total
  const g = await pedir('/novo'), p = await pedir('/novo/p/logo-cia'), v = await pedir('/novo/p/ficticio-um'), f = await pedir('/novo/robo')
  assert.match(sem(g.corpo), /Esperando por você · 3 suas, 4 no total/)
  assert.match(g.corpo, /3 suas, 4 no total/)                                   // topo (barra) e resumo da página
  for (const r of [g, f, p]) assert.match(r.corpo, /class="estsub"[^>]*>3 suas, 4 no total</)   // o topo é o mesmo em todas as páginas
  assert.match(g.corpo, /Visão geral<\/span><span class="info am">3 suas, 4 no total</)        // seletor: linha da visão geral
  assert.match(g.corpo, /href="\/novo\/p\/logo-cia"[^>]*>[\s\S]*?<span class="info am">3 suas</)  // seletor: o projeto (3 suas, nada na fila dele)
  assert.match(g.corpo, /<span class="selo am">3 suas<\/span>/)                                  // cartão do projeto
  assert.match(sem(p.corpo), /Esperando por você · 3 suas/)                                // página do projeto = o mesmo recorte
  assert.match(sem(v.corpo), /Nada esperando por você agora/)
  assert.match(v.corpo, /<span class="info">em dia<\/span>/)
  assert.match(g.corpo, /Na fila do robô · só contam no total \(1\)/)                           // a tarefa travada fica separada
  assert.match(g.corpo, /“Suas” são as coisas que só você decide/)                         // a regra, explicada (nos detalhes técnicos)
  assert.match(g.corpo, /<p class="nota tec">“Suas”/)
  // as linhas mostradas = os números
  const linhas = (h) => (h.match(/<div class="li"><span class="selo bco">/g) || []).length
  assert.equal(linhas(g.corpo), 4)
  assert.equal(JSON.stringify([...g.corpo.matchAll(/<span class="selo bco">([^<]+)</g)].map((m) => m[1]).sort()), JSON.stringify(['aprovação', 'decisão', 'pergunta', 'travou']))
})

test('/novo/p/<apelido>/graficos: 200, mesma barra, fases com percentual; projeto com página de gráficos mostra a página embutida', async () => {
  const r = await pedir('/novo/p/logo-cia/graficos')
  assert.equal(r.status, 200); assert.match(r.corpo, /<h1>Gráficos e fases<\/h1>/)
  assert.match(r.corpo, /class="estbar est-/); assert.match(r.corpo, /id="chat"/)
  assert.match(r.corpo, /aria-current="page">Gráficos e fases</); assert.match(r.corpo, /href="\/novo\/p\/logo-cia\/graficos"/)
  assert.match(r.corpo, />50%</); assert.match(r.corpo, /Fases do plano/)
  assert.match(r.h['content-security-policy'], /frame-src 'self'/)
  assert.equal((await pedir('/novo/p/ficticio-um/graficos')).status, 200)
  assert.equal((await pedir('/novo/p/nao-existe/graficos')).status, 404)
  assert.doesNotMatch((await pedir('/novo/p/ficticio-um')).corpo, /href="\/novo\/p\/ficticio-um\/graficos"/)   // sem plano nem página de gráficos: sem o link
  const g = await pedir('/novo/p/logo-cia')
  assert.match(g.corpo, /href="\/novo\/p\/logo-cia\/graficos"/); assert.doesNotMatch(g.corpo, /href="\/p\/logo-cia\/graficos"/)   // nunca leva à tela antiga
})

test('modo simples por padrão (chave própria) e linha técnica / "como foi contado" só nos detalhes técnicos', async () => {
  const p = await pedir('/novo/p/logo-cia')
  assert.match(p.corpo, /painel-novo-modo/); assert.doesNotMatch(p.corpo, /localStorage\.getItem\('painel-modo'\)/)
  assert.match(p.corpo, /<span class="simp">[^<]*<\/span><span class="tec">/)   // o subtítulo simples e a linha técnica (repositório, main, CI) separados
  assert.doesNotMatch(p.corpo, /<p class="nv-sub"><code>/)
  for (const m of p.corpo.matchAll(/(Contado pelo|Contado pelo plano|arquivo de estado)[^<]*/g)) {
    const antes = p.corpo.slice(Math.max(0, m.index - 400), m.index)
    assert.match(antes, /class="(sub|nota) tec"[^>]*>(?:(?!<\/(span|p)>)[\s\S])*$/, 'explicação de contagem fora dos detalhes técnicos: ' + m[0].slice(0, 40))
  }
  const css = (await pedir('/novo.css')).corpo
  assert.match(css, /html:not\(\.tecnico\) \.tec\{display:none!important\}/)
})

test('menu de projetos sem bolinhas, por cima de tudo (a faixa animada tem recorte próprio) e escala de letras única', async () => {
  const css = readFileSync(join(aqui, 'app', 'novo.css'), 'utf8')
  assert.match(css, /\.nv \.nv-lista ul\{[^}]*list-style:none/)
  assert.match(css, /\.nv-lista\{position:absolute;z-index:50/)
  assert.doesNotMatch(css.replace(/\.nv-barra \.estbar\{[^}]*overflow:visible[^}]*\}/, ''), /\.estbar\{[^}]*overflow:hidden/)
  const { CSS_ESTADO } = await import('./estado_robo.mjs')
  assert.doesNotMatch(CSS_ESTADO.split('\n').find((l) => l.startsWith('.estbar{')), /overflow:hidden/)
  assert.match(CSS_ESTADO, /\.eststripe-box\{[^}]*overflow:hidden/)
  const tam = new Set([...css.matchAll(/font(?:-size)?:(?:[0-9]{3} )?([0-9.]+)px/g)].map((m) => m[1]))
  for (const x of tam) assert.ok(['12', '14', '16', '20', '28'].includes(x), 'tamanho fora da escala: ' + x)
  const g = await pedir('/novo/p/logo-cia')
  for (const m of g.corpo.matchAll(/font-size:([0-9.]+)px/g)) assert.ok(['12', '14', '16', '20', '28'].includes(m[1]), 'inline fora da escala: ' + m[1])
  const menu = g.corpo.match(/<div class="nv-lista">[\s\S]*?<\/ul>/)[0]
  assert.doesNotMatch(menu, /•/)
})

test('celular: o topo tem botão de menu (sem script) com tudo dentro; botão de avisos fica dentro do menu', async () => {
  const g = await pedir('/novo')
  assert.match(g.corpo, /<input type="checkbox" id="nv-mt" class="nv-mt" aria-label="Abrir o menu/)
  const menu = g.corpo.match(/<div class="estmenu">([\s\S]*?)<\/div><\/div><\/div><div class="estresumo"/)
  assert.ok(menu, 'bloco do menu')
  for (const c of ['href="#chat"', 'class="nv-sel"', 'class="nv-nav"', 'id="avisos-tela"', 'id="tema"']) assert.ok(menu[1].includes(c), c)
  const css = readFileSync(join(aqui, 'app', 'novo.css'), 'utf8') + readFileSync(join(aqui, 'estado_robo.mjs'), 'utf8')
  assert.match(css, /max-width:600px/); assert.match(css, /\.nv a:not\(\.pula\)[^{]*\{min-height:44px\}/)
})

test('Pronto e Decisões de hoje usam o mesmo visual de recolher/expandir (classe rec)', async () => {
  const p = await pedir('/novo/p/logo-cia')
  assert.match(p.corpo, /<details class="card pronto rec" id="pronto" data-lembrar="novo-pronto"/)
  const css = readFileSync(join(aqui, 'app', 'novo.css'), 'utf8')
  assert.match(css, /\.nv details\.rec>summary::before\{content:"▸"/)
})

test('o bloco Andamento é o primeiro em todas as telas (geral, projeto, gráficos, robô, atividade)', async () => {
  for (const c of ['/novo', '/novo/p/ficticio-um', '/novo/p/ficticio-um/graficos', '/novo/robo', '/novo/atividade', '/novo/p/ficticio-um/atividade']) {
    const r = await pedir(c)
    assert.equal(r.status, 200, c)
    assert.match(r.corpo, /geral 7\d% /, c)                       // (3×100+50)/5 = 70
    const i = r.corpo.indexOf('id="andamento"'), t = r.corpo.indexOf('<h1'), j = r.corpo.search(/id="esperando"|id="aprovacoes"|aria-label="Gráficos do projeto"|aria-label="Fila"/)
    assert.ok(i > 0 && i > t && (j < 0 || i < j), `Andamento deve vir logo depois do título, antes do resto, em ${c}`)
  }
})

test('o bloco Andamento sabe de quem é e a atualização automática não troca de projeto', async () => {
  const tela = await pedir('/novo/p/ficticio-um')
  assert.match(tela.corpo, /id="andamento"[^>]*data-p="ficticio-um"/)
  const api = JSON.parse((await pedir('/api/andamento?p=ficticio-um')).corpo)
  assert.match(api.html, /data-p="ficticio-um"/)
  const geral = JSON.parse((await pedir('/api/andamento')).corpo)
  assert.doesNotMatch(geral.html, /anx-grupo/)          // sem projetos de outros misturados
})
