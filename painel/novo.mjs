/*
 * Tela nova do PainelRobô (em teste): /novo (visão geral), /novo/p/<apelido> (projeto) e /novo/robo (fila).
 * Só monta HTML a partir dos MESMOS dados da tela atual (dadosGeral e dadosProjeto, de gerar_painel.mjs): nenhuma
 * leitura nova de git ou GitHub, nenhuma lógica copiada. Só lê; nenhum formulário novo (os poucos que aparecem
 * vêm das peças já existentes: chat, pausar gerente, ganchos). O CSS está em painel/app/novo.css.
 */
import { dadosGeral, dadosProjeto, estadoTarefas, linhasProntas, logoHtml, particular, estadoFetch } from './gerar_painel.mjs'
import { lerRobo, lerLicoes } from './robo.mjs'
import { lerTrabalhoDoDia, PASTA_GERENTE } from './gerente_rodada.mjs'
import { textosAgenda } from './gerente_agenda.mjs'
import { trabalhoPendente } from './pergunta_feita.mjs'
import { estadoRobo, tituloAba, barraEstadoHtml, CSS_ESTADO, textoPar, textoEsperando, somenteTelaRobo, TEXTO_SOMENTE_TELA } from './estado_robo.mjs'
import { linhasAoVivo, linhasAoVivoGeral, pastasGitComCache } from './ao_vivo.mjs'
import { doProjeto, itensAlerta, blocoSessoes, duracao, lerAtividade, filtrar } from './atividade.mjs'
import { resumoDoDia, lerDecisoes } from './gerente_auto.mjs'
import { classePct, textoPct, detalhePct, NOTA_REGRA } from './fases_percentual.mjs'
import { ICONE_ABA, SCRIPT_TEMA, BOTAO_TEMA, ehOKit } from './marca/tema.mjs'
import { simplificar } from './simples.mjs'
import { VERSAO } from './versao.mjs'
import { lerResolvidos } from './avisos.mjs'
import { lerAndamento, andamentoHtml, lerGrupos, gruposDosProjetos, andamentoDoProjeto, NOME_MAX } from './andamento.mjs'
import { scriptParcial } from './atualizar_parcial.mjs'
import { PWA_HEAD, BOTAO_AVISOS, SCRIPT_APP } from './app.mjs'
import { gradeHtml, scriptCartoes } from './cartoes.mjs'
import { vigiaParaPagina, cartaoVigiaHtml } from './vigia.mjs'

