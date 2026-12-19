/*
 * Cartões móveis e regulaveis da tela nova (/novo, /novo/p/<apelido>, /novo/robo).
 *
 * - O servidor monta a página JÁ na ordem e nos tamanhos salvos (local/painel/layouts.json, pasta trocável por PAINEL_LAYOUTS),
 *   por página: chave "geral", "robo" ou "p/<apelido>". Assim vale em qualquer janela (navegador ou app) e nada pula.
 * - Só uma gravação nova: POST /acao/layout (mesma checagem de origem das outras; corpo pequeno e validado: só ids de cartão
 *   conhecidos e números limitados). "Voltar ao padrão" apaga o layout da página.
 * - O navegador (cartoesCliente) cuida de mover (Pointer Events + teclado), do tamanho e de minimizar. A atualização parcial
 *   (atualizar_parcial.mjs) não mexe no que está sendo arrastado (classe cm-ocupado) e traz a mesma ordem que o servidor salvou.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const pasta = () => resolve(process.env.PAINEL_LAYOUTS || join(RAIZ, 'local', 'painel'))
const arquivo = () => join(pasta(), 'layouts.json')

export const IDS = {
  geral: ['esperando', 'alertas', 'alertas-painel', 'robo-faixa', 'projetos', 'plano-dia', 'sessoes'],
  robo: ['tarefa-atual', 'fila', 'espera', 'licoes', 'diario'],
  projeto: ['esperando', 'git-pendente', 'alertas', 'alertas-painel', 'trabalhando', 'gerente', 'fases', 'em-andamento', 'pronto', 'robo', 'decidido', 'sessoes'],
}
export const ROTULOS = {
  andamento: 'Andamento', esperando: 'Esperando por você', alertas: 'Alertas', 'alertas-painel': 'Alertas do painel', 'robo-faixa': 'Robô', projetos: 'Projetos', 'plano-dia': 'Plano do dia', sessoes: 'Sessões do Claude',
  'tarefa-atual': 'Tarefa atual', fila: 'Fila', espera: 'Esperando você', licoes: 'Lições', diario: 'Diário',
  'git-pendente': 'Para enviar ou juntar', trabalhando: 'Trabalhando agora', gerente: 'Plano do dia', fases: 'Fases do plano', 'em-andamento': 'Em andamento',
  pronto: 'Pronto', robo: 'Robô neste projeto', decidido: 'Já decidido',
}
export const LIMITES = { maxCartoes: 20, hMin: 80, hMax: 3000, maxPaginas: 60, maxCorpo: 4096 }

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** "geral", "robo" ou "p/<apelido>". Devolve o tipo da página (para saber os ids que valem) ou null. */
export function tipoDaPagina(chave) {
  if (chave === 'geral') return 'geral'
  if (chave === 'robo') return 'robo'
  return /^p\/[a-z0-9-]{1,40}$/.test(String(chave)) ? 'projeto' : null
}

/** Valida um layout (já como objeto): ordem sem repetição, só ids da página, w 1 ou 2, col 1 ou 2 (opcional: layout antigo não tem), h inteiro limitado, min booleano. */
export function limparLayout(pagina, bruto) {
  const tipo = tipoDaPagina(pagina)
  if (!tipo) return { ok: false, motivo: 'página desconhecida' }
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { ok: false, motivo: 'layout inválido' }
  const validos = new Set(IDS[tipo])
  const ordem = bruto.ordem
  if (!Array.isArray(ordem) || ordem.length > LIMITES.maxCartoes) return { ok: false, motivo: 'ordem inválida' }
  const vistos = new Set()
  for (const id of ordem) {
    if (typeof id !== 'string' || !validos.has(id)) return { ok: false, motivo: 'cartão desconhecido' }
    if (vistos.has(id)) return { ok: false, motivo: 'cartão repetido' }
    vistos.add(id)
  }
  const itens = {}
  const brutoItens = bruto.itens ?? {}
  if (typeof brutoItens !== 'object' || Array.isArray(brutoItens) || brutoItens === null) return { ok: false, motivo: 'itens inválidos' }
  for (const [id, v] of Object.entries(brutoItens)) {
    if (!validos.has(id)) return { ok: false, motivo: 'cartão desconhecido' }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, motivo: 'item inválido' }
    const w = v.w ?? 1
    if (w !== 1 && w !== 2) return { ok: false, motivo: 'largura inválida' }
    let h = v.h ?? null
    if (h !== null) {
      if (!Number.isInteger(h) || h < LIMITES.hMin || h > LIMITES.hMax) return { ok: false, motivo: 'altura inválida' }
    }
    if (v.min !== undefined && typeof v.min !== 'boolean') return { ok: false, motivo: 'minimizado inválido' }
    if (v.col !== undefined && v.col !== 1 && v.col !== 2) return { ok: false, motivo: 'coluna inválida' }
    itens[id] = { w, h, min: v.min === true }
    if (v.col !== undefined) itens[id].col = v.col
  }
  return { ok: true, layout: { ordem, itens } }
}

