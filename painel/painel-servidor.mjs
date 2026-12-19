#!/usr/bin/env node
/*
 * PainelRobô: o painel de vários projetos (lista no projetos.json, fora do git;
 * veja projetos.mjs).
 * Todas as páginas são geradas de novo a cada abertura (nunca ficam velhas):
 *   "/" (ou "/painel")             visão geral: um cartão por projeto e o robô. Recarrega a cada 30 s.
 *   "/p/<apelido>"                  o painel ÚTIL do projeto: o que fazer agora. Recarrega a cada 30 s.
 *                                   O git e o GitHub dela ficam guardados em memória por até 90 s (ver
 *                                   gerar_painel.mjs); "/p/<apelido>?atualizar=1" (botão "Atualizar") joga
 *                                   fora o guardado daquele projeto e volta para "/p/<apelido>".
 *   "/p/<apelido>/graficos"         a página de GRÁFICOS do projeto (campo "graficos"; "painelBonito" e
 *                                   "/implantacao" são nomes antigos que continuam valendo); pergunta
 *                                   a cada 30 s em ".../implantacao/versao" se mudou e só então recarrega.
 *   "/novo", "/novo/p/<apelido>", ".../graficos", "/novo/atividade", "/novo/robo"  a tela nova (em teste), ao lado da atual; "/novo.css" é o estilo dela.
 *   "/robo"                         a aba do robô: estado e fila lidos dos arquivos do robô, e a tela do
 *                                   app do robô num iframe quando o robô aceita esta origem.
 *   "/logo/<arquivo>"               os logos citados no projetos.json (só esses).
 *   "/marca/<arquivo>"              a marca do kit e as fontes (só painel/marca/*.svg e fontes/*.woff2).
 *   "/implantacao"                  atalho: leva aos gráficos do primeiro projeto que tem página bonita.
 *
 *   $env:PAINEL_PORTA=8777; node painel/painel-servidor.mjs     (sem PAINEL_PORTA, a porta é 8766)
 *
 * Segurança: só escuta em 127.0.0.1, confere o cabeçalho Host (403 se for outro), só aceita GET nas
 * rotas acima (o resto: 404), CSP com nonce em todo script, sem biblioteca nova (Node 18+). Endereço,
 * parâmetros e corpo do pedido não viram parâmetro de comando: o apelido só escolhe um projeto da lista.
 * Todo comando passa por leitura.mjs (só leitura). O único que escreve em .git é "git fetch origin
 * --quiet" (só baixa), que este servidor roda a cada 5 min em cada projeto do projetos.json.
 */
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ligarGanchos, desligarGanchos, guardarMensagem } from './ganchos.mjs'
import { atualizarAndamento } from '../ferramentas/andamento_auto.mjs'
import { dadosGeral, gerarPainel, barraParaPortal, paginaGeral, paginaRobo, buscarOrigem, aquecerPainel, invalidarPagina } from './gerar_painel.mjs'
import { paginaImplantacao, versaoImplantacao } from './implantacao.mjs'
import { definirPausaGerente } from './gerente_auto.mjs'
import { definirPausaFila, atualizarDecisoesDaPagina } from './estado_robo.mjs'
import { enviarDoDono, estadoDaConversa, conversaValida, marcarLido, MARCA_NONCE } from './chat.mjs'
import { varrerTudo } from './chat_avisos.mjs'
import { decidirCartao } from './chat_acoes.mjs'
import { marcarResolvido, desfazerResolvido } from './avisos.mjs'
import { lerProjetos, projetosParaBuscar, arquivoLogo, ARQ_PROJETOS } from './projetos.mjs'
import { arquivoMarca } from './marca/tema.mjs'
import { VERSAO } from './versao.mjs'
import { manifesto, SERVICE_WORKER, arquivoIcone, avisosDesde } from './app.mjs'
import { vigiarEmFilho } from './vigia.mjs'
import { lerAndamento, andamentoHtml, lerGrupos, gruposDosProjetos, andamentoDoProjeto } from './andamento.mjs'
import { paginaNovoGeral, paginaNovoProjeto, paginaNovoRobo, paginaNovoAtividade, paginaNovoGraficos } from './novo.mjs'
import { postDoPainel } from './origem_post.mjs'
import { enderecosExtras, hostPermitido } from './rede_privada.mjs'
import { validarPedido, gravarLayout, apagarLayout, LIMITES as LIM_LAYOUT } from './cartoes.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
// Porta: PAINEL_PORTA; senão "painel.porta" do projetos.json; senão 8766.
const portaDoJson = () => { try { return Number(JSON.parse(readFileSync(ARQ_PROJETOS, 'utf8').replace(/^\uFEFF/, '')).painel?.porta) || 0 } catch { return 0 } }
const PORTA = Number(process.env.PAINEL_PORTA) || portaDoJson() || 8766
const ORIGEM = `http://127.0.0.1:${PORTA}`
const FETCH_MS = 5 * 60_000
// Rede privada (Tailscale): PAINEL_TAILSCALE_IP liga um segundo endereço de escuta; só IP da faixa do Tailscale.
const EXTRAS = enderecosExtras(process.env.PAINEL_TAILSCALE_IP)
const hostOk = (h) => hostPermitido(h, PORTA, EXTRAS)
const BASE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' }
const csp = (nonce, extra = '') => `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'${extra}`

