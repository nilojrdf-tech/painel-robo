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
  geral: ['esperando', 'alertas', 'robo-faixa', 'projetos', 'plano-dia', 'sessoes'],
  robo: ['tarefa-atual', 'fila', 'espera', 'licoes', 'diario'],
  projeto: ['esperando', 'git-pendente', 'alertas', 'trabalhando', 'gerente', 'fases', 'em-andamento', 'pronto', 'robo', 'decidido', 'sessoes'],
}
export const ROTULOS = {
  esperando: 'Esperando por você', alertas: 'Alertas', 'robo-faixa': 'Robô', projetos: 'Projetos', 'plano-dia': 'Plano do dia', sessoes: 'Sessões do Claude',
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

/** Valida um layout (já como objeto): ordem sem repetição, só ids da página, w 1 ou 2, h inteiro limitado, min booleano. */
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
    itens[id] = { w, h, min: v.min === true }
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
 * Monta a grade de cartões da página, na ordem salva (cartões novos ou sem registro entram no fim, na ordem padrão).
 * `cartoes`: [{ id, html, w (padrão 1 ou 2), cls }]; cartão com html vazio não entra.
 */
export function gradeHtml(pagina, cartoes) {
  const lay = lerLayout(pagina)
  const lista = cartoes.filter((c) => c.html && String(c.html).trim())
  const pos = new Map((lay?.ordem || []).map((id, i) => [id, i]))
  const ordenada = lista.map((c, i) => ({ c, k: pos.has(c.id) ? pos.get(c.id) : 1000 + i })).sort((a, b) => a.k - b.k).map((x) => x.c)
  const cm = ordenada.map((c) => {
    const it = lay?.itens?.[c.id] || {}
    const w = it.w ?? c.w ?? 1
    const h = it.h ?? null
    const min = it.min === true
    const rot = ROTULOS[c.id] || c.id
    return `<div class="cm${c.cls ? ' ' + esc(c.cls) : ''}" id="cm-${esc(c.id)}" data-cid="${esc(c.id)}" data-w="${w}"${h ? ` data-h="${h}" style="--h:${h}px"` : ''}${min ? ' data-min="1"' : ''}>`
      + `<div class="cm-bar"><button type="button" class="cm-pega" aria-pressed="false" aria-label="Mover o cartão ${esc(rot)}. Enter pega, setas movem, Enter solta, Esc cancela" title="Segure e arraste para mover">`
      + `<span class="cm-grip" aria-hidden="true">⠿</span><span class="cm-rot">${esc(rot)}</span></button>`
      + `<button type="button" class="cm-min" aria-pressed="${min ? 'true' : 'false'}" aria-label="${min ? 'Expandir' : 'Minimizar'} o cartão ${esc(rot)}" title="${min ? 'Expandir' : 'Minimizar'}"><span aria-hidden="true">${min ? '+' : '–'}</span></button></div>`
      + `<div class="cm-corpo">${c.html}</div><span class="cm-tam" aria-hidden="true" title="Arraste para mudar o tamanho"></span></div>`
  }).join('')
  return `<div class="nv-cartoes"><div class="nv-grade" data-pagina="${esc(pagina)}">${cm}</div>`
    + `<div class="cm-acoes"><button type="button" class="cm-reset" data-pagina="${esc(pagina)}">Voltar ao padrão</button></div>`
    + `<div class="cm-sr" id="cm-aviso" role="status" aria-live="polite" data-fixo></div></div>`
}

/* ---------------- navegador ---------------- */
/* eslint-disable */
export function cartoesCliente(win) {
  var doc = win.document
  var CORTE = 6
  var sessao = null, pend = null, tam = null, soltou = 0

  function reduz() { try { return win.matchMedia('(prefers-reduced-motion: reduce)').matches } catch (e) { return false } }
  function celular() { try { return win.matchMedia('(max-width: 600px)').matches } catch (e) { return false } }
  function cartoes(g) { return Array.prototype.filter.call(g.children, function (c) { return c.classList.contains('cm') }) }
  function aviso(t) { var a = doc.getElementById('cm-aviso'); if (a) { a.textContent = ''; win.setTimeout(function () { a.textContent = t }, 30) } }
  function rotulo(c) { var r = c.querySelector('.cm-rot'); return r ? r.textContent : c.getAttribute('data-cid') }
  function colunaDe(c, g) {
    if (celular() || c.getAttribute('data-w') === '2') return 1
    var gr = g.getBoundingClientRect(), r = c.getBoundingClientRect()
    return r.left + r.width / 2 < gr.left + gr.width / 2 ? 1 : 2
  }
  function posicaoTxt(c, g) {
    var col = colunaDe(c, g), n = 0, i
    var l = cartoes(g)
    for (i = 0; i < l.length; i++) { if (colunaDe(l[i], g) === col) n++; if (l[i] === c) break }
    return 'posição ' + n + ' da coluna ' + col
  }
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
      itens[id] = { w: c.getAttribute('data-w') === '2' ? 2 : 1, h: h ? Math.round(+h) : null, min: c.hasAttribute('data-min') }
    })
    try {
      win.fetch('/acao/layout', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pagina: g.getAttribute('data-pagina'), ordem: ordem, itens: itens }) })
    } catch (e) { /* sem como salvar */ }
  }
  function ordemAtual(g) { return cartoes(g).map(function (c) { return c.getAttribute('data-cid') }) }
  function restaurarOrdem(g, ordem) {
    ordem.forEach(function (id) { var c = doc.getElementById('cm-' + id); if (c && c.parentNode === g) g.appendChild(c) })
  }

  /* ---- escolher onde o cartão arrastado entra ---- */
  function destino(g, el, x, y) {
    var outros = cartoes(g).filter(function (c) { return c !== el }), melhor = null, dm = 1e12, i, r, d
    // ponteiro dentro do espaço atual do cartão: nada muda (evita ficar indo e voltando)
    var natural = naturalRect(el)
    if (x >= natural.left && x <= natural.right && y >= natural.top && y <= natural.bottom) return null
    for (i = 0; i < outros.length; i++) {
      r = outros[i].getBoundingClientRect()
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { ref: outros[i], antes: y < r.top + r.height / 2 }
      d = Math.pow(x - (r.left + r.width / 2), 2) + Math.pow(y - (r.top + r.height / 2), 2)
      if (d < dm) { dm = d; melhor = outros[i] }
    }
    if (!melhor) return null
    r = melhor.getBoundingClientRect()
    return { ref: melhor, antes: y < r.top + r.height / 2 || (y < r.bottom && x < r.left) }
  }
  function naturalRect(el) {
    var t = el.style.transform
    el.style.transform = 'none'
    var r = el.getBoundingClientRect()
    el.style.transform = t
    return r
  }
  function seguir(s) {
    var el = s.el, r = naturalRect(el)
    el.style.transform = 'translate(' + (s.x - s.dx - r.left) + 'px,' + (s.y - s.dy - r.top) + 'px)'
  }
  function mexer(s) {
    var d = destino(s.g, s.el, s.x, s.y)
    if (d) {
      var antes = d.antes ? d.ref : d.ref.nextSibling
      if (antes !== s.el && antes !== s.el.nextSibling) {
        var outros = cartoes(s.g).filter(function (c) { return c !== s.el }), f = fotos(outros)
        s.g.insertBefore(s.el, antes)
        deslizar(outros, f)
      }
    }
    seguir(s)
  }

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
    var g = cm.parentNode
    if (e.target.closest('.cm-tam')) {
      var rr = cm.getBoundingClientRect()
      tam = { el: cm, g: g, id: e.pointerId, y0: e.clientY, h0: rr.height, ativo: false }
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
    var r = p.el.getBoundingClientRect()
    sessao = { el: p.el, g: p.g, id: p.id, dx: p.x0 - r.left, dy: p.y0 - r.top, x: e.clientX, y: e.clientY, ordem: ordemAtual(p.g), rol: 0 }
    pend = null
    p.g.classList.add('cm-ocupado'); p.el.classList.add('cm-arrasta')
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
    if (cancelar) restaurarOrdem(s.g, s.ordem)
    var el = s.el, de = el.style.transform
    var r = naturalRect(el), m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(de || '')
    if (!cancelar && !reduz() && el.animate && m) {
      var a = el.animate([{ transform: de }, { transform: 'none' }], { duration: 150, easing: 'ease-out' })
      a.onfinish = a.oncancel = function () { fim() }
    } else fim()
    el.style.transform = ''
    function fim() { el.classList.remove('cm-arrasta'); s.g.classList.remove('cm-ocupado') }
    soltou = Date.now()
    if (!cancelar) {
      if (ordemAtual(s.g).join() !== s.ordem.join()) { salvar(s.g); aviso('Cartão ' + rotulo(el) + ' movido para a ' + posicaoTxt(el, s.g)) }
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

  /* ---- tamanho ---- */
  function redimensionar(e) {
    var t = tam, el = t.el, gr = t.g.getBoundingClientRect(), r = el.getBoundingClientRect()
    var antes = fotos(cartoes(t.g).filter(function (c) { return c !== el }))
    var h = Math.max(LIM_H_MIN, Math.min(LIM_H_MAX, Math.round(t.h0 + (e.clientY - t.y0))))
    el.setAttribute('data-h', String(h)); el.style.setProperty('--h', h + 'px')
    var larg = e.clientX - r.left, atual = el.getAttribute('data-w') === '2' ? 2 : 1
    var novo = atual === 1 ? (larg > gr.width * 0.75 ? 2 : 1) : (larg < gr.width * 0.6 ? 1 : 2)
    if (celular()) novo = 1
    if (novo !== atual) el.setAttribute('data-w', String(novo))
    deslizar(cartoes(t.g).filter(function (c) { return c !== el }), antes)
    if (e.cancelable) e.preventDefault()
  }
  var LIM_H_MIN = 80, LIM_H_MAX = 3000
  function fimRedim() {
    var t = tam; tam = null
    t.g.classList.remove('cm-ocupado'); t.el.classList.remove('cm-redim')
    salvar(t.g)
    aviso('Cartão ' + rotulo(t.el) + ' com ' + (t.el.getAttribute('data-w') === '2' ? '2 colunas' : '1 coluna') + ' de largura')
  }

  /* ---- minimizar e voltar ao padrão ---- */
  doc.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.cm-min')
    if (b) {
      var cm = b.closest('.cm'), g = cm.parentNode, antes = fotos(cartoes(g).filter(function (c) { return c !== cm }))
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

  /* ---- teclado ---- */
  function mover(s, tecla) {
    var g = s.g, el = s.el, l = cartoes(g), i = l.indexOf(el), f, alvo = null, antesDe = null, j, r, me = el.getBoundingClientRect(), melhor = 1e12
    if (tecla === 'ArrowLeft' || tecla === 'ArrowRight') {
      j = i + (tecla === 'ArrowRight' ? 1 : -1)
      if (j < 0 || j >= l.length) return
      antesDe = tecla === 'ArrowRight' ? l[j].nextSibling : l[j]
    } else {
      for (j = 0; j < l.length; j++) {
        if (l[j] === el) continue
        r = l[j].getBoundingClientRect()
        var sobrepoe = r.left < me.right - 1 && r.right > me.left + 1
        if (!sobrepoe) continue
        if (tecla === 'ArrowUp' && r.bottom <= me.top + 1 && me.top - r.bottom < melhor) { melhor = me.top - r.bottom; alvo = l[j] }
        if (tecla === 'ArrowDown' && r.top >= me.bottom - 1 && r.top - me.bottom < melhor) { melhor = r.top - me.bottom; alvo = l[j] }
      }
      if (!alvo) {
        j = i + (tecla === 'ArrowDown' ? 1 : -1)
        if (j < 0 || j >= l.length) return
        alvo = l[j]
      }
      antesDe = tecla === 'ArrowDown' ? alvo.nextSibling : alvo
    }
    var outros = l.filter(function (c) { return c !== el })
    f = fotos(outros)
    g.insertBefore(el, antesDe)
    deslizar(outros, f)
    var b = el.querySelector('.cm-pega'); if (b) b.focus({ preventScroll: false })
    aviso('Cartão ' + rotulo(el) + ' movido para a ' + posicaoTxt(el, g))
  }
  function soltarTeclado(cancelar) {
    var s = sessao; if (!s || !s.teclado) return
    sessao = null
    var b = s.el.querySelector('.cm-pega')
    s.g.classList.remove('cm-ocupado'); s.el.classList.remove('cm-pega-ativo')
    if (b) { b.setAttribute('aria-pressed', 'false'); b.focus() }
    if (cancelar) { restaurarOrdem(s.g, s.ordem); aviso('Movimento cancelado') }
    else if (ordemAtual(s.g).join() !== s.ordem.join()) { salvar(s.g); aviso('Cartão ' + rotulo(s.el) + ' solto na ' + posicaoTxt(s.el, s.g)) }
    else aviso('Cartão ' + rotulo(s.el) + ' solto no mesmo lugar')
  }
  doc.addEventListener('keydown', function (e) {
    var b = e.target.closest && e.target.closest('.cm-pega')
    if (!b) return
    var cm = b.closest('.cm'), g = cm.parentNode
    if (!sessao) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        sessao = { el: cm, g: g, teclado: true, ordem: ordemAtual(g) }
        g.classList.add('cm-ocupado'); cm.classList.add('cm-pega-ativo'); b.setAttribute('aria-pressed', 'true')
        aviso('Cartão ' + rotulo(cm) + ' pego, na ' + posicaoTxt(cm, g) + '. Use as setas; Enter solta; Esc cancela.')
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
