/*
 * A página bonita de um projeto (o "painelBonito" do projetos.json, por exemplo um
 * docs/graficos.html, com as barras e os gráficos; campo "graficos"), servida ao vivo em
 * http://127.0.0.1:<porta>/p/<apelido>/graficos (o nome antigo /implantacao continua valendo).
 *
 * A cada abertura ela é montada de novo, SEM gravar nada no disco:
 *   - a página vem da branch principal do GitHub (origin/main, o que já foi juntado); sem ela, da pasta;
 *   - ENTREGAS (o mapa de quadradinhos) sai do "git log <principal> --first-parent" das últimas
 *     26 semanas (uma data por commit), no lugar da lista escrita à mão na página;
 *   - cada <script> da página recebe o nonce da CSP; um selo no canto diz de onde veio e a hora.
 * O servidor roda "git fetch origin" a cada 5 min em todos os projetos, então o que for juntado na
 * main aparece em até ~5,5 min. A página pergunta a cada 30 s a "versão" (/p/<apelido>/graficos/versao)
 * e só se recarrega quando ela muda: o filtro, a busca e o modo apresentação não se perdem à toa.
 *
 * Também lê, sem rodar nada da página (sem eval), as listas FASES e DECISOES, para o painel útil
 * mostrar a barra "Fases por estado" e as decisões paradas. Leitura por expressões simples e
 * conferida: se a contagem não bater, devolve erro em vez de número errado.
 *
 * Só lê. Os comandos git passam por leitura.mjs; nada que vem do navegador vira parâmetro de comando.
 */
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { git } from './leitura.mjs'
import { relativoAoProjeto, absolutoNoProjeto } from './projetos.mjs'
import { SCRIPT_TEMA } from './marca/tema.mjs'

/* Branch principal para leitura: origin/main (ou origin/master); sem remoto, a main local. */
const cachePrincipal = new Map()
export async function principal(projeto) {
  const c = cachePrincipal.get(projeto.pasta)
  if (c && Date.now() - c.em < 300_000) return c.ref
  let ref = null
  for (const r of ['origin/main', 'origin/master', 'main', 'master'])
    if ((await git(['rev-parse', '--verify', '--quiet', `${r}^{commit}`], projeto.pasta)).ok) { ref = r; break }
  cachePrincipal.set(projeto.pasta, { em: Date.now(), ref })
  return ref
}

/* A página da branch principal; sem ela, a da pasta. */
export async function lerPagina(projeto) {
  const rel = relativoAoProjeto(projeto, projeto.painelBonito)
  if (!rel) return null
  const ref = await principal(projeto)
  if (ref) { const r = await git(['show', `${ref}:${rel}`], projeto.pasta); if (r.ok) return { texto: r.saida, fonte: ref, rel } }
  const local = absolutoNoProjeto(projeto, rel)
  return existsSync(local) ? { texto: readFileSync(local, 'utf8').replace(/\r\n/g, '\n'), fonte: 'pasta do projeto', rel } : null
}

/* Monta a página e calcula a "versão" (muda quando a página ou as entregas mudam). */
async function juntar(projeto) {
  const ref = await principal(projeto)
  const [pagina, log] = await Promise.all([lerPagina(projeto), ref ? git(['log', ref, '--first-parent', '--since=26.weeks.ago', '--format=%cs'], projeto.pasta) : { ok: false }])
  if (!pagina) throw new Error(`${projeto.painelBonito || '(painelBonito vazio)'} não encontrado em ${projeto.pasta}`)
  let html = pagina.texto
  let entregas = 'lista escrita na página'
  if (log.ok) {
    const datas = log.saida.split('\n').filter((l) => /^\d{4}-\d{2}-\d{2}$/.test(l)).sort()
    const antes = html
    // Na página a lista ocupa várias linhas: "const ENTREGAS = [ ... ];".
    html = html.replace(/^const ENTREGAS = \[[\s\S]*?\];/m, () => `const ENTREGAS = ${JSON.stringify(datas)};`)
    if (html !== antes) entregas = `${datas.length} commits da ${ref}`
  }
  const versao = createHash('sha256').update(html).digest('hex').slice(0, 16)
  return { html, versao, fonte: pagina.fonte, entregas }
}

export async function versaoImplantacao(projeto) { return (await juntar(projeto)).versao }

/* Script de fora para a caixa "copiar à mão" que a página do portal abre quando o navegador bloqueia a cópia:
   troca o texto por uma frase simples e faz o Esc fechar (o clique fora a página já trata). Não mexe no arquivo do
   portal: observa a tela e, ao ver a caixa (um textarea somente-leitura dentro de uma camada fixa), ajusta. */
export const SCRIPT_CAIXA_COPIAR = `(function(){var FRASE='Selecionei o texto: aperte Ctrl+C para copiar';
function caixa(n){if(!n||n.nodeType!==1)return null;var t=n.matches&&n.matches('textarea[readonly]')?n:n.querySelector&&n.querySelector('textarea[readonly]');if(!t)return null;var f=t;while(f.parentElement&&f.parentElement!==document.body)f=f.parentElement;return {t:t,f:f}}
function ajustar(c){if(c.f.__ajustada)return;c.f.__ajustada=true;var p=c.t.parentElement&&c.t.parentElement.querySelector('p');if(p)p.textContent=FRASE;
try{c.t.focus();c.t.select()}catch(e){}}
new MutationObserver(function(ms){ms.forEach(function(m){m.addedNodes.forEach(function(n){var c=caixa(n);if(c)ajustar(c)})})}).observe(document.documentElement,{childList:true,subtree:true});
document.addEventListener('keydown',function(e){if(e.key!=='Escape')return;var t=document.querySelector('body > div textarea[readonly]');var c=t&&caixa(t.closest('body > div'));if(c){c.f.remove();e.preventDefault()}},true)})()`

