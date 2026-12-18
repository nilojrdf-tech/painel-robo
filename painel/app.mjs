/*
 * PainelRobô como app instalável (Fase 8, parte do computador): manifest, service worker mínimo e avisos na tela.
 * Tudo local e sem serviço externo: o celular e o aviso com o app fechado (Web Push) ficam para depois da VPS (Fase 7).
 *
 * - /app.webmanifest   nome, ícones e cores (sem nome de projeto);
 * - /sw.js             SEM cache nenhum (nada de páginas nem arquivos): só permite instalar e mostrar avisos; assume na hora;
 * - /avisos.json       só leitura: título curto, projeto e quando (os mesmos eventos de chat_avisos.mjs, vindos do registro).
 */
import { existsSync, readFileSync, statSync, openSync, readSync, closeSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pastaChat } from './chat.mjs'
import { avisosDesligados } from './chat_avisos.mjs'
import { VERSAO } from './versao.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
export const PASTA_ICONES = join(aqui, 'app', 'icones')
export const COR_CLARA = '#F7F6F2'
export const COR_ESCURA = '#11171D'

export const ICONES = [
  { src: `/app/icones/icone-192.png?v=${VERSAO.id}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: `/app/icones/icone-512.png?v=${VERSAO.id}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: `/app/icones/maskable-192.png?v=${VERSAO.id}`, sizes: '192x192', type: 'image/png', purpose: 'maskable' },
  { src: `/app/icones/maskable-512.png?v=${VERSAO.id}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
]

export const manifesto = () => ({
  name: 'PainelRobô', short_name: 'PainelRobô', description: 'O painel dos projetos e o robô que toca a fila de tarefas.',
  lang: 'pt-BR', start_url: '/novo', scope: '/', display: 'standalone', background_color: COR_CLARA, theme_color: COR_CLARA, icons: ICONES,
})

/** Tags do <head> das páginas /novo. */
export const PWA_HEAD = `<link rel="manifest" href="/app.webmanifest?v=${VERSAO.id}"><meta name="theme-color" content="${COR_CLARA}" media="(prefers-color-scheme: light)"><meta name="theme-color" content="${COR_ESCURA}" media="(prefers-color-scheme: dark)"><link rel="apple-touch-icon" href="/app/icones/apple-touch-icon.png?v=${VERSAO.id}">`

/** Arquivo de ícone permitido (só nomes conhecidos da pasta painel/app/icones). */
export function arquivoIcone(nome) {
  if (!/^[a-z0-9-]+\.png$/.test(nome || '')) return null
  const abs = join(PASTA_ICONES, nome)
  return existsSync(abs) ? abs : null
}

/* ---------------- service worker ---------------- */
/* Regra do app instalável: o ícone NUNCA abre uma versão antiga. Por isso o service worker NÃO guarda cópia de nada
   (nem de página, nem de arquivo): tudo vem sempre do servidor. Ele existe só para o app poder ser instalado e para os
   avisos na tela. Versão nova assume na hora (skipWaiting + clients.claim) e apaga qualquer cache de versões antigas. */
export const SERVICE_WORKER = `/* PainelRobô: service worker sem cache. Só permite instalar o app e mostrar avisos. */
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))).then(() => self.clients.claim())) })
// Sem tratar a requisição: tudo vai direto à rede, como se o service worker não existisse.
self.addEventListener('fetch', () => {})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const alvo = (e.notification.data && e.notification.data.url) || '/novo'
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) { if ('focus' in c) { if ('navigate' in c) c.navigate(alvo); return c.focus() } }
    return self.clients.openWindow(alvo)
  }))
})
`

/* ---------------- avisos (só leitura) ---------------- */
const MAX_AVISOS = 20
const lerFim = (arq, bytes = 256 * 1024) => {
  try {
    const tam = statSync(arq).size, ini = Math.max(0, tam - bytes), buf = Buffer.alloc(tam - ini), fd = openSync(arq, 'r')
    try { readSync(fd, buf, 0, buf.length, ini) } finally { closeSync(fd) }
    return buf.toString('utf8')
  } catch { return '' }
}

/**
 * { agora, avisos: [{ titulo, projeto, quando }] } com os avisos do robô depois de `desde` (ms ou ISO).
 * Só o motivo curto e fixo de cada evento (nunca o texto da conversa). `projeto` é o apelido ("geral" = visão geral).
 */
export function avisosDesde(desde, lista = [], { pasta, agora = Date.now() } = {}) {
  const dir = pasta || pastaChat()
  const d = /^\d+$/.test(String(desde ?? '')) ? Number(desde) : Date.parse(desde)
  const marca = Number.isFinite(d) ? d : agora - 3600_000
  if (avisosDesligados(dir)) return { agora, avisos: [] }
  const nomes = new Map(lista.map((p) => [p.apelido, p.nome]))
  const avisos = []
  for (const l of lerFim(join(dir, 'registro.jsonl')).split('\n')) {
    if (!l.includes('"aviso"')) continue
    let r; try { r = JSON.parse(l) } catch { continue }
    const q = Date.parse(r.quando)
    if (r.evento !== 'aviso' || !Number.isFinite(q) || q <= marca) continue
    const projeto = r.conversa === 'geral' || nomes.has(r.conversa) ? r.conversa : null
    if (!projeto) continue
    const motivo = String(r.motivo || 'novidade').slice(0, 80)
    avisos.push({ titulo: `${projeto === 'geral' ? 'Visão geral' : nomes.get(projeto)}: ${motivo}`, projeto, quando: q })
  }
  avisos.sort((a, b) => a.quando - b.quando)
  return { agora, avisos: avisos.slice(-MAX_AVISOS) }
}

/* ---------------- script da página (registra o SW e liga os avisos) ---------------- */
export const BOTAO_AVISOS = '<button id="avisos-tela" class="btn" type="button" hidden title="Mostra um aviso do navegador quando o robô precisar de você, terminar algo ou travar">Ligar avisos na tela</button>'
export const SCRIPT_APP = `(function(){
if(!('serviceWorker' in navigator))return;
var K='painelrobo-avisos',D='painelrobo-avisos-desde',b=document.getElementById('avisos-tela'),reg=null;
function registrar(){navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).then(function(r){reg=r;iniciar()}).catch(function(e){try{console.warn('PainelRobô: o app instalável não registrou ('+(e&&e.message||e)+')')}catch(x){}})}
if(document.readyState==='complete')registrar();else window.addEventListener('load',registrar);
function ligado(){try{return localStorage.getItem(K)==='1'&&window.Notification&&Notification.permission==='granted'}catch(e){return false}}
function rotulo(){if(!b)return;b.hidden=!window.Notification||Notification.permission==='denied';b.textContent=ligado()?'Avisos na tela: ligados':'Ligar avisos na tela';b.setAttribute('aria-pressed',ligado()?'true':'false')}
function consultar(){if(!ligado()||!reg)return;var d='0';try{d=localStorage.getItem(D)||String(Date.now())}catch(e){}
fetch('/avisos.json?desde='+encodeURIComponent(d),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(j){if(!j)return;try{localStorage.setItem(D,String(j.agora))}catch(e){}
(j.avisos||[]).forEach(function(a){var ok=/^[a-z0-9-]+$/.test(a.projeto||'');reg.showNotification('PainelRobô',{body:String(a.titulo||'').slice(0,120),tag:'pr-'+a.quando,icon:'/app/icones/icone-192.png',data:{url:ok&&a.projeto!=='geral'?'/novo/p/'+a.projeto:'/novo'}})})}).catch(function(){})}
function iniciar(){rotulo();if(b)b.addEventListener('click',function(){
if(ligado()){try{localStorage.setItem(K,'0')}catch(e){}rotulo();return}
Notification.requestPermission().then(function(p){if(p==='granted'){try{localStorage.setItem(K,'1');localStorage.setItem(D,String(Date.now()))}catch(e){}}rotulo()})});
setInterval(consultar,60000);consultar()}
})()`