export const CSS_NOVO = `/novo.css?v=${VERSAO.id}`
// O modo da tela nova tem chave própria (a tela antiga guarda 'painel-modo'): a tela nova SEMPRE abre no modo simples, até o dono escolher os detalhes aqui.
const SCRIPT_MODO_CEDO = `try{if(localStorage.getItem('painel-novo-modo')==='tecnico')document.documentElement.classList.add('tecnico')}catch(e){}try{var h=location.hostname;if(h!=='127.0.0.1'&&h!=='localhost'&&h!=='[::1]')document.documentElement.classList.add('remoto')}catch(e){}`
const SCRIPT_PAGINA = `(function(){var b=document.getElementById('modo');if(b){var m=function(){b.setAttribute('aria-pressed',document.documentElement.classList.contains('tecnico')?'true':'false')};m();b.addEventListener('click',function(){var h=document.documentElement,t=!h.classList.contains('tecnico');h.classList.toggle('tecnico',t);try{localStorage.setItem('painel-novo-modo',t?'tecnico':'simples')}catch(e){}m()})}
var q=document.getElementById('procurar');if(q)q.addEventListener('input',function(){var v=q.value.toLowerCase();document.querySelectorAll('.nv-lista li').forEach(function(l){l.style.display=l.textContent.toLowerCase().indexOf(v)<0?'none':''})});
document.querySelectorAll('details[data-lembrar]').forEach(function(d){var k='painel-'+d.getAttribute('data-lembrar');try{var s=localStorage.getItem(k);if(s==='aberto'&&!d.open)d.open=true;else if(s==='fechado'&&location.search.indexOf('pronto=todas')<0)d.open=false}catch(e){}d.addEventListener('toggle',function(){try{localStorage.setItem(k,d.open?'aberto':'fechado')}catch(e){}})});
var mv=document.querySelector('meta[name=painel-versao]'),fv=document.getElementById('faixa-versao'),bv=document.getElementById('atualizar-versao');
if(bv)bv.addEventListener('click',function(){location.reload()});
function vv(){fetch('/versao.json',{cache:'no-store'}).then(function(r){return r.json()}).then(function(j){if(mv&&fv&&j&&j.versao&&j.versao!==mv.content)fv.hidden=false}).catch(function(){})}
setInterval(vv,60000);document.addEventListener('visibilitychange',function(){if(!document.hidden)vv()});window.addEventListener('focus',vv);
function ad(){var s=document.getElementById('andamento');if(!s||document.hidden)return;fetch('/api/andamento?p='+encodeURIComponent(s.getAttribute('data-p')||'')+'&e='+encodeURIComponent(s.getAttribute('data-esp')||''),{cache:'no-store'}).then(function(r){return r.json()}).then(function(j){if(j&&typeof j.html==='string'&&j.html){var t=document.createElement('div');t.innerHTML=j.html;var n=t.firstElementChild;if(n){var P=window.painelParcial;if(P&&P.mesclar)P.mesclar(s,n);else{var ab={};[].forEach.call(s.querySelectorAll('li[data-k]'),function(l){var d=l.querySelector('details');if(d&&d.open)ab[l.getAttribute('data-k')]=1});s.innerHTML=n.innerHTML;[].forEach.call(s.querySelectorAll('li[data-k]'),function(l){var d=l.querySelector('details');if(d&&ab[l.getAttribute('data-k')])d.open=true})}}}}).catch(function(){})}
setInterval(ad,5000);
var sel=document.querySelector('.nv-sel');
document.addEventListener('keydown',function(e){if(e.key!=='Escape')return;
if(sel&&sel.open){sel.open=false;var sm=sel.querySelector('summary');if(sm)sm.focus();return}
var mt=document.getElementById('nv-mt');if(mt&&mt.checked){mt.checked=false;mt.focus();return}
if(location.hash==='#chat'){location.hash='';var bc=document.querySelector('a.btn[href="#chat"]');if(bc)bc.focus()}});
document.addEventListener('click',function(e){if(sel&&sel.open&&!sel.contains(e.target))sel.open=false});
window.addEventListener('hashchange',function(){if(location.hash==='#chat'){var t=document.querySelector('#chat textarea');if(t)t.focus()}});
document.querySelectorAll('iframe.graf-frame').forEach(function(f){function aj(){try{var d=f.contentDocument,h=Math.max(480,d.documentElement.scrollHeight);if(Math.abs(h-f.offsetHeight)>2)f.style.height=h+'px'}catch(e){}}f.addEventListener('load',function(){aj();try{new ResizeObserver(aj).observe(f.contentDocument.documentElement)}catch(e){}})});
})();${scriptParcial(60)}`

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const plural = (n, a, b) => (n === 1 ? a : b)
const ha = (ms) => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} dia(s)` }
const horaMin = (ms) => { const x = new Date(ms); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}` }
const data = (ms) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
const limpo = (s) => String(s || '').replace(/\*\*|`/g, '')
const selo = (cls, t) => `<span class="selo ${cls}">${esc(t)}</span>`

/* ---------- logo ---------- */
function nomeLogo(p) {
  const n = p.nomeNoLogo || {}
  const cls = [n.claro && p.logo ? 'nome-logo-claro' : '', n.escuro && p.logo ? 'nome-logo-escuro' : ''].filter(Boolean).join(' ')
  return `<span${cls ? ` class="${cls}"` : ''}>${esc(p.nome)}</span>`
}
/** Texto escuro ou branco, o que tiver mais contraste sobre a cor do projeto (#rrggbb). */
export function textoSobre(cor) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(cor || ''))
  if (!m) return '#FFFFFF'
  const c = [0, 2, 4].map((i) => { const v = parseInt(m[1].slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.0636) ? '#FFFFFF' : '#15202B'
}
export function logoNovo(p, grande = false) {
  const g = grande ? ' g' : ''
  if (p.logo || ehOKit(p)) return `<span class="nv-logo${g}">${logoHtml(p, 'nv-img')}</span>`
  return `<span class="nv-logo${g}"><span class="nv-ini" style="background:${esc(p.cor)};color:${textoSobre(p.cor)}" aria-hidden="true">${esc(p.nome.slice(0, 1).toUpperCase())}</span></span>`
}

/* ---------- o que espera por você: UMA regra e UMA fonte (est.itens, de estado_robo.mjs) ----------
   "Suas" = decisões do CONTROLE.md, perguntas do gerente, cartões do chat e aprovações das sessões.
   "No total" = suas + tarefas da fila esperando revisão ou travadas. Os números de todas as telas saem desta lista. */
export const REGRA_ESPERANDO = '“Suas” são as coisas que só você decide: itens “Esperando” dos CONTROLE.md, perguntas do gerente, cartões do chat e aprovações pedidas pelas sessões do Claude. “No total” soma a isso as tarefas da fila esperando revisão ou travadas. Todas as telas usam esta mesma regra.'
const nomeDe = (lista, ap) => lista.find((x) => x.apelido === ap)?.nome || ''
function htmlItem(i, lista, robo) {
  const nome = i.proj ? `<b>${esc(nomeDe(lista, i.proj))}</b> · ` : ''
  if (i.tipo === 'aprovação') return `Sessão <code>${esc(i.sessao.slice(0, 8))}</code>${i.proj ? ` em <b>${esc(nomeDe(lista, i.proj))}</b>` : ''} pede para usar <code>${esc(i.ferramenta)}</code>`
  if (i.tipo === 'cartão') return `${nome}Cartão do chat: ${esc(String(i.texto).slice(0, 220))}`
  if (i.tipo === 'revisão') return `<b>${esc(i.id)}</b> · ${esc(String(i.texto).slice(0, 140))} (commit pronto; revise)`
  if (i.tipo === 'travou') { const t = (robo?.avaliadas || []).find((x) => x.id === i.id); return `<b>${esc(i.id)}</b> · ${esc(String(i.texto).slice(0, 120))} travou${t?.motivo ? `: ${esc(t.motivo)}` : ''}` }
  return `${nome}${esc(limpo(i.texto).slice(0, 220))}`
}
/* "Já resolvi": esconde o aviso na tela (grava só em local/painel do PainelRobô; nada muda no CONTROLE.md do projeto). */
const botaoResolvi = (i, volta) => i.tipo === 'decisão' && i.chave && i.proj ? `<form method="post" action="/acao/resolvido" class="resolvi"><input type="hidden" name="acao" value="marcar"><input type="hidden" name="apelido" value="${esc(i.proj)}"><input type="hidden" name="titulo" value="${esc(i.titulo)}"><input type="hidden" name="texto" value="${esc(i.textoAviso || '')}"><input type="hidden" name="volta" value="${esc(volta)}"><button type="submit" title="Tira este aviso da tela. Não muda nenhum arquivo do projeto.">Já resolvi</button></form>` : ''
const linhaItem = (i, lista, robo, extra = '', volta = '/novo') => `<div class="li"><span class="selo bco">${esc(i.tipo)}</span><span class="tx">${extra || htmlItem(i, lista, robo)}${i.velha && !extra ? '<span class="sub">ainda vale? (aviso com mais de 3 dias)</span>' : ''}</span>${i.haMs != null ? `<span class="quando">há ${esc(duracao(i.haMs))}</span>` : ''}${botaoResolvi(i, volta)}</div>`
/* Os avisos marcados "Já resolvi" (de um projeto, ou de todos), com "Desfazer". */
function resolvidosHtml(apelido, lista, volta) {
  const marcas = Object.entries(lerResolvidos()).filter(([, m]) => !apelido || m.projeto === apelido).sort((a, b) => (b[1].quando || 0) - (a[1].quando || 0)).slice(0, 30)
  if (!marcas.length) return ''
  return `<details class="resolvidos"><summary>Já resolvidos por você (${marcas.length})</summary>${marcas.map(([chave, m]) => `<div class="li"><span class="tx mut">${apelido ? '' : `<b>${esc(nomeDe(lista, m.projeto))}</b> · `}${esc(String(m.titulo || '').slice(0, 160))}</span><form method="post" action="/acao/resolvido" class="resolvi"><input type="hidden" name="acao" value="desfazer"><input type="hidden" name="chave" value="${esc(chave)}"><input type="hidden" name="volta" value="${esc(volta)}"><button type="submit">Desfazer</button></form></div>`).join('')}</details>`
}
const par = (x) => textoPar(x?.suas || 0, x?.total || 0)
/** A seção "Esperando por você": primeiro as suas; depois (se houver) as que só contam no total. enriquecer(i) pode devolver o HTML rico de um item. */
function secaoEsperando(itens, est, lista, robo, { total = { suas: est.esperando, total: est.total }, enriquecer = () => '', extraFim = '', volta = '/novo', apelido = '' } = {}) {
  const suas = itens.filter((i) => i.suas), resto = itens.filter((i) => !i.suas)
  return `<section id="esperando" class="espera" aria-label="Esperando por você"><h2>Esperando por você · ${esc(par(total))}</h2>
${suas.map((i) => linhaItem(i, lista, robo, enriquecer(i), volta)).join('') || '<div class="li"><span class="tx">Nada esperando por você agora.</span></div>'}
${resto.length ? `<h3 class="sub-h">Na fila do robô · só contam no total (${resto.length})</h3>${resto.map((i) => linhaItem(i, lista, robo)).join('')}` : ''}${resolvidosHtml(apelido, lista, volta)}${extraFim}
<p class="nota tec">${esc(REGRA_ESPERANDO)}</p></section>`
}

/* ---------- barra de cima ---------- */
const ICONE_ALERTA = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>'
const SETA = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'

function cabecalho({ lista, atual, aba, est, direita = '', volta }) {
  const pp = (ap) => est.porProjeto[ap] || { suas: 0, total: 0 }
  const info = (x) => (x.total ? `<span class="info am">${esc(textoPar(x.suas, x.total))}</span>` : '<span class="info">em dia</span>')
  const geral = { suas: est.esperando, total: est.total }
  const resumo = atual
    ? `${logoNovo(atual)}${nomeLogo(atual)}${pp(atual.apelido).total ? ` <span class="esp-n">· ${esc(textoPar(pp(atual.apelido).suas, pp(atual.apelido).total))}</span>` : ''}`
    : aba === 'robo' ? `<span class="nv-logo"><span class="nv-ini" style="background:var(--ink-cor)" aria-hidden="true">R</span></span>Robô`
    : `<span class="nv-logo"><span class="nv-ini" style="background:var(--ink-cor)" aria-hidden="true">G</span></span>Visão geral${geral.total ? ` <span class="esp-n">· ${esc(textoPar(geral.suas, geral.total))}</span>` : ''}`
  const item = (href, ini, nome, inf, ativo) => `<li><a href="${esc(href)}"${ativo ? ' aria-current="page"' : ''}>${ini}<span class="nm">${nome}</span>${inf}</a></li>`
  const sel = `<details class="nv-sel"><summary aria-label="Trocar de projeto">${resumo}${SETA}</summary><div class="nv-lista"><input id="procurar" type="search" placeholder="Procurar projeto" aria-label="Procurar projeto"><ul>`
    + item('/novo', '<span class="nv-logo"><span class="nv-ini" style="background:var(--ink-cor)" aria-hidden="true">G</span></span>', 'Visão geral', info(geral), !atual && aba === 'geral')
    + lista.map((p) => item(`/novo/p/${p.apelido}`, logoNovo(p), nomeLogo(p), info(pp(p.apelido)), atual?.apelido === p.apelido)).join('')
    + '</ul></div></details>'
  const nav = `<nav class="nv-nav" aria-label="Seções"><a href="${atual ? `/novo/p/${esc(atual.apelido)}` : '/novo'}"${aba === 'geral' || aba === 'agora' ? ' aria-current="page"' : ''}>Visão geral</a>`
    + (atual && (atual.painelBonito || atual.plano) ? `<a href="/novo/p/${esc(atual.apelido)}/graficos"${aba === 'graficos' ? ' aria-current="page"' : ''}>Gráficos e fases</a>` : '')
    + `<a href="${atual ? `/novo/p/${esc(atual.apelido)}/atividade` : '/novo/atividade'}"${aba === 'atividade' ? ' aria-current="page"' : ''}>Atividade</a>`
    + `<a href="/novo/robo"${aba === 'robo' ? ' aria-current="page"' : ''}>Robô</a></nav>`
  const pills = `${sel}${nav}<div class="nv-direita">${direita}${BOTAO_AVISOS}${BOTAO_TEMA}</div>`
  const formPausa = (apelido, acao, rotulo, cls) => `<form method="post" action="/acao/gerente"><input type="hidden" name="apelido" value="${esc(apelido)}"><input type="hidden" name="acao" value="${esc(acao)}"><input type="hidden" name="volta" value="${esc(volta)}"><button class="${esc(cls)}">${esc(rotulo)}</button></form>`
  const formFila = (acao, rotulo, cls) => `<form method="post" action="/acao/fila"><input type="hidden" name="acao" value="${esc(acao)}"><input type="hidden" name="volta" value="${esc(volta)}"><button class="${esc(cls)}">${esc(rotulo)}</button></form>`
  return `<div class="nv-barra">${barraEstadoHtml(est, { pills, formPausa, formFila, hrefVer: '/novo#esperando', menuMovel: true, chat: { conversa: atual ? atual.apelido : 'geral', nome: atual ? atual.nome : 'Visão geral', volta } })}</div>`
}

function moldura({ titulo, nonce, corpo, barra }) {
  const n = nonce ? ` nonce="${esc(nonce)}"` : ''
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">${ICONE_ABA}${PWA_HEAD}
<title>${esc(titulo)}</title>
<meta name="painel-versao" content="${VERSAO.id}"><link rel="stylesheet" href="${CSS_NOVO}">
<style>${CSS_ESTADO}</style>
<script${n}>${SCRIPT_MODO_CEDO}</script>
<script${n}>${SCRIPT_TEMA}</script>
<noscript><meta http-equiv="refresh" content="60"></noscript></head><body class="nv">
<a class="pula" href="#conteudo">Ir para o conteúdo</a>
<div id="faixa-versao" class="faixa-versao" role="status" hidden><span>Versão nova disponível.</span><button class="btn" type="button" id="atualizar-versao">Atualizar</button></div>
${barra}
<main id="conteudo" class="nv-main">
${corpo}
</main>
<p class="versao-rodape" id="versao-rodape">versão ${esc(VERSAO.texto)}</p>
<script${n}>${SCRIPT_PAGINA}</script>
<script${n}>${SCRIPT_APP}</script>
<script${n}>${scriptCartoes()}</script>
</body></html>`
}