export async function paginaImplantacao(projeto, nonce, barra = null, { embutido = false } = {}) {
  const t0 = Date.now()
  const { html, versao, fonte, entregas } = await juntar(projeto)
  const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const base = `/p/${projeto.apelido}`
  const selo = embutido ? '' : `<div class="ao-vivo" title="Entregas: ${entregas}. Montado em ${((Date.now() - t0) / 1000).toFixed(1)} s." style="position:fixed;right:12px;bottom:12px;z-index:50;background:var(--card,#fff);color:var(--tx,#14202e);border:1px solid var(--bd,#999);border-radius:99px;padding:6px 14px;font:12px system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.15);max-width:calc(100vw - 24px)">`
    + `Ao vivo (${fonte}) · montado às ${hora} · <a href="${base}" style="color:var(--ac,#1d4ed8)">o que fazer agora</a> · <a href="/" style="color:var(--ac,#1d4ed8)">todos os projetos</a></div>`
    + (embutido ? '' : `<style>@media print{.ao-vivo{display:none!important}}</style>`)
    + `<script nonce="${nonce}">(function(){var v=${JSON.stringify(versao)};setInterval(function(){fetch(${JSON.stringify(base + '/graficos/versao')},{cache:'no-store'}).then(function(r){return r.ok?r.text():v}).then(function(n){if(n&&n!==v){var a=document.activeElement,u=document.querySelector('dialog[open]')||(a&&/^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName));if(!u)location.reload()}}).catch(function(){})},30000)})()</script>`
  // O tema escolhido no painel (claro, escuro ou automático) vale também aqui: o script vai no fim do
  // <head>, depois dos estilos da página.
  const comNonce = html.replace(/<script>/g, `<script nonce="${nonce}">`).replace('</body>', () => selo + '\n</body>')
  // A barra de cima do painel (opcional) entra por fora: o estilo no <head>, antes do script de tema (que
  // reescreve as regras de modo escuro das folhas que já existem), e o html logo depois de <body>.
  const tema = (barra?.estilo || '') + `<script nonce="${nonce}">${SCRIPT_TEMA}</script><script nonce="${nonce}">${SCRIPT_CAIXA_COPIAR}</script>`
  const titulado = barra?.titulo && /<title>[\s\S]*?<\/title>/.test(comNonce) ? comNonce.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${barra.titulo.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>`) : comNonce
  const comTema = titulado.includes('</head>') ? titulado.replace('</head>', () => tema + '\n</head>') : tema + titulado
  return barra?.html ? comTema.replace(/<body[^>]*>/, (m) => m + '\n' + barra.html) : comTema
}

/* ---------------- FASES e DECISOES, lidas do texto da página (sem eval) ---------------- */
const textoJs = (s) => s.replace(/\\(.)/g, '$1')
const campo = (obj, nome) => { const m = new RegExp(`(?:^|[{,\\s])${nome}:"((?:[^"\\\\]|\\\\.)*)"`).exec(obj); return m ? textoJs(m[1]) : null }
const bloco = (html, nome) => { const m = new RegExp(`^const ${nome} = \\[\\n([\\s\\S]*?)\\n\\];`, 'm').exec(html); return m ? m[1] : null }

export function lerFasesEDecisoes(html) {
  const r = { fases: [], decisoes: [], erroFases: null, erroDecisoes: null }
  // FASES: cada fase começa numa linha " { n:"..." (o mesmo jeito de dividir das páginas de gráficos).
  const bf = bloco(html, 'FASES')
  if (!bf) r.erroFases = 'não achei a lista FASES na página'
  else {
    const inicios = (bf.match(/^\s*\{\s*n:"/gm) || []).length
    const partes = bf.split(/(?=^\s*\{\s*n:")/m).filter((p) => /^\s*\{\s*n:"/.test(p))
    const fases = partes.map((p) => ({ n: campo(p, 'n'), t: campo(p, 't'), s: campo(p, 's') }))
    if (!inicios || partes.length !== inicios || fases.some((f) => !f.n || !f.t || !['ok', 'and', 'pen', 'blq'].includes(f.s)))
      r.erroFases = `a contagem não bateu ou falta campo: ${inicios} início(s), ${fases.filter((f) => f.n && f.t && ['ok', 'and', 'pen', 'blq'].includes(f.s)).length} fase(s) completas`
    else r.fases = fases
  }
  // DECISOES: uma linha por decisão, com t, frase, desde e trava.
  const bd = bloco(html, 'DECISOES')
  if (!bd) r.erroDecisoes = 'não achei a lista DECISOES na página'
  else {
    const linhas = bd.split('\n').filter((l) => l.trim())
    const objetos = linhas.filter((l) => /^\s*\{.*\}\s*,?\s*$/.test(l))
    const decisoes = objetos.map((l) => {
      const tr = /(?:^|[{,\s])trava:\[([^\]]*)\]/.exec(l)
      return { t: campo(l, 't'), frase: campo(l, 'frase'), desde: campo(l, 'desde'), trava: tr ? [...tr[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => textoJs(x[1])) : null }
    })
    if (!linhas.length || objetos.length !== linhas.length || decisoes.some((d) => !d.t || d.frase == null || !/^\d{4}-\d{2}-\d{2}$/.test(d.desde || '') || !d.trava))
      r.erroDecisoes = `a contagem não bateu ou falta campo: ${linhas.length} linha(s), ${decisoes.filter((d) => d.t && d.frase != null && d.desde && d.trava).length} decisão(ões) completas`
    else r.decisoes = decisoes
  }
  return r
}