// A tela nova (em teste) tem CSS próprio, servido daqui (com cache); a CSP deixa só este arquivo e o estilo da própria página.
const cspNovo = (nonce, extra = '') => csp(nonce, extra).replace("style-src 'unsafe-inline'", "style-src 'self' 'unsafe-inline'") + "; manifest-src 'self'; worker-src 'self'; frame-src 'self'"
let cssNovo = null
// Arquivos de visual: com ?v=<versão> o navegador guarda para sempre (o endereço muda a cada versão); sem ?v=, nunca guarda.
const cacheV = (comV) => (comV ? 'public, max-age=31536000, immutable' : 'no-store')
function texto(res, codigo, t) { res.writeHead(codigo, { ...BASE, 'content-type': 'text/plain; charset=utf-8' }); res.end(t) }
// O painel do chat traz scripts com a marca MARCA_NONCE; aqui ela vira o nonce desta resposta (a CSP só deixa rodar script com ele).
function pagina(res, html, cabecalho) {
  const nonce = /script-src 'nonce-([^']+)'/.exec(cabecalho)?.[1]
  res.writeHead(200, { ...BASE, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': cabecalho }); res.end(nonce ? html.split(MARCA_NONCE).join(nonce) : html)
}

// Atende um pedido. Qualquer erro aqui dentro é apanhado por quem chama (logo abaixo): o painel nunca cai por causa de um pedido.
async function atender(req, res) {
  if (!hostOk(req.headers.host)) return texto(res, 403, 'host não permitido')
  let rota, atualizar = false, lido = false, embutido = false, comV = false
  try { const u = new URL(req.url, 'http://x'); rota = decodeURIComponent(u.pathname); atualizar = u.searchParams.get('atualizar') === '1'; lido = u.searchParams.get('lido') === '1'; embutido = u.searchParams.get('embutido') === '1'; comV = u.searchParams.get('v') === VERSAO.id } catch { rota = null }
  // ÚNICA ação que grava (exceção à regra "o painel só lê"; ver PLANO_MESTRE.md): ligar ou desligar os
  // ganchos de atividade. Só aceita formulário vindo da própria página do painel (Origin igual, mesmo site).
  if (req.method === 'POST' && rota === '/acao/ganchos') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const acao = p.get('acao')
    const volta = /^\/[\w\/-]{0,80}$/.test(p.get('volta') || '') ? p.get('volta') : '/'
    let r
    try { r = acao === 'ligar' ? ligarGanchos() : acao === 'desligar' ? desligarGanchos() : { ok: false, texto: 'ação desconhecida' } }
    catch (e) { r = { ok: false, texto: e.message } }
    guardarMensagem(r)
    res.writeHead(303, { ...BASE, location: volta }); return res.end()
  }
  // Cartões móveis da tela nova: grava só a ordem e o tamanho dos cartões de UMA página em local/painel/layouts.json
  // (ou apaga, no "Voltar ao padrão"). Corpo JSON pequeno e validado (só ids conhecidos, números limitados).
  if (req.method === 'POST' && rota === '/acao/layout') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > LIM_LAYOUT.maxCorpo) return texto(res, 413, 'pedido grande demais') }
    const v = validarPedido(corpo, lerProjetos().lista.map((x) => x.apelido))
    if (!v.ok) return texto(res, 400, v.motivo)
    let r
    try { r = v.apagar ? apagarLayout(v.pagina) : gravarLayout(v.pagina, v.layout) }
    catch (e) { return texto(res, 500, 'não consegui gravar: ' + e.message) }
    if (!r.ok) return texto(res, 400, r.motivo)
    res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8' }); return res.end('{"ok":true}')
  }
  // Segunda exceção, também só sobre o próprio PainelRobô: pausar/ligar o gerente DE UM PROJETO (cria ou apaga
  // local/gerente/PAUSAR-<apelido>). Mesma checagem de Origin da ação dos ganchos.
  if (req.method === 'POST' && rota === '/acao/gerente') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const acao = p.get('acao')
    const volta = /^\/[\w\/-]{0,80}$/.test(p.get('volta') || '') ? p.get('volta') : '/'
    let r
    try { r = acao === 'pausar' || acao === 'ligar' ? definirPausaGerente(String(p.get('apelido') || ''), acao === 'pausar', lerProjetos().lista) : { ok: false, texto: 'ação desconhecida' } }
    catch (e) { r = { ok: false, texto: e.message } }
    if (!r.ok) return texto(res, 400, r.texto)
    res.writeHead(303, { ...BASE, location: volta }); return res.end()
  }
  // Pausar/ligar a FILA do robô (cria ou apaga o PAUSAR na pasta de dados dele). Mesma checagem de Origin.
  if (req.method === 'POST' && rota === '/acao/fila') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const acao = p.get('acao')
    const volta = /^\/[\w\/-]{0,80}$/.test(p.get('volta') || '') ? p.get('volta') : '/'
    if (acao !== 'pausar' && acao !== 'ligar') return texto(res, 400, 'ação desconhecida')
    try { definirPausaFila(acao === 'pausar') } catch (e) { return texto(res, 500, 'não consegui: ' + e.message) }
    res.writeHead(303, { ...BASE, location: volta }); return res.end()
  }
  // Quarta exceção, só em local/chat do PainelRobô: o dono manda uma mensagem ao robô (chat, etapa 1: só conversa).
  // Mesma checagem de Origin; corpo de até 8 KB; a resposta é gerada em segundo plano e a página volta com o chat aberto.
  if (req.method === 'POST' && rota === '/acao/chat') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 8192) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const volta = /^\/[\w\/-]{0,80}$/.test(p.get('volta') || '') ? p.get('volta') : '/'
    const lista = lerProjetos().lista
    const conversa = String(p.get('conversa') || '')
    if (!conversaValida(conversa, lista)) return texto(res, 400, 'conversa desconhecida')
    const r = enviarDoDono(conversa, String(p.get('texto') || ''), { lista })
    if (!r.ok && r.motivo === 'mensagem vazia') return texto(res, 400, r.motivo)
    // Ocupado (já está respondendo): não grava de novo; a página mostra "Pensando…".
    res.writeHead(303, { ...BASE, location: volta + '#chat' }); return res.end()
  }
  // Quinta exceção (chat, etapa 2): o dono decide um cartão do chat ("Confirmar" ou "Cancelar"). Só vale por este botão:
  // texto digitado no chat nunca confirma nada. Mesma checagem de Origin.
  if (req.method === 'POST' && rota === '/acao/chat-cartao') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 2048) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const volta = /^\/[\w\/-]{0,80}$/.test(p.get('volta') || '') ? p.get('volta') : '/'
    const lista = lerProjetos().lista
    const conversa = String(p.get('conversa') || '')
    const decisao = String(p.get('decisao') || '')
    if (!conversaValida(conversa, lista)) return texto(res, 400, 'conversa desconhecida')
    if (!['confirmar', 'cancelar'].includes(decisao)) return texto(res, 400, 'decisão inválida')
    const r = await decidirCartao(conversa, String(p.get('id') || '').slice(0, 64), decisao, { lista })
    if (r.naoAchou) return texto(res, 404, r.motivo)
    res.writeHead(303, { ...BASE, location: volta + '#chat' }); return res.end()
  }
  // Terceira exceção, também só em local/painel do PainelRobô: marcar um aviso como "já resolvi" (só esconde
  // na tela; nada muda nos arquivos dos projetos) e desfazer. Mesma checagem de Origin.
  if (req.method === 'POST' && rota === '/acao/resolvido') {
    if (!postDoPainel(req.headers, PORTA, EXTRAS)) return texto(res, 403, 'pedido recusado: só vale clicando no painel')
    let corpo = ''
    for await (const c of req) { corpo += c; if (corpo.length > 4096) return texto(res, 413, 'pedido grande demais') }
    const p = new URLSearchParams(corpo)
    const volta = /^\/[\w\/-]{0,80}$/.test(p.get('volta') || '') ? p.get('volta') : '/'
    const acao = p.get('acao')
    try {
      if (acao === 'marcar') {
        const apelido = String(p.get('apelido') || '')
        if (!lerProjetos().lista.some((x) => x.apelido === apelido)) return texto(res, 400, 'projeto desconhecido')
        const titulo = String(p.get('titulo') || '').slice(0, 600)
        if (!titulo.trim()) return texto(res, 400, 'aviso vazio')
        marcarResolvido(apelido, titulo, String(p.get('texto') || '').slice(0, 1500))
      } else if (acao === 'desfazer') {
        if (!desfazerResolvido(String(p.get('chave') || '').slice(0, 400))) return texto(res, 400, 'marcação não encontrada')
      } else return texto(res, 400, 'ação desconhecida')
    } catch (e) { return texto(res, 500, 'não consegui gravar: ' + e.message) }
    res.writeHead(303, { ...BASE, location: volta }); return res.end()
  }
  if (req.method !== 'GET' || !rota) return texto(res, 404, 'não encontrado')
  const { lista } = lerProjetos()
  // Só leitura da conversa (para a tela atualizar sem recarregar): mesma origem.
  const mc = /^\/chat\/([a-z0-9-]{1,31})\.json$/.exec(rota)
  if (mc) {
    const site = req.headers['sec-fetch-site']
    if (site && site !== 'same-origin') return texto(res, 403, 'pedido recusado')
    if (!conversaValida(mc[1], lista)) return texto(res, 404, 'não encontrado')
    // ?lido=1: o dono abriu o chat; marca as mensagens do robô como lidas (só grava local/chat/lidos.json).
    if (lido) { try { marcarLido(mc[1]) } catch { /* sem como marcar */ } }
    res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify(estadoDaConversa(mc[1])))
  }
  // TELA PRINCIPAL (18/12/2026, "pode trocar" do dono): a tela nova (/novo) é a principal. A antiga fica guardada em
  // /antigo e /antigo/p/<apelido>. Para VOLTAR à antiga como principal, sem mexer no código: crie o arquivo
  // local/painel/TELA-ANTIGA (pode estar vazio) e recarregue; apague-o para voltar à nova.
  const antigaPrincipal = existsSync(process.env.PAINEL_TELA_ANTIGA || join(aqui, '..', 'local', 'painel', 'TELA-ANTIGA'))
  const ir = (destino) => { res.writeHead(302, { ...BASE, location: destino }); return res.end() }
  try {
    if (!antigaPrincipal) {
      if (rota === '/' || rota === '/painel') return ir('/novo')
      if (rota === '/robo') return ir('/novo/robo')
      const mp = /^\/p\/([a-z0-9-]+)\/?$/.exec(rota)
      if (mp && !atualizar) return ir(`/novo/p/${mp[1]}`)
    }
    if (rota === '/antigo' || rota === '/antigo/') rota = '/painel-antigo'
    const ma = /^\/antigo\/p\/([a-z0-9-]+)\/?$/.exec(rota)
    if (ma) rota = `/p-antigo/${ma[1]}`
    const prefixoAntigo = ma || antigaPrincipal ? (antigaPrincipal ? '' : '/antigo') : ''
    if (rota === '/' || rota === '/painel' || rota === '/painel-antigo') {
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaGeral({ nonce, arquivo: ARQ_PROJETOS }), csp(nonce, "; connect-src 'self'"))
    }
    if (rota === '/app.webmanifest') {
      res.writeHead(200, { 'cache-control': cacheV(comV), 'x-content-type-options': 'nosniff', 'content-type': 'application/manifest+json; charset=utf-8' })
      return res.end(JSON.stringify(manifesto()))
    }
    if (rota === '/sw.js') {
      res.writeHead(200, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': 'text/javascript; charset=utf-8', 'service-worker-allowed': '/',
      })
      return res.end(SERVICE_WORKER)
    }
    // O navegador pede /favicon.ico sozinho; sem isto aparecia um 404 no console de toda página sem <link rel="icon">.
    if (rota === '/favicon.ico') {
      const abs = arquivoIcone('icone-192.png')
      if (!abs) return texto(res, 404, 'não encontrado')
      const dados = readFileSync(abs)
      res.writeHead(200, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': 'image/png' })
      return res.end(dados)
    }
    if (rota.startsWith('/app/icones/')) {
      const abs = arquivoIcone(rota.slice('/app/icones/'.length))
      if (!abs) return texto(res, 404, 'não encontrado')
      const dados = readFileSync(abs)
      res.writeHead(200, { 'cache-control': cacheV(comV), 'x-content-type-options': 'nosniff', 'content-type': 'image/png' })
      return res.end(dados)
    }
    // Só leitura: avisos do robô depois de ?desde=<ms>; a tela mostra como aviso do navegador (título, projeto, quando).
    if (rota === '/avisos.json') {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin') return texto(res, 403, 'pedido recusado')
      res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8' })
      return res.end(JSON.stringify(avisosDesde(new URL(req.url, 'http://x').searchParams.get('desde'), lista)))
    }
    // Só leitura: a versão que está rodando. A tela aberta consulta isto e, se mudou, mostra "Versão nova disponível".
    if (rota === '/versao.json') {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin') return texto(res, 403, 'pedido recusado')
      res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8' })
      return res.end(JSON.stringify({ versao: VERSAO.id }))
    }
    // Só leitura: o bloco "Andamento" já desenhado (a tela aberta o consulta a cada 5 s e troca só ele, sem recarregar a página).
    if (rota === '/api/andamento') {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin') return texto(res, 403, 'pedido recusado')
      const ap = String(new URL(req.url, 'http://x').searchParams.get('p') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)
      res.writeHead(200, { ...BASE, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      const e = /^[0-9]{1,3}$/.test(String(new URL(req.url, 'http://x').searchParams.get('e') || '')) ? Number(new URL(req.url, 'http://x').searchParams.get('e')) : null
      const lista = lerProjetos().lista
      const projeto = ap ? lista.find((x) => x.apelido === ap) : null
      const tem = new Set(gruposDosProjetos(lista).map((x) => x.nome.toLowerCase()))
      const html = projeto ? andamentoHtml(andamentoDoProjeto(projeto), { esperando: e }) : andamentoHtml(lerAndamento(), { esperando: e, grupos: [...gruposDosProjetos(lista), ...lerGrupos().filter((x) => !tem.has(x.nome.toLowerCase()))] })
      return res.end(JSON.stringify({ html }))
    }
    if (rota === '/novo.css') {
      cssNovo ??= Buffer.from(readFileSync(join(aqui, 'app', 'novo.css'), 'utf8').replace(/\.woff2\)/g, `.woff2?v=${VERSAO.id})`))
      res.writeHead(200, { 'cache-control': cacheV(comV), 'x-content-type-options': 'nosniff', 'content-type': 'text/css; charset=utf-8' })
      return res.end(cssNovo)
    }
    // Tela nova (em teste), ao lado da atual: só GET, mesmos dados, nada grava.
    if (rota === '/novo' || rota === '/novo/') {
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaNovoGeral({ nonce }), cspNovo(nonce, "; connect-src 'self'"))
    }
    if (rota === '/novo/atividade' || rota === '/novo/atividade/') {
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaNovoAtividade({ lista, nonce }), cspNovo(nonce, "; connect-src 'self'"))
    }
    if (rota === '/novo/robo') {
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaNovoRobo({ lista, nonce }), cspNovo(nonce, "; connect-src 'self'"))
    }
    const mn = /^\/novo\/p\/([a-z0-9-]+)(?:\/(atividade|graficos))?\/?$/.exec(rota)
    if (mn) {
      const pj = lista.find((p) => p.apelido === mn[1])
      if (!pj) return texto(res, 404, 'não encontrado')
      if (mn[2] === 'graficos') { const nonce = randomBytes(16).toString('base64'); return pagina(res, await paginaNovoGraficos(pj, { lista, nonce }), cspNovo(nonce, "; connect-src 'self'")) }
      if (mn[2]) { const nonce = randomBytes(16).toString('base64'); return pagina(res, await paginaNovoAtividade({ projeto: pj, lista, nonce }), cspNovo(nonce, "; connect-src 'self'")) }
      if (atualizar) { invalidarPagina(pj); res.writeHead(302, { ...BASE, location: `/novo/p/${pj.apelido}` }); return res.end() }
      const nonce = randomBytes(16).toString('base64')
      return pagina(res, await paginaNovoProjeto(pj, { nonce, prontoTodas: /[?&]pronto=todas\b/.test(req.url) }), cspNovo(nonce, "; connect-src 'self'"))
    }
    if (rota === '/robo') {
      const nonce = randomBytes(16).toString('base64')
      const { html, porta } = await paginaRobo({ projetos: lista, origem: ORIGEM, nonce })
      return pagina(res, html, `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-src http://127.0.0.1:${porta}; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`)
    }
    if (rota.startsWith('/marca/')) {
      const a = arquivoMarca(rota.slice('/marca/'.length))
      if (!a) return texto(res, 404, 'não encontrado')
      const dados = readFileSync(a.abs)
      res.writeHead(200, { 'cache-control': cacheV(comV), 'x-content-type-options': 'nosniff', 'content-type': a.tipo,
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
      return res.end(dados)
    }
    if (rota.startsWith('/logo/')) {
      const l = arquivoLogo(rota.slice('/logo/'.length))
      if (!l) return texto(res, 404, 'não encontrado')
      const dados = readFileSync(l.abs)
      res.writeHead(200, { 'cache-control': 'max-age=300', 'x-content-type-options': 'nosniff', 'content-type': l.tipo,
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" })
      return res.end(dados)
    }
    if (rota === '/implantacao' || rota === '/graficos') {
      const p = lista.find((x) => x.painelBonito)
      if (!p) return texto(res, 404, 'nenhum projeto tem página de gráficos')
      res.writeHead(302, { ...BASE, location: `/p/${p.apelido}/graficos` }); return res.end()
    }
    const m = /^\/p(?:-antigo)?\/([a-z0-9-]+)(\/(?:graficos|implantacao)(\/versao)?)?\/?$/.exec(rota)
    const projeto = m && lista.find((p) => p.apelido === m[1])
    if (!projeto) return texto(res, 404, 'não encontrado')
    if (m[3]) return texto(res, 200, await versaoImplantacao(projeto))
    if (m[2]) {
      if (!projeto.painelBonito) return texto(res, 404, `${projeto.nome} não tem página de gráficos no projetos.json`)
      const nonce = randomBytes(16).toString('base64')
      // ?embutido=1: a mesma página, sem a barra do painel e sem o selo, para a tela nova mostrá-la dentro do layout dela (iframe da mesma origem).
      if (embutido) return pagina(res, await paginaImplantacao(projeto, nonce, null, { embutido: true }), csp(nonce, "; connect-src 'self'").replace("frame-ancestors 'none'", "frame-ancestors 'self'"))
      return pagina(res, await paginaImplantacao(projeto, nonce, barraParaPortal(lista, projeto)), csp(nonce, "; connect-src 'self'"))
    }
    // "Atualizar": esquece o guardado deste projeto e redireciona, para o F5 seguinte não forçar de novo.
    if (atualizar) { invalidarPagina(projeto); res.writeHead(302, { ...BASE, location: `${prefixoAntigo}/p/${projeto.apelido}` }); return res.end() }
    const nonce = randomBytes(16).toString('base64')
    const { html } = await gerarPainel(projeto, { nonce, servidor: true, projetos: lista })
    try { mkdirSync(join(aqui, 'saida'), { recursive: true }); writeFileSync(join(aqui, 'saida', `${projeto.apelido}.html`), html) } catch { /* cópia em disco é opcional */ }
    return pagina(res, html, csp(nonce, "; connect-src 'self'"))
  } catch (e) {
    if (res.headersSent) return res.destroy()
    return texto(res, 500, 'Não consegui montar a página: ' + e.message)
  }
}

const tratar = (req, res) => {
  // Cliente que fecha a conexão no meio do envio, erro de disco ao gravar, cabeçalho já enviado: responde 500 se ainda dá; senão fecha.
  atender(req, res).catch((e) => {
    try { if (res.headersSent) res.destroy(); else texto(res, 500, 'Erro no painel: ' + (e?.message || e)) } catch { /* a conexão já caiu */ }
  })
}
const servidor = http.createServer(tratar)
servidor.on('clientError', (e, soquete) => { try { soquete.destroy() } catch { /* já fechado */ } })
// Rede de segurança: erro numa tarefa de fundo (busca, avisos, vigia) fica anotado e o painel continua no ar.
process.on('unhandledRejection', (e) => { console.error('[painel] erro não tratado:', e?.message || e) })
// Um servidor a mais por IP do Tailscale (mesma porta, mesmo tratamento, mesma checagem de Host). Só esses IPs: nunca 0.0.0.0.
for (const ip of EXTRAS) {
  const extra = http.createServer(tratar)
  extra.on('clientError', (e, soquete) => { try { soquete.destroy() } catch { /* já fechado */ } })
  extra.on('error', (e) => console.error(`[painel] não consegui escutar em ${ip}:${PORTA}: ${e.message}`))
  extra.listen(PORTA, ip, () => console.log(`PainelRobô também em http://${ip}:${PORTA}/ (rede privada do Tailscale)`))
}
servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`PainelRobô em ${ORIGEM}/  (Ctrl+C para desligar)`)
  // git fetch a cada 5 min em cada projeto do projetos.json (lido de novo a cada rodada), um por vez.
  // Projetos com "buscarNovidades": false (pasta particular) ficam de fora. Depois de cada fetch, o
  // guardado da página daquele projeto é jogado fora e lido de novo por trás (pré-aquecimento), um
  // projeto por vez; os comandos passam pela fila de leitura.mjs (no máximo PAINEL_PARALELO juntos).
  const rodada = async () => {
    for (const p of projetosParaBuscar(lerProjetos().lista)) {
      await buscarOrigem(p)
      try { await aquecerPainel(p) } catch { /* a página lê de novo quando for aberta */ }
    }
  }
  setTimeout(rodada, 5_000)
  // Visão geral sempre quente: a cada 45 s relê os resumos por trás (assíncrono), para a página abrir na hora e não esperar o gh/git.
  const aquecerGeral = () => { dadosGeral().catch(() => {}) }
  setTimeout(aquecerGeral, 1_000)
  setInterval(aquecerGeral, 45_000).unref()
// Decisões que só existem na página de gráficos entram na contagem do "esperando você": relidas a cada 60 s.
const decisoesPagina = () => { atualizarDecisoesDaPagina().catch(() => {}) }
setTimeout(decisoesPagina, 2_000)
setInterval(decisoesPagina, 60_000).unref()
// Andamento (painel lateral e barra do painel): a fila do robô e as tarefas à mão viram o painel.json sozinhas, a cada 30 s.
const andamentoAuto = () => { try { atualizarAndamento() } catch {} }
andamentoAuto()
setInterval(andamentoAuto, 30_000).unref()
  setInterval(rodada, FETCH_MS)
  // Avisos do robô no chat: confere a cada minuto, com ou sem página aberta (ver painel/chat_avisos.mjs).
  const avisos = async () => { try { await varrerTudo() } catch { /* o próximo minuto tenta de novo */ } }
  setTimeout(avisos, 15_000)
  setInterval(avisos, 60_000)
  // Vigia do painel: confere os defeitos a cada 1 hora (e ao abrir uma página, se o resultado tiver mais de 10 min).
  const vigia = () => { vigiarEmFilho() }
  setTimeout(vigia, 45_000)
  setInterval(vigia, 3_600_000)
})