const botaoModo = '<button id="modo" class="btn modo" type="button" aria-pressed="false" title="Troca entre o modo simples e os detalhes técnicos"><span class="seg seg-simp">Modo simples</span><span class="seg seg-tec">Detalhes técnicos</span></button>'
const aviso = (t) => `<div class="aviso-topo" role="alert">${esc(t)}</div>`

/* ---------- progresso do plano (visão geral) ---------- */
export function progressoPlano(plano) {
  const fs = plano?.fases || []
  if (!fs.length) return null
  const pcts = fs.map((f) => f.andamento?.pct)
  if (pcts.every((x) => x == null)) return { pct: null, texto: `${fs.length} fases · sem percentual` }
  const pct = Math.round(pcts.reduce((s, x) => s + (x ?? 0), 0) / fs.length)
  const i = fs.findIndex((f) => (f.andamento?.pct ?? 0) < 100)
  return { pct, texto: i < 0 ? `${fs.length} fases · todas feitas` : `primeira fase que falta: ${fs[i].n.toLowerCase()} de ${fs.length} · ${limpo(fs[i].titulo)}` }
}
const barra = (pct, g = false) => `<div class="barra${g ? ' g' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>`
const textoAjudantes = (l) => l.ajudantes?.length ? ` · ${l.ajudantes.length} ${plural(l.ajudantes.length, 'ajudante rodando', 'ajudantes rodando')}: ${l.ajudantes.slice(0, 3).map((a) => String(a).slice(0, 60)).join('; ')}${l.ajudantes.length > 3 ? '…' : ''}` : ''
const linhaTrab = (x) => `<div class="lin"><code style="min-width:180px">${esc(x.pasta)}</code><div style="flex:1;min-width:200px"><div class="barra${x.pct == null ? ' indet' : ''}"${x.pct != null ? ` role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${x.pct}"` : ' role="progressbar" aria-label="trabalhando"'}>${x.pct != null ? `<i style="width:${x.pct}%"></i>` : '<i></i>'}</div><div class="sub">${esc(x.texto)}</div></div>${selo(...x.quem)}</div>`
/** Outros projetos no bloco Andamento da visão geral: os cadastrados com painel.json próprio + os de local/progresso/grupos.json (sem repetir). */
const secaoTrabalhando = (linhas) => `<section class="card" id="trabalhando" aria-label="Trabalhando agora"><h2>Trabalhando agora · ${linhas.length}</h2>${linhas.map(linhaTrab).join('') || '<p class="vazio">Nada rodando agora.</p>'}</section>`
const rotuloRobo = (est) => est.estado === 'trabalhando' ? ['ok', '● robô trabalhando'] : est.estado === 'pausado' ? ['mut', '● robô pausado'] : est.estado === 'precisa' ? ['am', '● robô precisa de você'] : ['ok', '● robô ativo']

/* O bloco "Andamento" vai no topo de TODAS as telas: o do projeto na tela de projeto, o do próprio PainelRobô nas demais. Cada projeto só na sua tela: nada de misturar. */
const andamentoTopo = ({ projeto = null, est, lista = [] }) => (projeto
  ? andamentoHtml(andamentoDoProjeto(projeto), { esperando: (est.porProjeto[projeto.apelido] || {}).suas ?? null, chave: projeto.apelido })
  : andamentoHtml(lerAndamento(), { esperando: (est.porProjeto.painelrobo || {}).suas ?? null, chave: 'painelrobo' }))

/** Põe `html` logo depois da linha do título (a div titulo-linha, contando as divs de dentro); sem título, no começo. */
export function depoisDoTitulo(corpo, html) {
  if (!html) return corpo
  const ini = corpo.indexOf('<div class="titulo-linha">')
  if (ini < 0) return html + corpo
  const re = /<div\b|<\/div>/g
  re.lastIndex = ini
  let nivel = 0, m
  while ((m = re.exec(corpo))) {
    nivel += m[0] === '</div>' ? -1 : 1
    if (nivel === 0) return corpo.slice(0, re.lastIndex) + html + corpo.slice(re.lastIndex)
  }
  return html + corpo
}

/* ================= visão geral ================= */
export async function paginaNovoGeral({ nonce = '' } = {}) {
  const g = await dadosGeral()
  const { lista, recusados, erro, robo, est, atividade, resumos } = g
  const itens = est.itens
  const alertas = itensAlerta(atividade)
  const nAl = alertas.length
  const cartao = (r) => {
    const p = r.p
    const selos = []
    const ne = est.porProjeto[p.apelido] || { suas: 0, total: 0 }
    if (ne.total) selos.push(selo('am', textoPar(ne.suas, ne.total)))
    if (r.erro) selos.push(selo('al', r.erro))
    else if (!p.github) selos.push(selo('mut', 'sem GitHub'))
    else if (r.pr?.erro) selos.push(selo('al', 'GitHub indisponível'))
    else if (r.pr) {
      if (r.pr.abertos) selos.push(r.pr.vermelhos ? selo('al', 'CI vermelho') : selo('ok', 'CI verde'))
      selos.push(selo('mut', r.pr.abertos ? `${r.pr.abertos} ${plural(r.pr.abertos, 'PR', 'PRs')}` : 'sem PR'))
      if (r.pr.conflito) selos.push(selo('al', `${r.pr.conflito} em conflito`))
    }
    const pr = progressoPlano(r.plano)
    const prog = pr ? `<div class="prog">${pr.pct != null ? barra(pr.pct) : ''}<div class="t">${esc(pr.texto)}${pr.pct != null ? ` · ${pr.pct}%` : ''}</div></div>` : '<div class="prog"><div class="t">este projeto não tem plano cadastrado</div></div>'
    return `<a class="cartao card" href="/novo/p/${esc(p.apelido)}"><div class="cab">${logoNovo(p, true)}<div><h3>${nomeLogo(p)}</h3><div class="repo tec">${esc(p.github || '')}</div></div></div>
<div class="selos">${selos.join('')}</div>${prog}<div class="quando tec">${esc(p.pasta)}${r.branch ? ` · branch ${esc(r.branch)}` : ''}${r.ultimo ? ` · último na ${esc(r.ref)}: ${esc(r.ultimo.hash)} ${ha(r.ultimo.quando)}` : ''}</div></a>`
  }
  // Trabalhando agora, em todos os projetos: a fila, a ronda do gerente, pastas com arquivo mudando e sessões do Claude (mesmo fora dos projetos cadastrados).
  const linhasGeral = []
  const rsG = robo?.status
  if (rsG?.estado === 'rodando') linhasGeral.push({ pasta: rsG.pasta || 'fila', pct: Math.round(((rsG.etapa || 1) / 3) * 100), texto: `etapa ${rsG.etapa || 1} de 3 · fila de tarefas ${rsG.tarefa || ''}: ${rsG.descricao || ''}`, quem: ['ok', 'fila'] })
  for (const pg of est.projetos || []) if (pg.rodando) linhasGeral.push({ pasta: pg.nome || pg.apelido, pct: null, texto: 'gerente fazendo a ronda (lê o projeto e decide o próximo passo)', quem: ['ok', 'gerente'] })
  const jaTem = new Set(linhasGeral.map((x) => String(x.pasta).toLowerCase()))
  let vivasG = []; try { vivasG = linhasAoVivoGeral({ lista, atividade, agora: Date.now() }) } catch { /* sem git */ }
  for (const l of vivasG.filter((x) => !jaTem.has(x.pasta.toLowerCase()))) linhasGeral.push({ pasta: l.proj ? `${nomeDe(lista, l.proj) || l.proj} · ${l.pasta}` : l.pasta, pct: null, texto: `${l.proj ? '' : 'pasta fora dos projetos cadastrados · '}${l.texto} · há ${duracao(Date.now() - l.desde)}${textoAjudantes(l)}`, quem: ['ok', 'agora'] })
  const [rc, rt] = rotuloRobo(est)
  const fila = robo.ausente || robo.erro ? null : robo
  const faixa = `<section class="card robo-faixa" aria-label="Robô">${selo(rc, rt)}<span class="tx">${est.estado === 'trabalhando' ? esc(est.agoraTexto) : est.estado === 'ligado' && est.proximaRodadaTexto ? `Nada rodando · próxima rodada em ${esc(est.proximaRodadaTexto)}` : est.estado === 'pausado' ? 'Robô pausado' : 'Nada rodando agora'}</span>
${fila ? `<span class="sub">fila: ${fila.avaliadas.filter((t) => t.situacao === 'pronta').length} prontas · ${fila.avaliadas.filter((t) => t.situacao === 'espera_voce').length} esperando revisão · ${fila.avaliadas.filter((t) => t.situacao === 'travada').length} travadas</span>` : ''}<a href="/novo/robo" class="btn">Abrir o robô</a></section>`
  const vigia = vigiaParaPagina()
  const nAlTotal = nAl + (vigia?.alertas || []).length   // o número do alto conta os mesmos alertas que as duas listas mostram (sessões, git e vigia do painel)
  const resumo = `${lista.length} ${plural(lista.length, 'projeto', 'projetos')} · ${textoEsperando(est.esperando, est.total)} · ${nAlTotal} ${plural(nAlTotal, 'alerta', 'alertas')} · ${rt.replace('● ', '')}`
  const corpo = `${erro ? aviso(erro) : ''}${recusados.length ? aviso(`Projetos fora do seletor por erro no projetos.json: ${recusados.map((x) => `${x.nome} (${x.motivo})`).join('; ')}`) : ''}
<div class="titulo-linha"><div style="flex:1;min-width:200px"><h1>Visão geral</h1><p class="nv-sub">${esc(resumo)}</p></div>${botaoModo}</div>
${gradeHtml('geral', [
  { id: 'andamento', w: 2, topo: true, html: andamentoHtml(lerAndamento(), { esperando: (est.porProjeto.painelrobo || {}).suas ?? null, chave: 'painelrobo' }) },
  { id: 'esperando', w: 2, html: secaoEsperando(itens, est, lista, robo) },
  { id: 'alertas', w: 2, html: nAl ? `<section id="alertas" class="alerta" aria-label="Alertas">${ICONE_ALERTA}<ul>${alertas.join('')}</ul></section>` : '' },
  { id: 'alertas-painel', w: 2, html: cartaoVigiaHtml(vigia) },
  { id: 'robo-faixa', w: 2, html: faixa },
  { id: 'trabalhando', w: 2, html: secaoTrabalhando(linhasGeral) },
  { id: 'projetos', w: 2, html: `<section class="cartoes" aria-label="Projetos">${resumos.map(cartao).join('')}</section>` },
  { id: 'plano-dia', w: 2, html: resumoPlanosHtml(lista) },
  { id: 'sessoes', w: 2, html: `<section class="card sessoes" id="sessoes">${blocoSessoes(atividade, { titulo: 'h2', volta: '/novo' })}</section>` },
])}
<p class="rodape tec">Os mesmos dados da tela atual (dadosGeral): git, GitHub, plano, CONTROLE.md, fila e ganchos. Só leitura.</p>`
  return moldura({ titulo: tituloAba(est), nonce, barra: cabecalho({ lista, atual: null, aba: 'geral', est, volta: '/novo',
    direita: `<span>atualizado às ${horaMin(g.t0)} · <span id="recarga">atualiza a cada 60 s</span></span><a class="btn" href="">Atualizar</a>` }), corpo })
}

