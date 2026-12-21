/*
 * Atualização da tela SEM recarregar a página (substitui o location.reload a cada 30/60 s).
 *
 * A cada período o navegador busca a mesma página (fetch, mesma origem, sem cache), lê o HTML novo e troca SÓ o que
 * mudou, no lugar: o que está aberto ou fechado (<details>), a rolagem, o foco, o texto que você digita e o painel do
 * Chat_IA ficam como estão. Scripts, iframes e o chat nunca são trocados.
 *
 * A função `atualizadorParcial` é código de navegador, mas sem nada de fora dela: o servidor a manda como texto dentro do
 * <script nonce> que já existe (ver `scriptParcial`), e o teste a roda aqui no Node com um DOM de mentira.
 */

/* eslint-disable */
export function atualizadorParcial(win, opc) {
  var doc = win.document
  var IDS = { chat: 1, recarga: 1, 'avisos-tela': 1, tema: 1, modo: 1, 'faixa-versao': 1, 'atualizar-versao': 1, 'versao-rodape': 1 }
  var TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, IFRAME: 1, DIALOG: 1 }
  var SEM_ATRIBUTO = { open: 1, checked: 1, selected: 1 }
  var periodo = opc.periodo || 30
  var chave = 'painel-parcial:' + win.location.pathname + win.location.search
  var t0 = Date.now()
  var buscando = false
  var estado = { atualizacoes: 0, pausas: 0, falhas: 0, ultimo: 0 }

  function attr(el, nome) { return el.getAttribute(nome) || '' }
  function protegido(el) {
    if (el.nodeType !== 1) return false
    if (TAGS[el.nodeName]) return true
    if (IDS[attr(el, 'id')]) return true
    if (el.hasAttribute('data-fixo')) return true
    return (' ' + attr(el, 'class') + ' ').indexOf(' chatlat ') >= 0
  }
  function temProtegido(el) {
    if (el.nodeType !== 1) return false
    if (protegido(el)) return true
    for (var i = 0; i < el.childNodes.length; i++) if (temProtegido(el.childNodes[i])) return true
    return false
  }
  function dentroDe(el, classe) {
    for (var p = el.parentNode; p && p.nodeType === 1; p = p.parentNode) if ((' ' + attr(p, 'class') + ' ').indexOf(' ' + classe + ' ') >= 0) return true
    return false
  }
  function sincronizarAtributos(o, n) {
    var i, a, campo = o.nodeName === 'INPUT' || o.nodeName === 'TEXTAREA'
    for (i = 0; i < n.attributes.length; i++) {
      a = n.attributes[i]
      if (SEM_ATRIBUTO[a.name] || (campo && a.name === 'value')) continue
      if (a.name === 'style' && dentroDe(o, 'nv-lista')) continue
      if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value)
    }
    for (i = o.attributes.length - 1; i >= 0; i--) {
      a = o.attributes[i]
      if (SEM_ATRIBUTO[a.name] || (campo && a.name === 'value')) continue
      if (a.name === 'style') continue // estilo posto pela própria tela (ex.: esconder o botão Voltar dentro da moldura) não se tira
      if (!n.hasAttribute(a.name)) o.removeAttribute(a.name)
    }
  }
  // Identidade de um nó: tag + id; com data-k (uma tarefa, por exemplo) vale a chave, e o nó segue a tarefa quando a ordem muda.
  function chaveDe(no) {
    if (no.nodeType !== 1) return '#' + no.nodeType
    var k = attr(no, 'data-k')
    return no.nodeName + '#' + (k ? 'k:' + k : attr(no, 'id'))
  }
  function temChaves(lista) {
    for (var i = 0; i < lista.length; i++) if (lista[i].nodeType === 1 && lista[i].hasAttribute('data-k')) return true
    return false
  }

  /* Filhos com data-k: cada filho novo reaproveita o filho velho de MESMA chave (com o foco, o <details> aberto e o texto que ele já
     tinha), mesmo que a ordem tenha mudado. Só se move o que está fora do lugar; se o elemento com o foco foi movido, o foco volta a ele. */
  function mesclarComChaves(o, oc, nc) {
    var porChave = {}, i, k, x, n
    for (i = 0; i < oc.length; i++) { x = oc[i]; if (x.nodeType === 1 && x.hasAttribute('data-k') && !porChave[chaveDe(x)]) porChave[chaveDe(x)] = x }
    var semChave = oc.filter(function (y) { return !(y.nodeType === 1 && y.hasAttribute('data-k')) }), j = 0
    var resultado = [], usados = []
    for (i = 0; i < nc.length; i++) {
      n = nc[i]; x = null
      if (n.nodeType === 1 && n.hasAttribute('data-k')) {
        x = porChave[chaveDe(n)]
        if (x && usados.indexOf(x) < 0) { mesclar(x, n) } else x = null
      } else {
        for (k = j; k < semChave.length; k++) if (chaveDe(semChave[k]) === chaveDe(n) && semChave[k].nodeType === n.nodeType) { x = semChave[k]; j = k + 1; break }
        if (x) mesclar(x, n)
      }
      if (!x && !temProtegido(n)) x = doc.importNode(n, true)
      if (x) { resultado.push(x); usados.push(x) }
    }
    var ficam = []
    for (i = 0; i < oc.length; i++) if (usados.indexOf(oc[i]) < 0) { if (temProtegido(oc[i])) ficam.push(oc[i]); else if (oc[i].parentNode === o) o.removeChild(oc[i]) }
    var ativo = doc.activeElement, moveu = false
    var pos = 0
    for (i = 0; i < resultado.length; i++) {
      while (o.childNodes[pos] && ficam.indexOf(o.childNodes[pos]) >= 0) pos++   // o que é protegido e ficou fica onde está
      if (o.childNodes[pos] === resultado[i]) { pos++; continue }
      o.insertBefore(resultado[i], o.childNodes[pos] || null); moveu = true; pos++
    }
    if (moveu && ativo && ativo !== doc.activeElement && ativo.parentNode && ativo.focus) { try { ativo.focus({ preventScroll: true }) } catch (e) { /* sem como devolver o foco */ } }
  }

  /* Faz o nó `o` (da tela) ficar igual ao `n` (da página nova), mexendo só no que é diferente. */
  function mesclar(o, n) {
    if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return }
    if (o.nodeType !== 1 || protegido(o) || protegido(n)) return
    sincronizarAtributos(o, n)
    if (o.hasAttribute('data-desde')) return // "há 3 min" é refeito a cada segundo pela própria tela
    var oc = Array.prototype.slice.call(o.childNodes), nc = Array.prototype.slice.call(n.childNodes), j = 0, i, k, achou
    if (temChaves(oc) || temChaves(nc)) return mesclarComChaves(o, oc, nc)
    for (i = 0; i < nc.length; i++) {
      achou = -1
      for (k = j; k < oc.length; k++) if (chaveDe(oc[k]) === chaveDe(nc[i]) && oc[k].nodeType === nc[i].nodeType) { achou = k; break }
      if (achou >= 0) {
        for (k = j; k < achou; k++) if (!temProtegido(oc[k]) && oc[k].parentNode === o) o.removeChild(oc[k])
        mesclar(oc[achou], nc[i])
        j = achou + 1
      } else if (!temProtegido(nc[i])) {
        o.insertBefore(doc.importNode(nc[i], true), j < oc.length ? oc[j] : null)
      }
    }
    for (k = j; k < oc.length; k++) if (!temProtegido(oc[k]) && oc[k].parentNode === o) o.removeChild(oc[k])
  }

  /* "Você está usando a tela?": digitando no Chat_IA (ou com texto num campo), chat aberto, caixa aberta, menu aberto. */
  function usando() {
    // O chat aberto e o rascunho dele NÃO pausam: o #chat é protegido na troca (mesclar não mexe nele), então a tela pode atualizar
    // ao redor. Só pausa quando o foco está num campo (digitando agora) ou há texto digitado em outro campo fora do chat.
    var dentroChat = function (el) { return !!(el && el.closest && el.closest('#chat')) }
    var a = doc.activeElement
    if (a && (a.nodeName === 'TEXTAREA' || a.nodeName === 'SELECT' || a.nodeName === 'INPUT' || a.isContentEditable)) {
      if (!(a.nodeName === 'INPUT' && /^(checkbox|radio|button|submit)$/.test(a.type || '')) && !(dentroChat(a) && !a.value)) return true
    }
    var tx = doc.getElementsByTagName('textarea'), i
    for (i = 0; i < tx.length; i++) if (tx[i].value && !dentroChat(tx[i])) return true
    var ins = doc.getElementsByTagName('input')
    for (i = 0; i < ins.length; i++) if (ins[i].value && !dentroChat(ins[i]) && /^(text|number|email|url|tel|password)$/.test(ins[i].type || 'text') && ins[i].name) return true
    if (doc.querySelector('.cm-ocupado, dialog[open], .nv-sel[open], #nv-mt:checked, #est-tg:checked, [aria-modal="true"]')) return true
    return false
  }

  function guardarEstado() {
    try {
      var ds = doc.getElementsByTagName('details'), abertos = []
      for (var i = 0; i < ds.length; i++) if (ds[i].open) abertos.push(i)
      win.sessionStorage.setItem(chave, JSON.stringify({ t: Date.now(), y: win.scrollY || 0, abertos: abertos, n: ds.length }))
    } catch (e) { /* sem como guardar */ }
  }
  function restaurarEstado() {
    try {
      var s = JSON.parse(win.sessionStorage.getItem(chave) || 'null')
      win.sessionStorage.removeItem(chave)
      if (!s || Date.now() - s.t > 30000) return
      var ds = doc.getElementsByTagName('details')
      if (ds.length === s.n) for (var i = 0; i < s.abertos.length; i++) ds[s.abertos[i]].open = true
      var volta = function () { win.scrollTo(0, s.y) }
      volta(); win.requestAnimationFrame(function () { volta(); win.setTimeout(volta, 300) })
    } catch (e) { /* nada a restaurar */ }
  }

  function recarregarComSeguranca() {
    if (usando()) return
    guardarEstado()
    win.location.reload()
  }

  function atualizar() {
    if (buscando) return
    buscando = true
    var url = win.location.pathname + win.location.search
    win.fetch(url, { cache: 'no-store', credentials: 'same-origin', headers: { 'x-painel-parcial': '1' } }).then(function (r) {
      var tipo = r.headers.get('content-type') || ''
      if (!r.ok || tipo.indexOf('text/html') < 0) throw new Error('resposta ' + r.status)
      return r.text()
    }).then(function (txt) {
      buscando = false
      if (usando()) { t0 = Date.now(); return } // começou a usar durante a busca: deixa para a próxima
      var novo = new win.DOMParser().parseFromString(txt, 'text/html')
      if (!novo.body || !novo.body.childNodes.length) throw new Error('página vazia')
      try {
        mesclar(doc.body, novo.body)
        if (novo.title && doc.title !== novo.title) doc.title = novo.title
      } catch (e) { estado.falhas++; recarregarComSeguranca(); return }
      estado.atualizacoes++; estado.ultimo = Date.now(); estado.falhas = 0
      t0 = Date.now()
      try { win.dispatchEvent(new win.Event('painel-atualizado')) } catch (e) { /* sem evento */ }
    }).catch(function () {
      buscando = false; estado.falhas++; t0 = Date.now() // servidor fora do ar: tenta de novo no próximo período, sem recarregar
    })
  }

  function texto(t) { var c = doc.getElementById('recarga'); if (c && c.textContent !== t) c.textContent = t }
  function tique() {
    var r = Math.max(0, periodo - Math.floor((Date.now() - t0) / 1000))
    if (usando()) { estado.pausas++; texto('atualização pausada (você está usando a tela)'); return }
    if (doc.hidden) { texto('atualiza quando você voltar a esta aba'); return }
    texto('atualiza em ' + r + ' s')
    if (r === 0) atualizar()
  }

  restaurarEstado()
  win.setInterval(tique, 1000)
  doc.addEventListener('visibilitychange', function () { if (!doc.hidden && Date.now() - t0 > periodo * 1000) tique() })
  win.painelParcial = { estado: estado, atualizar: atualizar, tique: tique, usando: usando, mesclar: mesclar }
  return { mesclar: mesclar, usando: usando, protegido: protegido }
}

/** O texto do script (para dentro de <script nonce>). `periodo` em segundos. */
export const scriptParcial = (periodo) => `(${atualizadorParcial.toString()})(window,{periodo:${Number(periodo) || 30}})`