/** Corpo do POST: texto JSON { pagina, ordem, itens } ou { pagina, apagar: true }. */
export function validarPedido(texto, apelidos) {
  if (typeof texto !== 'string' || texto.length > LIMITES.maxCorpo) return { ok: false, motivo: 'pedido grande demais' }
  let o
  try { o = JSON.parse(texto) } catch { return { ok: false, motivo: 'JSON inválido' } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, motivo: 'pedido inválido' }
  const tipo = tipoDaPagina(o.pagina)
  if (!tipo) return { ok: false, motivo: 'página desconhecida' }
  if (tipo === 'projeto' && apelidos && !apelidos.includes(o.pagina.slice(2))) return { ok: false, motivo: 'projeto desconhecido' }
  if (o.apagar === true) return { ok: true, pagina: o.pagina, apagar: true }
  const r = limparLayout(o.pagina, { ordem: o.ordem, itens: o.itens })
  return r.ok ? { ok: true, pagina: o.pagina, layout: r.layout } : r
}

function lerTudo() {
  try {
    if (!existsSync(arquivo())) return {}
    const j = JSON.parse(readFileSync(arquivo(), 'utf8').replace(/^\uFEFF/, ''))
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {}
  } catch { return {} }
}
function gravarTudo(obj) {
  mkdirSync(pasta(), { recursive: true })
  const tmp = `${arquivo()}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(obj, null, 1))
  renameSync(tmp, arquivo())
}

/** O layout salvo da página, ou null (sem arquivo, estragado ou com id que não existe mais: volta ao padrão). */
export function lerLayout(pagina) {
  const bruto = lerTudo()[pagina]
  if (!bruto) return null
  const r = limparLayout(pagina, bruto)
  return r.ok ? r.layout : null
}
export function gravarLayout(pagina, layout) {
  const r = limparLayout(pagina, layout)
  if (!r.ok) return r
  const tudo = lerTudo()
  if (!(pagina in tudo) && Object.keys(tudo).length >= LIMITES.maxPaginas) return { ok: false, motivo: 'páginas demais' }
  tudo[pagina] = r.layout
  gravarTudo(tudo)
  return { ok: true }
}
export function apagarLayout(pagina) {
  const tudo = lerTudo()
  if (pagina in tudo) { delete tudo[pagina]; gravarTudo(tudo) }
  return { ok: true }
}

/**
 * Divide os cartões (já na ordem) em faixas: cartão largo (w 2) é uma faixa só dele; os vizinhos de largura 1 formam uma faixa
 * de duas colunas. Cartão sem "col" (layout antigo ou cartão novo) entra alternando 1, 2, 1, 2... dentro da faixa.
 * Devolve [{ larga: item } | { duas: [[col 1], [col 2]] }], item = { c, it }.
 */
export function faixas(itensOrdenados) {
  const out = []
  let atual = null, n = 0
  for (const x of itensOrdenados) {
    if (x.w === 2) { out.push({ larga: x }); atual = null; continue }
    if (!atual) { atual = { duas: [[], []] }; out.push(atual); n = 0 }
    const col = x.it.col === 1 || x.it.col === 2 ? x.it.col : (n % 2) + 1
    atual.duas[col - 1].push(x)
    n++
  }
  return out
}

/**
 * Monta a grade de cartões da página: faixas largas e faixas de duas colunas explícitas, na ordem salva
 * (cartões novos ou sem registro entram no fim, na ordem padrão).
 * `cartoes`: [{ id, html, w (padrão 1 ou 2), cls }]; cartão com html vazio não entra.
 */
export function gradeHtml(pagina, cartoes) {
  const lay = lerLayout(pagina)
  const lista = cartoes.filter((c) => c.html && String(c.html).trim())
  const pos = new Map((lay?.ordem || []).map((id, i) => [id, i]))
  // c.topo = bloco que fica sempre em primeiro (o Andamento), mesmo com ordem salva antiga
  const ordenada = lista.map((c, i) => ({ c, k: c.topo ? -1 : pos.has(c.id) ? pos.get(c.id) : 1000 + i })).sort((a, b) => a.k - b.k).map((x) => x.c)
  const cartaoHtml = (x) => {
    const { c, it, w } = x
    const h = it.h ?? null
    const min = it.min === true
    const rot = ROTULOS[c.id] || c.id
    return `<div class="cm${c.cls ? ' ' + esc(c.cls) : ''}" id="cm-${esc(c.id)}" data-cid="${esc(c.id)}" data-w="${w}"${h ? ` data-h="${h}" style="--h:${h}px"` : ''}${min ? ' data-min="1"' : ''}>`
      + `<div class="cm-bar"><button type="button" class="cm-pega" aria-pressed="false" aria-label="Mover o cartão ${esc(rot)}. Enter pega, setas movem, Enter solta, Esc cancela" title="Segure e arraste para mover">`
      + `<span class="cm-grip" aria-hidden="true">⠿</span><span class="cm-rot">${esc(rot)}</span></button>`
      + `<button type="button" class="cm-min" aria-pressed="${min ? 'true' : 'false'}" aria-label="${min ? 'Expandir' : 'Minimizar'} o cartão ${esc(rot)}" title="${min ? 'Expandir' : 'Minimizar'}"><span aria-hidden="true">${min ? '+' : '–'}</span></button></div>`
      + `<div class="cm-corpo">${c.html}</div><span class="cm-tam" aria-hidden="true" title="Arraste para mudar o tamanho"></span></div>`
  }
  const itens = ordenada.map((c) => { const it = lay?.itens?.[c.id] || {}; return { c, it, w: it.w ?? c.w ?? 1 } })
  const cm = faixas(itens).map((f) => f.larga ? cartaoHtml(f.larga)
    : `<div class="nv-duas">${f.duas.map((col, i) => `<div class="nv-col" data-col="${i + 1}">${col.map(cartaoHtml).join('')}</div>`).join('')}</div>`).join('')
  return `<div class="nv-cartoes"><div class="nv-grade" data-pagina="${esc(pagina)}">${cm}</div>`
    + `<div class="cm-acoes"><button type="button" class="cm-reset" data-pagina="${esc(pagina)}">Voltar ao padrão</button></div>`
    + `<div class="cm-sr" id="cm-aviso" role="status" aria-live="polite" data-fixo></div></div>`
}

/* ---------------- navegador ---------------- */
/*
 * Duas colunas explícitas: .nv-grade tem faixas; cartão largo (data-w=2) é uma faixa só dele (filho direto da grade) e os de
 * largura 1 ficam em .nv-duas > .nv-col[data-col=1|2]. Ao arrastar, o cartão sai do fluxo (position:fixed, segue o ponteiro) e
 * só um "lugar reservado" (.cm-lugar, mesmo tamanho) anda entre as colunas; os outros só deslizam na vertical dentro da coluna.
 */
/* eslint-disable */
export function cartoesCliente(win) {
  var doc = win.document
  var CORTE = 6
  var sessao = null, pend = null, tam = null, soltou = 0

  function reduz() { try { return win.matchMedia('(prefers-reduced-motion: reduce)').matches } catch (e) { return false } }
  function celular() { try { return win.matchMedia('(max-width: 600px)').matches } catch (e) { return false } }
  function cartoes(g) { return Array.prototype.slice.call(g.querySelectorAll('.cm')) }
  function filhos(pai) { return Array.prototype.filter.call(pai.children, function (c) { return c.classList.contains('cm') }) }
  function largo(c) { return c.getAttribute('data-w') === '2' }
  function colDe(c) { var p = c.parentNode; return p && p.classList && p.classList.contains('nv-col') ? (+p.getAttribute('data-col') === 2 ? 2 : 1) : 0 }
  function gradeDe(c) { return c.closest('.nv-grade') }
  function aviso(t) { var a = doc.getElementById('cm-aviso'); if (a) { a.textContent = ''; win.setTimeout(function () { a.textContent = t }, 30) } }
  function rotulo(c) { var r = c.querySelector('.cm-rot'); return r ? r.textContent : c.getAttribute('data-cid') }
  function posicaoTxt(c, g) {
    if (largo(c)) { var fs = Array.prototype.filter.call(g.children, function (x) { return x.classList.contains('cm') || x.classList.contains('nv-duas') }); return 'faixa ' + (fs.indexOf(c) + 1) + ' de largura total' }
    var col = colDe(c), n = 0, i, l = cartoes(g)
    for (i = 0; i < l.length; i++) { if (!largo(l[i]) && colDe(l[i]) === col) n++; if (l[i] === c) break }
    return 'posição ' + n + ' da coluna ' + col
  }
  function assin(g) { return cartoes(g).map(function (c) { return c.getAttribute('data-cid') + ':' + (largo(c) ? 'L' : colDe(c)) }).join() }
  function fotos(lista) { var m = new Map(); lista.forEach(function (e) { m.set(e, e.getBoundingClientRect()) }); return m }
  function deslizar(lista, antes) {
    if (reduz()) return
    lista.forEach(function (e) {
      var a = antes.get(e); if (!a || !e.animate) return
      var d = e.getBoundingClientRect(), dx = a.left - d.left, dy = a.top - d.top
      if (!dx && !dy) return
      e.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 180, easing: 'ease-out' })
    })
  }
  function salvar(g) {
    var itens = {}, ordem = []
    cartoes(g).forEach(function (c) {
      var id = c.getAttribute('data-cid'), h = c.getAttribute('data-h')
      ordem.push(id)
      itens[id] = { w: largo(c) ? 2 : 1, h: h ? Math.round(+h) : null, min: c.hasAttribute('data-min'), col: largo(c) ? 1 : (colDe(c) || 1) }
    })
    try {
      win.fetch('/acao/layout', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pagina: g.getAttribute('data-pagina'), ordem: ordem, itens: itens }) })
    } catch (e) { /* sem como salvar */ }
  }
  function nova(tag, cls) { var e = doc.createElement(tag); e.className = cls; return e }
  function tirarFaixasVazias(g) {
    Array.prototype.slice.call(g.querySelectorAll('.nv-duas')).forEach(function (b) { if (!b.querySelector('.cm')) b.parentNode.removeChild(b) })
  }
  /* refaz as faixas conforme a largura de cada cartão (depois de mudar o tamanho): vizinhos de largura 1 viram uma faixa de duas colunas */
  function montar(g) {
    var lista = cartoes(g), novos = [], atual = null, n1 = 0, n2 = 0
    lista.forEach(function (c) {
      if (largo(c)) { novos.push(c); atual = null; return }
      if (!atual) { atual = nova('div', 'nv-duas'); var a = nova('div', 'nv-col'), b = nova('div', 'nv-col'); a.setAttribute('data-col', '1'); b.setAttribute('data-col', '2'); atual.appendChild(a); atual.appendChild(b); novos.push(atual); n1 = 0; n2 = 0 }
      var col = colDe(c) || (n1 <= n2 ? 1 : 2)
      atual.children[col - 1].appendChild(c)
      if (col === 1) n1++; else n2++
    })
    Array.prototype.slice.call(g.children).forEach(function (k) { if (novos.indexOf(k) < 0) g.removeChild(k) })
    novos.forEach(function (k) { g.appendChild(k) })
  }

  /* ---- onde o lugar reservado entra (nada além dele muda de coluna) ---- */
  function reposicionar(s) {
    var g = s.g, el = s.el, lug = s.lug, r = el.getBoundingClientRect()
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2, pai, ref = null, i, c, lista
    if (s.largo) {
      var gr = g.getBoundingClientRect()
      pai = g
      lista = Array.prototype.filter.call(g.children, function (b) { return b !== el && b !== lug })
      for (i = 0; i < lista.length; i++) { if (lista[i].offsetTop + lista[i].offsetHeight / 2 > cy - gr.top) { ref = lista[i]; break } }
    } else {
      var bandas = Array.prototype.slice.call(g.querySelectorAll('.nv-duas')), banda = null, dm = 1e12, d, rb
      for (i = 0; i < bandas.length; i++) {
        rb = bandas[i].getBoundingClientRect()
        d = cy < rb.top ? rb.top - cy : cy > rb.bottom ? cy - rb.bottom : 0
        if (d < dm) { dm = d; banda = bandas[i] }
      }
      if (!banda) return
      var c1 = banda.children[0], c2 = banda.children[1], r1 = c1.getBoundingClientRect(), r2 = c2.getBoundingClientRect()
      var segunda = celular() ? cy >= r2.top : cx > (r1.right + r2.left) / 2
      pai = segunda ? c2 : c1
      var rp = pai.getBoundingClientRect()
      lista = filhos(pai).filter(function (b) { return b !== el })
      for (i = 0; i < lista.length; i++) { if (lista[i].offsetTop + lista[i].offsetHeight / 2 > cy - rp.top) { ref = lista[i]; break } }
    }
    var prox = lug.nextElementSibling
    while (prox === el) prox = prox.nextElementSibling
    if (lug.parentNode === pai && prox === ref) return
    var outros = cartoes(g).filter(function (b) { return b !== el }), f = fotos(outros)
    pai.insertBefore(lug, ref)
    deslizar(outros, f)
  }
  function seguir(s) { s.el.style.left = (s.x - s.dx) + 'px'; s.el.style.top = (s.y - s.dy) + 'px' }
  function mexer(s) { seguir(s); reposicionar(s) }

  /* ---- arrastar com ponteiro ---- */
  function alcaDe(alvo) {
    if (!alvo || !alvo.closest) return null
    if (alvo.closest('.cm-min,.cm-tam')) return null
    var barra = alvo.closest('.cm-pega')
    if (barra) return barra
    var cm = alvo.closest('.cm'); if (!cm) return null
    var t = alvo.closest('h1,h2,h3,summary')
    if (!t || !cm.contains(t)) return null
    var corpo = cm.querySelector('.cm-corpo')
    if (!corpo || corpo.querySelector('h1,h2,h3,summary') !== t) return null
    if (alvo.closest('a,button,input,select,textarea')) return null
    return t
  }
  doc.addEventListener('pointerdown', function (e) {
    if (sessao || tam) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    var cm = e.target.closest && e.target.closest('.cm')
    if (!cm) return
    var g = gradeDe(cm)
    if (!g) return
    if (e.target.closest('.cm-tam')) {
      var rr = cm.getBoundingClientRect()
      tam = { el: cm, g: g, id: e.pointerId, y0: e.clientY, h0: rr.height, previa: 0 }
      g.classList.add('cm-ocupado'); cm.classList.add('cm-redim')
      try { e.target.setPointerCapture(e.pointerId) } catch (x) { }
      e.preventDefault()
      return
    }
    var h = alcaDe(e.target)
    if (!h) return
    pend = { el: cm, g: g, h: h, id: e.pointerId, x0: e.clientX, y0: e.clientY, tipo: e.pointerType }
  })
  doc.addEventListener('pointermove', function (e) {
    if (tam && e.pointerId === tam.id) { redimensionar(e); return }
    if (pend && e.pointerId === pend.id && !sessao) {
      if (Math.hypot(e.clientX - pend.x0, e.clientY - pend.y0) < CORTE) return
      iniciar(pend, e)
    }
    if (sessao && e.pointerId === sessao.id) {
      sessao.x = e.clientX; sessao.y = e.clientY
      mexer(sessao)
      if (e.cancelable) e.preventDefault()
    }
  })
  function iniciar(p, e) {
    var el = p.el, r = el.getBoundingClientRect(), lug = nova('div', 'cm-lugar')
    lug.setAttribute('aria-hidden', 'true'); lug.style.height = r.height + 'px'
    el.parentNode.insertBefore(lug, el)
    el.style.position = 'fixed'; el.style.left = r.left + 'px'; el.style.top = r.top + 'px'; el.style.width = r.width + 'px'; el.style.height = r.height + 'px'
    sessao = { el: el, g: p.g, id: p.id, dx: p.x0 - r.left, dy: p.y0 - r.top, x: e.clientX, y: e.clientY, lug: lug, largo: largo(el), ass: assin(p.g), rol: 0 }
    pend = null
    p.g.classList.add('cm-ocupado'); el.classList.add('cm-arrasta')
    try { p.h.setPointerCapture(p.id) } catch (x) { }
    sessao.rol = win.setInterval(function () {
      if (!sessao) return
      var d = sessao.y < 50 ? -14 : sessao.y > win.innerHeight - 50 ? 14 : 0
      if (d) { win.scrollBy(0, d); mexer(sessao) }
    }, 30)
  }
  function terminar(cancelar) {
    var s = sessao; if (!s) return
    sessao = null; win.clearInterval(s.rol)
    var el = s.el, g = s.g, de = el.getBoundingClientRect(), outros = cartoes(g).filter(function (b) { return b !== el }), f = fotos(outros)
    if (!cancelar && s.lug.parentNode) s.lug.parentNode.insertBefore(el, s.lug)
    if (s.lug.parentNode) s.lug.parentNode.removeChild(s.lug)
    el.style.position = ''; el.style.left = ''; el.style.top = ''; el.style.width = ''; el.style.height = ''
    el.classList.remove('cm-arrasta')
    if (!cancelar) tirarFaixasVazias(g)
    var a = null, n = el.getBoundingClientRect()
    deslizar(outros, f)
    if (!reduz() && el.animate && (de.left !== n.left || de.top !== n.top)) {
      a = el.animate([{ transform: 'translate(' + (de.left - n.left) + 'px,' + (de.top - n.top) + 'px)' }, { transform: 'none' }], { duration: 150, easing: 'ease-out' })
      a.onfinish = a.oncancel = function () { g.classList.remove('cm-ocupado') }
    } else g.classList.remove('cm-ocupado')
    soltou = Date.now()
    if (!cancelar) {
      if (assin(g) !== s.ass) { salvar(g); aviso('Cartão ' + rotulo(el) + ' movido para a ' + posicaoTxt(el, g)) }
    } else aviso('Movimento cancelado')
  }
  doc.addEventListener('pointerup', function (e) {
    if (tam && e.pointerId === tam.id) { fimRedim(); return }
    if (pend && e.pointerId === pend.id) pend = null
    if (sessao && e.pointerId === sessao.id) terminar(false)
  })
  doc.addEventListener('pointercancel', function (e) {
    if (tam && e.pointerId === tam.id) { fimRedim(); return }
    if (pend && e.pointerId === pend.id) pend = null
    if (sessao && e.pointerId === sessao.id) terminar(true)
  })
  // clique logo depois de arrastar não abre nem fecha nada
  doc.addEventListener('click', function (e) {
    if (soltou && Date.now() - soltou < 400 && e.target.closest && e.target.closest('.cm-bar,h1,h2,h3,summary')) { e.preventDefault(); e.stopPropagation() }
  }, true)

  /* ---- tamanho: a altura muda na hora (só a própria coluna se mexe); a largura (1 ou 2 colunas) vale ao soltar ---- */
  var LIM_H_MIN = 80, LIM_H_MAX = 3000
  function redimensionar(e) {
    var t = tam, el = t.el, gr = t.g.getBoundingClientRect(), r = el.getBoundingClientRect()
    var outros = cartoes(t.g).filter(function (c) { return c !== el }), antes = fotos(outros)
    var h = Math.max(LIM_H_MIN, Math.min(LIM_H_MAX, Math.round(t.h0 + (e.clientY - t.y0))))
    el.setAttribute('data-h', String(h)); el.style.setProperty('--h', h + 'px')
    var larg = e.clientX - r.left, atual = largo(el) ? 2 : 1
    var novo = atual === 1 ? (larg > gr.width * 0.75 ? 2 : 1) : (larg < gr.width * 0.6 ? 1 : 2)
    if (celular()) novo = atual
    t.previa = novo
    if (novo !== atual) el.setAttribute('data-previa', String(novo)); else el.removeAttribute('data-previa')
    deslizar(outros, antes)
    if (e.cancelable) e.preventDefault()
  }
  function fimRedim() {
    var t = tam; tam = null
    var el = t.el, g = t.g, mudou = t.previa && t.previa !== (largo(el) ? 2 : 1)
    el.removeAttribute('data-previa')
    if (mudou) {
      var outros = cartoes(g).filter(function (c) { return c !== el }), f = fotos(outros)
      el.setAttribute('data-w', String(t.previa))
      montar(g)
      deslizar(outros, f)
    }
    g.classList.remove('cm-ocupado'); el.classList.remove('cm-redim')
    salvar(g)
    aviso('Cartão ' + rotulo(el) + ' com ' + (largo(el) ? '2 colunas' : '1 coluna') + ' de largura')
  }

  /* ---- minimizar e voltar ao padrão ---- */
  doc.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.cm-min')
    if (b) {
      var cm = b.closest('.cm'), g = gradeDe(cm), antes = fotos(cartoes(g).filter(function (c) { return c !== cm }))
      var min = !cm.hasAttribute('data-min')
      if (min) cm.setAttribute('data-min', '1'); else cm.removeAttribute('data-min')
      b.setAttribute('aria-pressed', min ? 'true' : 'false')
      b.setAttribute('aria-label', (min ? 'Expandir' : 'Minimizar') + ' o cartão ' + rotulo(cm))
      b.title = min ? 'Expandir' : 'Minimizar'
      b.firstChild.textContent = min ? '+' : '–'
      deslizar(cartoes(g).filter(function (c) { return c !== cm }), antes)
      salvar(g)
      aviso('Cartão ' + rotulo(cm) + (min ? ' minimizado' : ' expandido'))
      return
    }
    var r = e.target.closest && e.target.closest('.cm-reset')
    if (r) {
      try {
        win.fetch('/acao/layout', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pagina: r.getAttribute('data-pagina'), apagar: true }) })
          .then(function (resp) { if (resp && resp.ok) win.location.reload() }, function () { })
      } catch (x) { }
    }
  })

  /* ---- teclado: cima/baixo na coluna, esquerda/direita troca de coluna ---- */
  function guardar(g) { return [g].concat(Array.prototype.slice.call(g.querySelectorAll('.nv-col'))).map(function (p) { return { p: p, f: Array.prototype.slice.call(p.children) } }) }
  function desfazer(g, guarda) { guarda.forEach(function (x) { x.f.forEach(function (k) { x.p.appendChild(k) }) }) }
  function mover(s, tecla) {
    var g = s.g, el = s.el, pai = el.parentNode, i, f, outros
    var antesDe, mexeu = false
    if (largo(el)) {
      if (tecla === 'ArrowLeft' || tecla === 'ArrowRight') { aviso('Cartão largo ocupa as duas colunas'); return }
      var fs = Array.prototype.slice.call(g.children); i = fs.indexOf(el)
      if (tecla === 'ArrowUp' && i > 0) { antesDe = fs[i - 1]; mexeu = true }
      if (tecla === 'ArrowDown' && i < fs.length - 1) { antesDe = fs[i + 1].nextSibling; mexeu = true }
    } else {
      var col = colDe(el), irm = filhos(pai), banda = pai.parentNode, cols = banda.children
      i = irm.indexOf(el)
      if (tecla === 'ArrowLeft' || tecla === 'ArrowRight') {
        var alvoCol = tecla === 'ArrowLeft' ? 1 : 2
        if (alvoCol !== col) { var dest = cols[alvoCol - 1], lista = filhos(dest); pai = dest; antesDe = lista[Math.min(i, lista.length)] || null; mexeu = true }
      } else if (tecla === 'ArrowUp') {
        if (i > 0) { antesDe = irm[i - 1]; mexeu = true }
        else if (celular() && col === 2) { pai = cols[0]; antesDe = null; mexeu = true }
        else {
          var bs = Array.prototype.slice.call(g.querySelectorAll('.nv-duas')), k = bs.indexOf(banda)
          if (k > 0) { pai = bs[k - 1].children[col - 1]; antesDe = null; mexeu = true }
        }
      } else if (tecla === 'ArrowDown') {
        if (i < irm.length - 1) { antesDe = irm[i + 1].nextSibling; mexeu = true }
        else if (celular() && col === 1) { pai = cols[1]; antesDe = pai.firstChild; mexeu = true }
        else {
          var bs2 = Array.prototype.slice.call(g.querySelectorAll('.nv-duas')), k2 = bs2.indexOf(banda)
          if (k2 >= 0 && k2 < bs2.length - 1) { pai = bs2[k2 + 1].children[col - 1]; antesDe = pai.firstChild; mexeu = true }
        }
      }
    }
    if (!mexeu) return
    outros = cartoes(g).filter(function (c) { return c !== el })
    f = fotos(outros)
    s.movendo = true
    pai.insertBefore(el, antesDe || null)
    deslizar(outros, f)
    var b = el.querySelector('.cm-pega'); if (b) b.focus({ preventScroll: false })
    s.movendo = false
    aviso('Cartão ' + rotulo(el) + ' movido para a ' + posicaoTxt(el, g))
  }
  function soltarTeclado(cancelar) {
    var s = sessao; if (!s || !s.teclado) return
    sessao = null
    var b = s.el.querySelector('.cm-pega')
    s.g.classList.remove('cm-ocupado'); s.el.classList.remove('cm-pega-ativo')
    if (cancelar) desfazer(s.g, s.guarda); else tirarFaixasVazias(s.g)
    if (b) { b.setAttribute('aria-pressed', 'false'); b.focus() }
    if (cancelar) aviso('Movimento cancelado')
    else if (assin(s.g) !== s.ass) { salvar(s.g); aviso('Cartão ' + rotulo(s.el) + ' solto na ' + posicaoTxt(s.el, s.g)) }
    else aviso('Cartão ' + rotulo(s.el) + ' solto no mesmo lugar')
  }
  doc.addEventListener('keydown', function (e) {
    var b = e.target.closest && e.target.closest('.cm-pega')
    if (!b) return
    var cm = b.closest('.cm'), g = gradeDe(cm)
    if (!g) return
    if (!sessao) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        sessao = { el: cm, g: g, teclado: true, ass: assin(g), guarda: guardar(g) }
        g.classList.add('cm-ocupado'); cm.classList.add('cm-pega-ativo'); b.setAttribute('aria-pressed', 'true')
        aviso('Cartão ' + rotulo(cm) + ' pego, na ' + posicaoTxt(cm, g) + '. Setas: cima e baixo na coluna, esquerda e direita trocam de coluna; Enter solta; Esc cancela.')
      }
      return
    }
    if (!sessao.teclado || sessao.el !== cm) return
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); soltarTeclado(false) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); soltarTeclado(true) }
    else if (/^Arrow(Up|Down|Left|Right)$/.test(e.key)) { e.preventDefault(); mover(sessao, e.key) }
  }, true)
  doc.addEventListener('focusout', function (e) {
    if (sessao && sessao.teclado && e.target.closest && e.target.closest('.cm-pega') && sessao.el.contains(e.target) && !sessao.movendo) {
      win.setTimeout(function () { if (sessao && sessao.teclado && !sessao.el.contains(doc.activeElement) && doc.activeElement !== doc.body) soltarTeclado(false) }, 0)
    }
  })
  return { cartoes: cartoes }
}

export const scriptCartoes = () => `(${cartoesCliente.toString()})(window)`