/* ================= projeto ================= */
/** O cartão "Fases do plano" (usado no projeto e em Gráficos e fases). A explicação de "como foi contado" só aparece nos detalhes técnicos. */
function fasesCard(d, projeto, { comLink = true } = {}) {
  const fases = d.plano.fases
  return `<section class="card" aria-label="Fases do plano"><h2>Fases do plano</h2>${d.plano.vazio ? '<p class="nota">Este projeto não tem plano no projetos.json.</p>' : d.plano.erro ? `<p class="nota aviso">${esc(d.plano.erro)}</p>` : fases.length
    ? fases.map((f) => { const a = f.andamento || { fonte: 'nenhuma', pct: null }
      return `<div class="lin fino"><span class="selo ${{ pen: 'mut', ok: 'ok', and: 'am' }[classePct(a.pct)]}" style="min-width:56px;justify-content:center">${esc(textoPct(a.pct))}</span><span class="tx">${esc(f.n.replace(/^Fase\s+/, ''))} · ${esc(limpo(f.titulo))}<span class="sub tec">${esc(detalhePct(a, d.plano.estado))}</span></span></div>` }).join('') + `<p class="nota tec">${esc(NOTA_REGRA)}</p>`
    : '<p class="nota">O plano não tem fases no formato “### Fase N — título”.</p>'}
${comLink && (projeto.painelBonito || projeto.plano) ? `<a class="mais" href="/novo/p/${esc(projeto.apelido)}/graficos">Ver gráficos e fases</a>` : ''}</section>`
}

const ROT_ROBO = { feita: 'concluída', espera_voce: 'esperando revisão', travada: 'travou', pronta: 'pronta', aguarda: 'aguarda', area: 'área ocupada', pasta: 'pasta impedida', tentada: 'já tentada' }
const CLASSE_ROBO = { feita: 'mut', espera_voce: 'am', travada: 'al', pronta: 'ink', aguarda: 'mut', area: 'mut', pasta: 'am', tentada: 'mut' }
const CI = { verde: ['ok', 'verde'], vermelho: ['al', 'vermelho'], rodando: ['am', 'rodando'], sem: ['mut', 'não rodou'] }

