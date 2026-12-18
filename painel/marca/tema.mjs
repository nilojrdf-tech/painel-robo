/*
 * Identidade visual do PainelRobô (ver IDENTIDADE.md e tokens.json nesta pasta), usada por todas as
 * páginas do painel. Cores nos temas claro e escuro (o tema segue o do computador), fontes servidas
 * pelo próprio painel (/marca/fontes/, licença OFL) e a marca no topo.
 *
 * Os nomes das variáveis (--bg, --card, --ok, --and...) são os de sempre do painel; só os valores
 * passaram a ser os tokens da identidade:
 *   verde (--ok) = ativo e pronto; âmbar = esperando você (--amb só preenchimento, texto em --and);
 *   vermelho (--blq) = só alerta; cinza (--pen/--mut) = parado. Bordas finas, sem sombras.
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PASTA_MARCA = dirname(fileURLToPath(import.meta.url))
/** Pasta do próprio kit: o projeto que é este kit usa a marca no seletor. */
export const RAIZ_KIT = resolve(PASTA_MARCA, '..', '..')

const FONTES = `
@font-face{font-family:Inter;src:url(/marca/fontes/inter.woff2) format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:"Space Grotesk";src:url(/marca/fontes/space-grotesk.woff2) format("woff2");font-weight:300 700;font-display:swap}
@font-face{font-family:"JetBrains Mono";src:url(/marca/fontes/jetbrains-mono.woff2) format("woff2");font-weight:100 800;font-display:swap}`

export const CORES = `
:root{--bg:#F7F6F2;--card:#FFFFFF;--s3:#EFEDE6;--tx:#15202B;--mut:#5B6672;--bd:#DCDAD3;--marca:#15202B;--ok:#0F7A5C;--okbg:#DDF3EA;--amb:#F0A202;--and:#8A5300;--andbg:#FCEFD2;--pen:#5B6672;--penbg:#EFEDE6;--blq:#B3362A;--blqbg:#F9E3DF;--ac:#0F7A5C;--acbg:#DDF3EA}
@media(prefers-color-scheme:dark){:root{--bg:#11171D;--card:#18212A;--s3:#202B36;--tx:#EEF1F4;--mut:#A3AFBA;--bd:#2A3540;--marca:#EEF1F4;--ok:#34C38F;--okbg:#123B2F;--amb:#F0A202;--and:#FFC24D;--andbg:#3A2C0C;--pen:#A3AFBA;--penbg:#202B36;--blq:#F28B78;--blqbg:#3D1A15;--ac:#34C38F;--acbg:#123B2F}}`

export const LETRAS = `
body{font-family:Inter,"Segoe UI",system-ui,sans-serif}
h1,h2,h3,.titulo{font-family:"Space Grotesk","Segoe UI",system-ui,sans-serif;font-weight:600;letter-spacing:-.01em}
code,pre,kbd,.mono{font-family:"JetBrains Mono",Consolas,ui-monospace,monospace}
.marca-topo{display:inline-flex;align-items:center;margin-right:6px}.marca-topo img{height:30px;width:auto;display:block}`

/** CSS da identidade (fontes + cores + letras), para pôr no começo do <style> de cada página. */
export const CSS_TEMA = FONTES + CORES + LETRAS

/** <link> do ícone da aba: a marca sozinha, estática. */
export const ICONE_ABA = '<link rel="icon" type="image/svg+xml" href="/marca/painelrobo-marca.svg">'

/**
 * Marca horizontal do topo. Animada (olhos acendendo e apagando) só quando o robô está trabalhando
 * numa tarefa; parado ou pausado, estática. Tema escuro: a versão escura. "Reduzir movimento" ligado:
 * sempre a estática (e o próprio SVG animado também para).
 */
export function marcaTopo({ trabalhando = false } = {}) {
  const a = trabalhando ? '-animada' : ''
  const f = (escuro, anim) => `/marca/painelrobo-horizontal${escuro ? '-escuro' : ''}${anim}.svg`
  return `<a class="marca-topo" href="/" title="PainelRobô${trabalhando ? ': robô trabalhando' : ''}"><picture>`
    + `<source srcset="${f(true, '')}" media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)">`
    + `<source srcset="${f(false, '')}" media="(prefers-reduced-motion: reduce)">`
    + `<source srcset="${f(true, a)}" media="(prefers-color-scheme: dark)">`
    + `<img src="${f(false, a)}" alt="PainelRobô" width="150" height="32"></picture></a>`
}