/* Linha da main: CI do último commit da main (rodando/verde/vermelho com link); "não rodou" só sem execução. */
export function seloCIMain(a, c) {
  if (a.branch === 'main' && c && !c.semGithub && !c.erro) {
    const [cl, txt] = CI[c.estado] || CI.sem
    const s = selo(cl, txt)
    return c.url && c.estado !== 'sem' ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${s}</a>` : s
  }
  return selo('mut', 'não rodou')
}

export async function paginaNovoProjeto(projeto, { nonce = '', atualizarHref = '', prontoTodas = false } = {}) {
  const t0 = Date.now()
  const { lista, erro: erroLista } = await import('./projetos.mjs').then((m) => m.lerProjetos())
  const { dados: d, visao: v, geradoEm, ref } = await dadosProjeto(projeto)
  const est = estadoRobo()
  const meus = est.itens.filter((i) => i.proj === projeto.apelido)
  const pj = est.porProjeto[projeto.apelido] || { suas: 0, total: 0 }
  const rotTipo = { push: 'enviar', merge: 'juntar' }
  const link = (u, t = 'abrir no GitHub') => u ? ` <a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : ''
  // As linhas vêm da lista única (est.itens); a decisão ganha o texto rico do CONTROLE.md (o que responder, há quantos dias parada).
  const rico = (i) => {
    if (i.tipo !== 'decisão') return ''
    const chave = limpo(i.texto).slice(0, 40)
    const e = v.esperando.find((x) => x.tipo === 'decisão' && chave && limpo(`${x.titulo} ${x.texto || ''}`).includes(chave.slice(0, 30)))
    if (!e) return ''
    return `<b>${esc(simplificar(e.titulo))}</b>${e.texto ? ` — ${esc(simplificar(e.texto))}` : ''}${link(e.url, 'ver')}
${e.parada != null ? `<span class="sub">parada há ${e.parada} ${plural(e.parada, 'dia', 'dias')}${e.trava?.length ? ` · segura: ${esc(e.trava.join(', '))}` : ''}</span>` : ''}${e.velha ? '<span class="sub">ainda vale? (aviso com mais de 3 dias)</span>' : ''}
${e.resposta && e.resposta !== 'sua decisão' ? `<span class="sub">O que responder: <b>${esc(e.resposta)}</b></span>` : ''}`
  }
  // Enviar e juntar (git) não são decisões do número: ficam numa seção à parte, sem contar.
  const gitPend = v.esperando.filter((e) => e.tipo === 'push' || e.tipo === 'merge')
  const gitHtml = gitPend.length ? `<section class="card" id="git-pendente" aria-label="Para enviar ou juntar"><h2>Para enviar ou juntar · ${gitPend.length}</h2><p class="nota">Não entram no número de “esperando” (são passos do git, não decisões).</p>${gitPend.map((e) => `<div class="li2"><span class="selo bco">${esc(rotTipo[e.tipo])}</span> <span class="tx"><b>${esc(simplificar(e.titulo))}</b>${e.texto ? ` — ${esc(simplificar(e.texto))}` : ''}${link(e.url, 'ver')}</span></div>`).join('')}</section>` : ''

  // trabalhando agora
  const linhasTrab = []
  const andProj = andamentoDoProjeto(projeto)   // <pasta do projeto>/local/progresso/painel.json (só leitura)
  for (const t of andProj.tarefas.filter((x) => x.situacao === 'trabalhando')) {
    const nome = t.nome.replace(/^\d+\.\s*/, '').replace(/^⚡\s*/, ''), num = (t.nome.match(/^(\d+)\./) || [])[1]   // o número vai na 1ª coluna; o nome, curto, na linha
    linhasTrab.push({ pasta: num ? 'item ' + num : 'tarefa', pct: t.pct, texto: `${nome.length > NOME_MAX ? nome.slice(0, NOME_MAX - 1).trimEnd() + '…' : nome}${t.previsao ? ` · ${t.previsao}` : ''}`, quem: ['ok', 'andamento'] })
  }
  const rs = v.robo?.status
  if (rs?.estado === 'rodando') linhasTrab.push({ pasta: rs.pasta, pct: Math.round(((rs.etapa || 1) / 3) * 100), texto: `etapa ${rs.etapa || 1} de 3 · robô ${rs.tarefa}: ${rs.descricao || ''}`, quem: ['ok', 'robô'] })
  for (const { t, p, parado, paradoQ, ultimaAtiv } of estadoTarefas(d).filter((x) => !x.antiga && !x.pronto))
    linhasTrab.push({ pasta: t.pasta, pct: p && !p.invalido ? Math.round((p.n / p.total) * 100) : null, texto: `${p && !p.invalido ? `etapa ${p.n} de ${p.total} · ` : ''}${simplificar(String(t.oque).replace(/^\s*PARAD[OA]\s*(\([^)]*\))?\s*[—–-]\s*/i, ''))}${paradoQ ? ` (parado? última atividade às ${ultimaAtiv})` : parado ? ' (parado)' : ''}`, quem: parado ? ['mut', paradoQ ? 'parado?' : 'parado'] : ['mut', 'sessão'] })
  // O que acontece de verdade: pastas com arquivo mudando ou commit recente e sessões ativas (mesma pasta do CONTROLE.md = uma linha só).
  const noControle = new Set(linhasTrab.map((x) => String(x.pasta).toLowerCase()))
  let vivas = []; try { vivas = linhasAoVivo({ pastas: pastasGitComCache(projeto.pasta), sessoes: d.atividade?.trabalhando || [], agora: Date.now() }) } catch { /* sem git */ }
  for (const l of vivas.filter((x) => !noControle.has(x.pasta.toLowerCase()))) linhasTrab.push({ pasta: l.pasta, pct: null, texto: `${l.texto} · há ${duracao(Date.now() - l.desde)}${textoAjudantes(l)}`, quem: ['ok', 'agora'] })
  const trab = secaoTrabalhando(linhasTrab)

  // alertas
  const alertasSess = itensAlerta(d.atividade, { comProjeto: false })
  const nAl = alertasSess.length + v.alertas.length
  const alertas = nAl ? `<section id="alertas" class="alerta" aria-label="Alertas">${ICONE_ALERTA}<ul>${alertasSess.join('')}${v.alertas.map((a) => `<li class="${a.grave ? '' : 'leve'}"><b>${esc(simplificar(a.titulo))}</b> <span class="mut">— ${esc(simplificar(a.texto))}</span>${link(a.url, 'ver')}</li>`).join('')}</ul></section>` : ''
  const normais = v.emTrabalho.length ? `<p class="nota tec">Em trabalho (normal): ${v.emTrabalho.map((a) => esc(a.titulo)).join('; ')}.</p>` : ''

  // em andamento
  const porPasta = new Map(d.wt.lista.filter((w) => !w.sumiu).map((w) => [w.pasta, w]))
  // Pasta já juntada na main e sem nada por commitar é sobra de limpeza, não andamento: vai para uma linha recolhida.
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const paraLimpar = v.andamento.filter((a) => { const w = porPasta.get(a.pasta); // PR juntado (inclusive em squash, que muda o hash): mesma ramificação, ou o último commit da pasta tem o título do PR juntado
    const semNum = (t) => String(t || '').replace(/\s*\(#\d+\)\s*$/, '').trim()
    const juntadaPorPR = w?.branch && w.naoEnviados === 0 && (d.prs?.juntados || []).some((p) => p.branch === w.branch || (a.fazendo && semNum(p.titulo) === semNum(a.fazendo)))
    return w && (w.jaNaMain && !w.temCommitProprio || juntadaPorPR) && !(w.alterados || []).length && norm(w.pasta) !== norm(projeto.pasta) && w.branch !== 'main' })
  const limparSet = new Set(paraLimpar)
  const andamento = v.andamento.filter((a) => !limparSet.has(a)).map((a) => {
    const w = porPasta.get(a.pasta)
    const pr = w?.branch && v.prPorBranch.get(w.branch)
    const ci = pr ? CI[pr.ci] || CI.sem : null
    return `<tr${a.ordem ? ' class="feito"' : ''}><td><code>${esc(a.nome)}</code>${a.fazendo ? `<small>${esc(a.fazendo.length > 110 ? a.fazendo.slice(0, 109) + '…' : a.fazendo)}</small>` : ''}</td><td><code>${esc(a.branch)}</code></td><td>${w?.naoEnviados > 0 ? `${w.naoEnviados} ${plural(w.naoEnviados, 'commit', 'commits')}` : '—'}</td><td>${pr ? `#${pr.numero}` : 'sem PR'}</td><td>${ci ? selo(ci[0], ci[1]) : seloCIMain(a, d.vivo.ciMain)}</td><td>${a.situacao.map(([c, t]) => selo({ ok: 'ok', and: 'am', blq: 'al', pen: 'mut', ac: 'ok' }[c] || 'mut', t)).join(' ')}</td></tr>`
  }).join('')
  const emAnd = `<section class="card" aria-label="Em andamento"><h2>Em andamento</h2><div class="rolar"><table><thead><tr><th>Pasta</th><th>Branch</th><th>À frente</th><th>PR</th><th>CI</th><th>Situação</th></tr></thead><tbody>${andamento || '<tr><td colspan="6" class="vazio">Nenhuma pasta de trabalho.</td></tr>'}</tbody></table></div>${paraLimpar.length ? `<details class="limpar"><summary>${paraLimpar.length} ${plural(paraLimpar.length, 'pasta para limpar', 'pastas para limpar')} <span class="mut">(já estão na main; nada a commitar)</span></summary><p class="nota">${paraLimpar.map((a) => `<code>${esc(a.nome)}</code>`).join(' · ')}</p></details>` : ''}</section>`

  // pronto
  const prontoItens = d.prs.erro || d.prs.semGithub ? [] : v.prontoPRs
  // Pronto: recolhido por padrão (o painel lembra aberto/fechado), no fim da página. Aberto: as 5 últimas entregas, uma linha cada.
  const prontoOrd = [...prontoItens].sort((a, b) => (b.quando || 0) - (a.quando || 0))
  const prontoVer = prontoTodas ? prontoOrd : prontoOrd.slice(0, 5)
  const ultima = prontoOrd[0]?.quando ? ` <span class="quando">· última em ${data(prontoOrd[0].quando)}</span>` : ''
  const prontasTarefas = linhasProntas(estadoTarefas(d))
  const prontoLinhas = prontasTarefas.map(({ t, motivoPronto }) => `<div class="lin curta"><span class="quando">agora</span><span class="tx">${esc(t.pasta)} — ${esc(simplificar(String(t.oque)))} <span class="sub">saiu de “Trabalhando agora”: ${esc(motivoPronto)}</span></span></div>`).join('')
  const pronto = `<details class="card pronto rec" id="pronto" data-lembrar="novo-pronto"${prontoTodas || prontasTarefas.length ? ' open' : ''}><summary><h2>Pronto · ${d.prs.erro ? '—' : prontoItens.length + prontasTarefas.length}${ultima}</h2></summary>${prontoLinhas}${d.prs.erro ? '<p class="nota aviso">O GitHub não respondeu agora; a lista volta na próxima atualização.</p>'
    : prontoVer.map((p) => `<div class="lin curta"><span class="quando">${data(p.quando)}</span><span class="tx">${esc(String(p.titulo).length > 70 ? String(p.titulo).slice(0, 67) + '…' : p.titulo)}${link(p.url, 'ver')}</span></div>`).join('') || '<p class="vazio">Nada novo nos últimos 7 dias.</p>'}${!prontoTodas && prontoOrd.length > 5 ? `<p class="nota"><a href="/novo/p/${esc(projeto.apelido)}?pronto=todas#pronto">ver todas (${prontoOrd.length})</a></p>` : ''}
<details class="tec"><summary>Commits da ${esc(ref || 'main')} nesse período (${d.main.commits.length})</summary><ul>${d.main.commits.map((c) => `<li><span class="quando">${data(c.quando)}</span> <code>${esc(c.hash)}</code> ${esc(c.assunto)}</li>`).join('')}</ul></details></details>`

  // trabalho do dia do gerente
  const gerente = planoDoDiaHtml(projeto, { volta: `/novo/p/${projeto.apelido}`, porta: lerRobo().porta })

  // fases
  const fasesHtml = fasesCard(d, projeto)
  const decidido = v.jaDecidido.length ? `<section class="card" aria-label="Já decidido"><h2>Já decidido</h2>${v.jaDecidido.map((j) => `<p class="item-p">${esc(j.alvo)} <span class="quando">· ${esc(j.motivo)}</span></p>`).join('')}</section>` : ''
  const ro = v.robo && !v.robo.ausente ? `<section class="card" aria-label="Robô neste projeto"><h2>Robô neste projeto</h2><p class="item-p">${v.robo.avaliadas.filter((t) => t.situacao !== 'feita').map((t) => `<b>${esc(t.id)}</b> ${esc(ROT_ROBO[t.situacao] || t.situacao)}`).join(' · ') || 'Nenhuma tarefa aberta.'}</p><a class="mais" href="/novo/robo">Abrir o robô</a></section>` : ''

  // sessões do Claude deste projeto
  const sess = `<section class="card sessoes tec">${blocoSessoes(d.atividade, { comProjeto: false, titulo: 'h2', volta: `/novo/p/${projeto.apelido}` })}</section>`

  // cabeçalho do projeto
  const abertos = d.prs.abertos || []
  const ciTxt = d.prs.erro || d.prs.semGithub ? '' : abertos.some((p) => p.ci === 'vermelho') ? ' · CI vermelho' : abertos.length ? ' · CI verde' : ''
  const f = estadoFetch.get(projeto.pasta) || {}
  const subtTec = `${projeto.github ? `<code>${esc(projeto.github)}</code> · ` : ''}<code>${esc((ref || 'main').replace(/^origin\//, ''))}</code>${d.main.atualizadaEm ? ` lida do GitHub ${ha(d.main.atualizadaEm)}` : ''}${ciTxt}${d.prs.erro || d.prs.semGithub ? '' : ` · ${abertos.length} ${plural(abertos.length, 'PR aberto', 'PRs abertos')}`}`
  const subt = `<span class="simp">${esc(pj.total ? textoPar(pj.suas, pj.total) : 'tudo em dia')}</span><span class="tec">${subtTec}</span>`
  const avisos = (d.prs.erro ? aviso(`GitHub indisponível: ${d.prs.erro}. PRs, CI e conflitos não aparecem; nada antigo é mostrado no lugar.`) : '')
    + (d.prs.semGithub ? '<p class="nota aviso">Este projeto não tem “github” no projetos.json: PRs e CI não aparecem.</p>' : '')
    + (particular(projeto) ? '<p class="nota aviso">A pasta local é particular e não é comparada com o GitHub.</p>' : '')
    + (d.wt.erro ? aviso(`Não consegui ler as pastas de trabalho: ${d.wt.erro}`) : '')
  const controleNota = d.controle.vazio ? 'Este projeto não tem CONTROLE.md no projetos.json.' : d.controle.erro ? `Atenção: ${d.controle.erro}.` : `Decisões lidas de ${d.controle.fonte}.`

  const corpo = `${avisos}
<div class="titulo-linha"><div style="flex:1;min-width:200px"><h1>${nomeLogo(projeto)}</h1><p class="nv-sub">${subt}</p></div>${botaoModo}</div>
${normais}
${gradeHtml(`p/${projeto.apelido}`, [
  { id: 'andamento', w: 2, topo: true, html: andamentoHtml(andProj, { esperando: pj?.suas ?? null, chave: projeto.apelido }) },
  { id: 'esperando', w: 2, html: secaoEsperando(meus, est, lista, v.robo, { total: pj, enriquecer: rico, volta: `/novo/p/${projeto.apelido}`, apelido: projeto.apelido, extraFim: `<p class="nota tec">${esc(controleNota)}</p>` }) },
  { id: 'alertas', w: 2, html: alertas },
  { id: 'alertas-painel', w: 2, html: cartaoVigiaHtml(vigiaParaPagina(), projeto.apelido) },
  { id: 'trabalhando', w: 2, html: trab },
  { id: 'fases', w: 1, html: fasesHtml },
  { id: 'pronto', w: 1, html: pronto },
  { id: 'robo', w: 1, html: ro },
  { id: 'decidido', w: 1, html: decidido },
  { id: 'sessoes', w: 2, html: sess, cls: 'tec' },
  /* rebaixados para o fim da página */
  { id: 'git-pendente', w: 2, html: gitHtml },
  { id: 'gerente', w: 1, html: gerente },
  { id: 'em-andamento', w: 2, html: emAnd },
])}
<p class="rodape tec">Os mesmos dados da tela atual (dadosProjeto) em ${((Date.now() - t0) / 1000).toFixed(1)} s. ${f.ultimoFim ? `Último git fetch ${ha(f.ultimoFim)}.` : ''}</p>`
  return moldura({ titulo: `${projeto.nome} — ${tituloAba(est)}`, nonce, corpo, barra: cabecalho({ lista, atual: projeto, aba: 'agora', est, volta: `/novo/p/${projeto.apelido}`,
    direita: `<span>${d.main.atualizadaEm ? `GitHub lido ${ha(d.main.atualizadaEm)}` : `atualizado às ${horaMin(geradoEm)}`} · <span id="recarga">atualiza a cada 60 s</span></span><a class="btn" href="${esc(atualizarHref || `/novo/p/${projeto.apelido}?atualizar=1`)}">Atualizar</a>` }) })
}

/* ================= gráficos e fases ================= */
/** /novo/p/<apelido>/graficos: a página de gráficos do projeto (a mesma da tela atual, sem mexer no arquivo do projeto) dentro do layout novo,
    com a barra nova, e as fases com percentual ao lado. A página do projeto entra num iframe da mesma origem (/p/<apelido>/graficos?embutido=1). */
export async function paginaNovoGraficos(projeto, { lista = [], nonce = '' } = {}) {
  const { dados: d, geradoEm } = await dadosProjeto(projeto)
  const est = estadoRobo()
  const moldeGraf = projeto.painelBonito
    ? `<section class="card nv-col graf" aria-label="Gráficos do projeto"><h2>Gráficos</h2><iframe class="graf-frame" src="/p/${esc(projeto.apelido)}/graficos?embutido=1" title="Gráficos de ${esc(projeto.nome)}" loading="eager"></iframe><noscript><p class="nota"><a href="/p/${esc(projeto.apelido)}/graficos">Abrir os gráficos em tela cheia</a></p></noscript></section>`
    : '<section class="card nv-col" aria-label="Gráficos do projeto"><h2>Gráficos</h2><p class="nota">Este projeto não tem página de gráficos no projetos.json; só as fases do plano aparecem.</p></section>'
  const corpo = `<div class="titulo-linha"><div style="flex:1;min-width:200px"><h1>Gráficos e fases</h1><p class="nv-sub">${nomeLogo(projeto)}</p></div>${botaoModo}</div>
<div class="nv-duas">${moldeGraf}<aside class="nv-lado">${fasesCard(d, projeto, { comLink: false })}</aside></div>
<p class="rodape tec">A página de gráficos é a mesma da tela atual (/p/${esc(projeto.apelido)}/graficos), mostrada aqui dentro. Só leitura.</p>`
  return moldura({ titulo: `Gráficos e fases — ${projeto.nome} — ${tituloAba(est)}`, nonce, corpo: depoisDoTitulo(corpo, andamentoTopo({ projeto, est, lista })), barra: cabecalho({ lista, atual: projeto, aba: 'graficos', est, volta: `/novo/p/${projeto.apelido}/graficos`,
    direita: `<span>atualizado às ${horaMin(geradoEm)} · <span id="recarga">atualiza a cada 60 s</span></span><a class="btn" href="${esc(`/novo/p/${projeto.apelido}/graficos`)}">Atualizar</a>` }) })
}

/* ================= fila do robô ================= */
export async function paginaNovoRobo({ lista = [], nonce = '' } = {}) {
  const r = lerRobo()
  const est = estadoRobo()
  const [rc, rt] = r.ausente ? ['mut', '● sem dados'] : r.ativo === false ? ['mut', '● pausado · só commit local'] : ['ok', '● ativo · só commit local']
  let corpo
  if (r.ausente || r.erro || !r.temFila) {
    corpo = `<div class="titulo-linha"><h1>Robô</h1>${botaoModo}</div>${aviso(r.erro ? `Não deu para ler a fila de tarefas (${r.erro}).` : r.ausente ? `Não achei os arquivos da fila de tarefas em ${r.pasta}.` : `Fila não encontrada em ${r.fila}.`)}`
  } else {
    const s = r.status
    const rodando = s?.estado === 'rodando'
    const t = rodando ? r.avaliadas.find((x) => x.id === s.tarefa) : null
    const pct = rodando ? Math.round(((s.etapa || 1) / 3) * 100) : 0
    const atual = rodando ? `<section class="card tarefa-atual" aria-label="Tarefa atual"><div class="topo"><span class="selo ink">${esc(t?.prioridade || '')}</span><h2>${esc(s.tarefa)} · ${esc(s.descricao || t?.descricao || '')}</h2><code class="quando">${esc(s.pasta || '')}</code></div>${barra(pct, true)}
<div class="meta"><span>etapa ${s.etapa || 1} de 3</span><span>ciclo ${s.ciclo}/${s.maxCiclos}</span>${s.pausaPedida ? '<span>pausa pedida: não abre o próximo ciclo</span>' : ''}<span class="tec">PID ${esc(s.pid)}</span></div></section>`
      : `<section class="card tarefa-atual" aria-label="Tarefa atual"><h2>Nada rodando agora</h2><div class="meta"><span>${esc(s?.motivo || (s ? '' : 'A fila ainda não rodou.'))}</span>${r.proxima ? `<span>próxima da fila: <b>${esc(r.proxima)}</b></span>` : ''}</div></section>`
    const linhas = r.avaliadas.map((x) => {
      const dia = r.diarios?.get(x.id)
      return `<tr class="${x.situacao === 'feita' ? 'feito' : ''}"><td><b>${esc(x.id)}</b> <span class="quando">${esc(x.prioridade)}</span><small class="desc">${esc(String(x.descricao).slice(0, 140))}${x.descricao.length > 140 ? '…' : ''}</small>${dia ? `<small class="tec">diário: ${dia.resultado === 'ok' ? 'ok' : 'travou'} em ${esc(dia.minutos)} min${dia.commit ? ` · commit ${esc(dia.commit)}` : ''}${dia.falha ? ` · ${esc(dia.falha)}` : ''}</small>` : ''}</td><td><code>${esc(x.pasta)}</code></td><td>${selo(CLASSE_ROBO[x.situacao] || 'mut', ROT_ROBO[x.situacao] || x.situacao)}${x.id === r.proxima ? ' ' + selo('ok', 'próxima') : ''}</td><td class="quando">${esc(x.motivo)}</td></tr>`
    }).join('')
    const aprovar = r.avaliadas.filter((x) => x.situacao === 'espera_voce' || x.situacao === 'travada')
    const lado = aprovar.length ? `<section class="espera" aria-label="Esperando você"><h2>Esperando você · ${aprovar.length}</h2>${aprovar.map((x) => `<div class="li"><span class="selo bco">${x.situacao === 'travada' ? 'travou' : 'revisão'}</span><span class="tx"><b>${esc(x.id)}</b> · ${esc(String(x.descricao).slice(0, 100))}<span class="sub">${esc(x.motivo)}</span></span></div>`).join('')}</section>` : ''
    const todosDias = [...(r.diarios?.values() || [])].sort((a, b) => b.fim - a.fim)
    const deHoje = todosDias.filter((x) => hojeLocal(x.fim) === hojeLocal(Date.now()))
    const dias = deHoje.length ? deHoje.slice(0, 12) : todosDias.slice(0, 6)
    const url = urlFila(r.porta)
    let lic = { aprovadas: [], pendentes: [] }; try { lic = lerLicoes() } catch { /* sem memória */ }
    const licoes = `<section class="card licoes" id="licoes" aria-label="Lições"><h2>Lições para aprovar · ${lic.pendentes.length}</h2>${lic.pendentes.map((p) => `<div class="lin fino"><span class="tx">“${esc(p.texto)}”<span class="sub">vale para ${esc(p.area)}${p.tarefa ? ` · proposta por ${esc(p.tarefa)}` : ''}</span></span>${soLocal(`<a class="btn prim" href="${esc(url)}#memoria" target="_blank" rel="noopener">Aprovar (na tela do robô)</a>`)}</div>`).join('') || '<p class="vazio">Nenhuma lição esperando.</p>'}<p class="nota tec">${lic.aprovadas.length} lição(ões) já aprovada(s) em DESCOBERTAS.md. Nada entra sem a sua aprovação.</p></section>`
    const diario = `<section class="card diario" aria-label="Diário"><h2>${deHoje.length ? 'Diário de hoje' : 'Diário recente'}</h2>${dias.map((x) => `<div class="lin fino"><code class="hora">${horaMin(x.fim)}</code><span class="tx"${x.resultado === 'ok' ? '' : ' style="color:var(--al)"'}>${esc(x.tarefa || x.id || '')} ${x.resultado === 'ok' ? 'terminou' : 'travou'}${x.commit ? ` · commit <code>${esc(x.commit)}</code>` : ''}${x.falha ? ` · ${esc(x.falha)}` : ''}</span></div>`).join('') || '<p class="vazio">Sem diário ainda.</p>'}</section>`
    corpo = `<div class="titulo-linha"><h1>Robô</h1>${selo(rc, rt)}${botaoFila(est, '/novo/robo')}${soLocal(`<a class="btn prim" href="${esc(url)}" target="_blank" rel="noopener">Nova tarefa (na tela do robô)</a>`)}${botaoModo}</div>${gradeHtml('robo', [
  { id: 'tarefa-atual', w: 2, html: atual },
  { id: 'fila', w: 2, html: `<section class="card" aria-label="Fila"><h2>Fila · ${r.avaliadas.length}</h2><div class="rolar"><table><thead><tr><th>Tarefa</th><th>Pasta</th><th>Estado</th><th>Por quê</th></tr></thead><tbody>${linhas || '<tr><td colspan="4" class="vazio">Fila vazia.</td></tr>'}</tbody></table></div>
<p class="nota tec">Lida de ${esc(r.fila)} com as regras do escalonador, sem rodar nada. Para pausar o robô entre um ciclo e outro, crie o arquivo ${esc(r.pausar)}. Pausar e ligar a fila, e pôr proposta na fila, funcionam aqui (também de outro aparelho, com senha). Nova tarefa e aprovar lições ficam só na tela do robô, no computador do painel: ${soLocal(`<a href="http://127.0.0.1:${esc(r.porta)}/" target="_blank" rel="noopener">abrir</a>`)}.</p></section>` },
  { id: 'espera', w: 1, html: lado },
  { id: 'licoes', w: 1, html: licoes },
  { id: 'diario', w: 2, html: diario },
])}`
  }
  return moldura({ titulo: tituloAba(est), nonce, corpo: depoisDoTitulo(corpo, andamentoTopo({ est, lista })), barra: cabecalho({ lista, atual: null, aba: 'robo', est, volta: '/novo/robo', direita: `<a class="btn" href="">Atualizar</a>` }) })
}

/* ================= plano do dia (gerente) ================= */
const urlFila = (porta) => `http://127.0.0.1:${Number(porta) || 8770}/`
/* A tela do robô (porta própria, com senha da sessão) só abre no computador do painel. Quem entra de outro aparelho (classe "remoto",
   posta por script cedo na página) não vê o link, que não funcionaria, e lê o motivo. O servidor não depende disto: a porta do robô é só local. */
const SO_REMOTO_TEXTO = 'Só no computador do painel (por segurança, a tela do robô não abre de outro aparelho)'
const soLocal = (linkHtml) => `<span class="so-local">${linkHtml}</span><span class="so-remoto mut" title="${esc(SO_REMOTO_TEXTO)}">indisponível aqui: ${esc(SO_REMOTO_TEXTO)}</span>`
/** Pausar/ligar a fila pelo painel (também de outro aparelho, com senha). Em "somente tela" o controle não existe: fica o motivo. */
const botaoFila = (est, volta) => est.somenteTela
  ? `<span class="mut" data-somente-tela>${esc(TEXTO_SOMENTE_TELA)}</span>`
  : `<form method="post" action="/acao/fila" class="em-linha"><input type="hidden" name="acao" value="${est.filaPausada ? 'ligar' : 'pausar'}"><input type="hidden" name="volta" value="${esc(volta)}"><button class="btn">${est.filaPausada ? 'Ligar a fila' : 'Pausar a fila'}</button></form>`
const hojeLocal = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` }

/* Plano do dia de um projeto: tarefas propostas (com o motivo e o estado), perguntas, custo e decisões.
   Só leitura. "Pôr na fila" e "Agora não" são formulários do painel (POST /acao/proposta), que valem também de outro aparelho com senha.
   "Pausar/Ligar gerente" usa o POST /acao/gerente que já existia (checa a origem). */
export function planoDoDiaHtml(projeto, { volta, porta } = {}) {
  if (!projeto.gerente) return `<section class="card" id="gerente" aria-label="Plano do dia"><h2>Plano do dia</h2><p class="nota">Este projeto não tem gerente ligado.</p></section>`
  const somenteTela = somenteTelaRobo()
  const r = trabalhoPendente(lerTrabalhoDoDia(projeto.apelido), projeto)
  let s = { pausado: false, postas: 0, limite: 0, respondidas: 0, custoUSD: 0 }
  let decisoes = []
  try { s = resumoDoDia(projeto) } catch { /* sem registro */ }
  try { decisoes = lerDecisoes().filter((d) => d.projeto === projeto.apelido && hojeLocal(Date.parse(d.quando)) === hojeLocal(Date.now())).slice(-8).reverse() } catch { /* idem */ }
  const estadoSelo = (x) => x.estado === 'na fila' ? (x.sozinho ? selo('ok', 'pôs sozinho na fila') : selo('ok', `na fila${x.filaId ? ` · ${x.filaId}` : ''}`)) : x.estado === 'agora não' ? selo('mut', 'agora não') : selo('am', 'proposta')
  const botoes = (x) => x.estado ? '' : somenteTela ? `<span class="acoes mut" data-somente-tela>${esc(TEXTO_SOMENTE_TELA)}</span>` : `<span class="acoes">${['fila', 'agora-nao'].map((d) => `<form method="post" action="/acao/proposta" class="em-linha"><input type="hidden" name="apelido" value="${esc(projeto.apelido)}"><input type="hidden" name="titulo" value="${esc(x.titulo)}"><input type="hidden" name="decisao" value="${d}"><input type="hidden" name="volta" value="${esc(volta)}"><button class="btn${d === 'fila' ? ' prim' : ''}">${d === 'fila' ? 'Pôr na fila' : 'Agora não'}</button></form>`).join('')}</span>`
  const pausa = `<form method="post" action="/acao/gerente"><input type="hidden" name="apelido" value="${esc(projeto.apelido)}"><input type="hidden" name="acao" value="${s.pausado ? 'ligar' : 'pausar'}"><input type="hidden" name="volta" value="${esc(volta)}"><button class="btn">${s.pausado ? 'Ligar gerente' : 'Pausar gerente'}</button></form>`
  let corpo
  if (!r) corpo = '<p class="nota">O gerente ainda não rodou hoje.</p>'
  else if (!r.ok) corpo = `<p class="nota aviso">Sem trabalho do dia: ${esc(r.aviso)}</p>`
  else corpo = `${r.ultimaFalha ? `<p class="nota aviso">A rodada das ${horaMin(Date.parse(r.ultimaFalha.quando))} falhou (${esc(r.ultimaFalha.aviso)}); abaixo, o trabalho da última rodada que deu certo.</p>` : ''}<p class="nota" style="margin:0 0 8px">Só proposta: nada entra na fila sem o seu OK (ou sem as regras de pôr sozinho).${r.resolvidas ? ` · ${r.resolvidas} já resolvida(s) saíram` : ''}</p>
${(r.perguntas || []).map((x) => `<div class="lin"><span class="selo am">pergunta</span><span class="tx">${esc(x.texto)}${x.sugestao ? `<span class="sub">Sugestão: ${esc(x.sugestao)}</span>` : ''}</span></div>`).join('')}
${(r.tarefas || []).map((x) => `<div class="lin"><span class="selo ink">${esc(x.prioridade)}</span><span class="tx"><b>${esc(x.titulo)}</b>${x.fase ? ` <span class="quando">· Fase ${esc(x.fase)}</span>` : ''}<span class="sub">Por quê: ${esc(x.porque || x.item)}</span><span class="sub tec">onde: ${esc((x.escopo || []).join(', '))} · até ${esc(x.maxArquivos)} arquivos${x.dependeDe ? ` · depende de ${esc(x.dependeDe)}` : ''}</span></span>${estadoSelo(x)}${botoes(x)}</div>`).join('') || '<p class="vazio">Nenhuma tarefa proposta hoje.</p>'}`
  const dec = decisoes.length ? `<details class="rec" open><summary>Decisões de hoje · ${decisoes.length}</summary><ul class="lista-simples">${decisoes.map((d) => `<li><span class="quando">${horaMin(Date.parse(d.quando))}</span> <b>${esc(d.decisao)}</b>: ${esc(d.item)} <span class="mut">— ${esc(d.motivo)}</span></li>`).join('')}</ul></details>` : ''
  const ta = textosAgenda(lerTrabalhoDoDia(projeto.apelido), PASTA_GERENTE)
  const rodou = `${ta.ultima} · ${ta.proxima}${ta.limite ? ` · ${ta.limite}` : ''}`
  return `<section class="card plano-dia" id="gerente" aria-label="Plano do dia"><div class="topo"><h2>Plano do dia</h2>${selo(s.pausado ? 'mut' : 'ok', s.pausado ? 'gerente pausado' : 'gerente ligado')}${pausa}</div>
<p class="nota" style="margin:0 0 8px">${esc(rodou)} · custo do dia US$ ${Number(s.custoUSD || 0).toFixed(2)} · ${s.postas}${s.limite ? ` de ${s.limite}` : ''} tarefas postas sozinho · ${s.respondidas} pergunta(s) respondida(s)</p>
${corpo}${dec}</section>`
}

/* Um resumo por projeto, para a visão geral. */
export function resumoPlanosHtml(lista) {
  const cartoes = lista.filter((p) => p.gerente).map((p) => {
    const r = trabalhoPendente(lerTrabalhoDoDia(p.apelido), p)
    let s = { pausado: false, custoUSD: 0, postas: 0 }
    try { s = resumoDoDia(p) } catch { /* sem registro */ }
    const t = r?.ok ? r.tarefas || [] : []
    const livres = t.filter((x) => !x.estado).length
    const nq = (r?.ok ? r.perguntas || [] : []).length
    return `<a class="cartao card" href="/novo/p/${esc(p.apelido)}#gerente"><div class="cab">${logoNovo(p)}<div><h3>${nomeLogo(p)}</h3></div></div><div class="selos">${selo(s.pausado ? 'mut' : 'ok', s.pausado ? 'gerente pausado' : 'gerente ligado')}${r ? '' : selo('mut', 'não rodou hoje')}${r && !r.ok ? selo('al', 'sem plano') : ''}</div>
<div class="prog"><div class="t">${t.length} ${plural(t.length, 'tarefa proposta', 'tarefas propostas')} · ${livres} para decidir · ${nq} ${plural(nq, 'pergunta', 'perguntas')} · US$ ${Number(s.custoUSD || 0).toFixed(2)}</div></div></a>`
  })
  if (!cartoes.length) return ''
  return `<section id="plano-dia" aria-label="Plano do dia"><h2 style="margin-bottom:12px">Plano do dia</h2><div class="cartoes">${cartoes.join('')}</div></section>`
}

/* ================= atividade das sessões ================= */
export async function paginaNovoAtividade({ projeto = null, lista = [], nonce = '' } = {}) {
  const todas = lerAtividade()
  const r = projeto ? filtrar(todas, doProjeto(projeto)) : todas
  const est = estadoRobo()
  const ok = r && !r.ausente && !r.erro
  const subs = ok ? r.trabalhando.reduce((n, s) => n + s.subagentes.filter((x) => x.estado === 'rodando').length, 0) : 0
  const aprov = ok ? r.esperando : []
  const alertas = itensAlerta(r, { comProjeto: !projeto })
  const resumo = ok ? `${r.trabalhando.length} ${plural(r.trabalhando.length, 'sessão aberta', 'sessões abertas')} · ${subs} ${plural(subs, 'subagente rodando', 'subagentes rodando')} · ${aprov.length} ${plural(aprov.length, 'esperando aprovação', 'esperando aprovação')}` : 'sem dados de atividade'
  const nomeProj = (x) => { const p = lista.find((q) => doProjeto(q)(x)); return p ? `<b>${esc(p.nome)}</b> · ` : '' }
  const base = projeto ? `/novo/p/${projeto.apelido}/atividade` : '/novo/atividade'
  const corpo = `${r?.erro ? aviso(`Não deu para ler a atividade das sessões (${r.erro}).`) : ''}
<div class="titulo-linha"><div style="flex:1;min-width:200px"><h1>Atividade${projeto ? ` · ${nomeLogo(projeto)}` : ' das sessões'}</h1><p class="nv-sub">${esc(resumo)}</p></div>${botaoModo}</div>
<section class="espera" id="aprovacoes" aria-label="Aprovações pendentes"><h2>Aprovações pendentes · ${aprov.length}</h2>${aprov.map((w) => `<div class="li"><span class="selo bco">aprovação</span><span class="tx">${projeto ? '' : nomeProj(w)}Sessão <code>${esc(String(w.sessao || '').slice(0, 8))}</code> pede para usar <code>${esc(w.ferramenta)}</code><span class="sub">Aprove ou negue na própria sessão do Claude.</span></span><span class="quando">há ${esc(duracao(w.haMs))}</span></div>`).join('') || '<div class="li"><span class="tx">Nenhuma aprovação pendente.</span></div>'}</section>
${alertas.length ? `<section id="alertas" class="alerta" aria-label="Alertas">${ICONE_ALERTA}<ul>${alertas.join('')}</ul></section>` : ''}
<section class="card sessoes" id="sessoes" aria-label="Sessões">${blocoSessoes(r, { comProjeto: !projeto, titulo: 'h2', volta: base })}</section>
<p class="rodape tec">${projeto ? `Só o que é de ${esc(projeto.nome)}. ` : ''}Lido dos ganchos das sessões (lerAtividade); “sem resposta” = sem evento há ${esc(ok ? r.fantasmaMin ?? 30 : 30)} min. Só leitura.</p>`
  return moldura({ titulo: `Atividade — ${tituloAba(est)}`, nonce, corpo: depoisDoTitulo(corpo, andamentoTopo({ projeto, est, lista })), barra: cabecalho({ lista, atual: projeto, aba: 'atividade', est, volta: base, direita: `<a class="btn" href="">Atualizar</a>` }) })
}