/** A marca sozinha (seletor de projetos), estática, clara ou escura conforme o tema. */
export function marcaSozinha(cls = 'logo') {
  return `<picture><source srcset="/marca/painelrobo-marca-escuro.svg" media="(prefers-color-scheme: dark)">`
    + `<img class="${cls}" src="/marca/painelrobo-marca.svg" alt="PainelRobô"></picture>`
}

/** Este projeto é o próprio kit? (a pasta dele é a raiz deste repositório) */
export const ehOKit = (p) => !!p?.pasta && resolve(p.pasta).toLowerCase() === RAIZ_KIT.toLowerCase()

/**
 * Arquivo da marca pedido em /marca/<nome> (só .svg desta pasta e .woff2 de fontes/), ou null.
 * Nome simples: sem barra invertida, sem "..", sem caminho absoluto.
 */
export function arquivoMarca(nome) {
  const m = /^(fontes\/)?([a-z0-9-]+)\.(svg|woff2)$/.exec(nome || '')
  if (!m || (m[3] === 'woff2') !== !!m[1]) return null
  const abs = join(PASTA_MARCA, m[1] || '', `${m[2]}.${m[3]}`)
  if (!existsSync(abs)) return null
  return { abs, tipo: m[3] === 'svg' ? 'image/svg+xml' : 'font/woff2' }
}

/*
 * Tema escolhido à mão: Automático (segue o computador), Claro ou Escuro. A escolha fica no navegador
 * (localStorage "painelrobo-tema") e vale para todas as páginas do painel, inclusive a de gráficos.
 * Como funciona: as regras "@media (prefers-color-scheme: dark)" do CSS e os <source media=...> dos logos
 * são reescritos no navegador: no Escuro a condição vira sempre verdadeira, no Claro sempre falsa;
 * no Automático voltam ao original. Assim as mesmas cores da identidade servem aos três modos.
 */
export const CHAVE_TEMA = 'painelrobo-tema'
export const SCRIPT_TEMA = `(function(){var K=${JSON.stringify(CHAVE_TEMA)},R=/\\(\\s*prefers-color-scheme\\s*:\\s*dark\\s*\\)/gi,regras=[],fontes=[];
function ler(){try{var t=localStorage.getItem(K);return t==='claro'||t==='escuro'?t:'auto'}catch(e){return 'auto'}}
function troca(o,t){return t==='auto'?o:o.replace(R,t==='escuro'?'(min-width: 0px)':'(max-width: 0px)')}
function juntar(lista){for(var i=0;i<lista.length;i++){var r=lista[i];if(r.media&&r.cssRules){var m=r.media.mediaText;if(R.test(m)){R.lastIndex=0;regras.push([r,m])}R.lastIndex=0}if(r.cssRules)juntar(r.cssRules)}}
for(var s=0;s<document.styleSheets.length;s++){try{juntar(document.styleSheets[s].cssRules)}catch(e){}}
function aplicar(t){for(var i=0;i<regras.length;i++){try{regras[i][0].media.mediaText=troca(regras[i][1],t)}catch(e){}}
for(var j=0;j<fontes.length;j++)fontes[j][0].media=troca(fontes[j][1],t);
var h=document.documentElement;h.setAttribute('data-tema',t);h.style.colorScheme=t==='auto'?'':(t==='escuro'?'dark':'light');
var b=document.getElementById('tema');if(b){var n={auto:['◐','Tema: automático (segue o computador). Clique para claro.'],claro:['☀','Tema: claro. Clique para escuro.'],escuro:['☾','Tema: escuro. Clique para automático.']}[t];b.textContent=n[0];b.title=n[1];b.setAttribute('aria-label',n[1])}}
window.__temaPainel={ler:ler,aplicar:aplicar};aplicar(ler());
document.addEventListener('DOMContentLoaded',function(){var ss=document.querySelectorAll('source[media]');for(var i=0;i<ss.length;i++){var m=ss[i].getAttribute('media');if(R.test(m)){R.lastIndex=0;fontes.push([ss[i],m])}R.lastIndex=0}
var b=document.getElementById('tema');if(b)b.addEventListener('click',function(){var p={auto:'claro',claro:'escuro',escuro:'auto'}[ler()];try{localStorage.setItem(K,p)}catch(e){}aplicar(p)});aplicar(ler())});
window.addEventListener('storage',function(e){if(e.key===K)aplicar(ler())})})()`

/** Botão da barra de cima: só o ícone (◐ automático, ☀ claro, ☾ escuro); o script acerta o ícone. */
export const BOTAO_TEMA = '<button id="tema" class="btn tema" type="button" title="Tema: automático" aria-label="Tema: automático">◐</button>'
