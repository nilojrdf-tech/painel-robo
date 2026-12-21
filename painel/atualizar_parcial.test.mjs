import { test } from 'node:test'
import assert from 'node:assert/strict'
import { atualizadorParcial, scriptParcial } from './atualizar_parcial.mjs'
import { readFileSync } from 'node:fs'

let aoMover = null
const contagem = { moves: 0, inserts: 0, removes: 0 }
/* DOM de mentira, só o que o mesclador usa. h('div', {id}, filhos...) ; texto = string. */
function no(nodeName, attrs = {}, filhos = []) {
  const n = { nodeType: 1, nodeName: nodeName.toUpperCase(), parentNode: null, childNodes: [], attributes: [] }
  for (const [k, v] of Object.entries(attrs)) n.attributes.push({ name: k, value: String(v) })
  n.getAttribute = (k) => (n.attributes.find((a) => a.name === k) || {}).value ?? null
  n.hasAttribute = (k) => n.attributes.some((a) => a.name === k)
  n.setAttribute = (k, v) => { const a = n.attributes.find((x) => x.name === k); if (a) a.value = String(v); else n.attributes.push({ name: k, value: String(v) }) }
  n.removeAttribute = (k) => { n.attributes = n.attributes.filter((a) => a.name !== k) }
  n.insertBefore = (c, ref) => {
    // como o navegador: inserir um nó que já está na árvore é MOVER (sai do lugar antigo), e mover o nó que tem o foco tira o foco dele
    if (c.parentNode) { c.parentNode.childNodes.splice(c.parentNode.childNodes.indexOf(c), 1); contagem.moves++; aoMover?.(c) }
    c.parentNode = n; const i = ref ? n.childNodes.indexOf(ref) : n.childNodes.length; n.childNodes.splice(i, 0, c); contagem.inserts++; return c }
  n.removeChild = (c) => { n.childNodes.splice(n.childNodes.indexOf(c), 1); c.parentNode = null; contagem.removes++; return c }
  for (const f of filhos) n.insertBefore(typeof f === 'string' ? { nodeType: 3, nodeName: '#text', nodeValue: f, parentNode: null } : f, null)
  return n
}
const h = no
const clona = (n) => n.nodeType === 3 ? { ...n, parentNode: null } : no(n.nodeName, Object.fromEntries(n.attributes.map((a) => [a.name, a.value])), n.childNodes.map(clona))
const texto = (n) => n.nodeType === 3 ? n.nodeValue : n.childNodes.map(texto).join('')
function montar() {
  const doc = { importNode: (n) => clona(n), body: null, activeElement: null, hidden: false }
  const win = { document: doc, location: { pathname: '/x', search: '', hash: '' }, setInterval() {}, addEventListener() {}, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } }
  doc.addEventListener = () => {}; doc.getElementById = () => null
  doc.getElementsByTagName = () => []; doc.querySelector = () => null
  win.painelParcial = null
  return { doc, win, a: atualizadorParcial(win, { periodo: 30 }) }
}

test('mesclar: troca só o texto que mudou e mantém <details> aberto', () => {
  const { a } = montar()
  const det = h('details', { open: '' }, [h('summary', {}, ['Ver as 3 fases']), h('ul', {}, [h('li', {}, ['a'])])])
  const velho = h('body', {}, [h('section', { id: 's1' }, [h('h2', {}, ['Um']), det]), h('p', {}, ['antes'])])
  const novo = h('body', {}, [h('section', { id: 's1' }, [h('h2', {}, ['Um']), h('details', {}, [h('summary', {}, ['Ver as 4 fases']), h('ul', {}, [h('li', {}, ['a']), h('li', {}, ['b'])])])]), h('p', {}, ['depois'])])
  a.mesclar(velho, novo)
  assert.equal(velho.childNodes[0].childNodes[1], det, 'o mesmo elemento <details> continua')
  assert.ok(det.hasAttribute('open'), 'continua aberto')
  assert.equal(texto(det), 'Ver as 4 fasesab')
  assert.equal(texto(velho.childNodes[1]), 'depois')
})

test('mesclar: nunca troca o chat, iframe nem script; e acrescenta/remove seções', () => {
  const { a } = montar()
  const chat = h('aside', { id: 'chat', class: 'chatlat' }, [h('textarea', {}, ['rascunho'])])
  const velho = h('body', {}, [h('div', {}, [chat]), h('section', { id: 'velha' }, ['x']), h('script', {}, ['1'])])
  const novo = h('body', {}, [h('div', {}, [h('aside', { id: 'chat', class: 'chatlat' }, [h('textarea', {}, ['outro'])])]), h('section', { id: 'nova' }, ['y']), h('script', {}, ['2'])])
  a.mesclar(velho, novo)
  assert.equal(velho.childNodes[0].childNodes[0], chat)
  assert.equal(texto(chat), 'rascunho')
  assert.deepEqual(velho.childNodes.map((n) => n.getAttribute('id')), [null, 'nova', null])
  assert.equal(texto(velho.childNodes[2]), '1', 'script antigo intacto')
})

test('mesclar: não tira o estilo posto pela tela e não mexe em open/checked', () => {
  const { a } = montar()
  const v = h('div', { style: 'display:none', class: 'a' }, [h('input', { type: 'checkbox', checked: '' })])
  const n = h('div', { class: 'b' }, [h('input', { type: 'checkbox' })])
  a.mesclar(h('body', {}, [v]), h('body', {}, [n]))
  assert.equal(v.getAttribute('style'), 'display:none')
  assert.equal(v.getAttribute('class'), 'b')
  assert.ok(v.childNodes[0].hasAttribute('checked'))
})

test('usando: textarea com foco ou com texto pausam; chat aberto (#chat) sozinho não pausa', () => {
  const { a, win, doc } = montar()
  assert.equal(a.usando(), false)
  win.location.hash = '#chat'; assert.equal(a.usando(), false, 'chat aberto não congela a tela'); win.location.hash = ''
  doc.activeElement = { nodeName: 'TEXTAREA' }; assert.equal(a.usando(), true); doc.activeElement = null
  doc.getElementsByTagName = (t) => (t === 'textarea' ? [{ value: 'escrevendo' }] : [])
  assert.equal(a.usando(), true)
})

test('o script não tem location.reload incondicional e traz as guardas', () => {
  const s = scriptParcial(30)
  const rec = [...s.matchAll(/location\.reload\(\)/g)].length
  assert.equal(rec, 1, 'um só reload (o de segurança)')
  assert.match(s, /function recarregarComSeguranca\(\)\s*\{\s*if \(usando\(\)\) return\s*guardarEstado\(\)\s*win\.location\.reload\(\)/)
  for (const g of ["#chat", 'TEXTAREA', 'dialog[open]', '.nv-sel[open]', '#nv-mt:checked', 'sessionStorage']) assert.ok(s.includes(g), g)
  assert.match(s, /mesma origem|same-origin/)
})

test('as telas não recarregam sozinhas (só o script de segurança)', () => {
  for (const f of ['gerar_painel.mjs', 'novo.mjs', '../robo/robo_app.mjs']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8')
    assert.ok(src.includes('scriptParcial('), f)
    assert.doesNotMatch(src, /setTimeout\(function\(\)\{[^}]*location\.reload\(\)\},60000\)/, f)
    assert.doesNotMatch(src, /if\(r===0&&!(foi|aberto)\)/, f)
  }
})

/* ---- Andamento: cada tarefa tem uma chave (data-k) e o estado dela acompanha a chave, não a posição ---- */
const tarefa = (k, texto = k, aberto = false) => h('li', { class: 'anx', 'data-k': k }, [h('details', aberto ? { open: '' } : {}, [h('summary', {}, [texto]), h('div', {}, ['mais ' + k])])])
const secao = (...lis) => h('section', { id: 'andamento' }, [h('ul', { class: 'anx-lista' }, lis)])
const ordem = (sec) => sec.childNodes[0].childNodes.map((li) => li.getAttribute('data-k'))
function focavel(doc, el) { el.focus = () => { doc.activeElement = el }; return el }

test('andamento: reordenar as tarefas leva o "aberto" junto com a tarefa certa', () => {
  const { a } = montar()
  const A = tarefa('a', 'A', true), B = tarefa('b'), C = tarefa('c', 'C', true)
  const velho = secao(A, B, C)
  a.mesclar(velho, secao(tarefa('c', 'C'), tarefa('a', 'A'), tarefa('b', 'B')))
  assert.deepEqual(ordem(velho), ['c', 'a', 'b'])
  assert.equal(velho.childNodes[0].childNodes[0], C, 'o mesmo elemento da tarefa c, agora primeiro')
  assert.equal(velho.childNodes[0].childNodes[1], A); assert.equal(velho.childNodes[0].childNodes[2], B)
  const aberto = (li) => li.childNodes[0].hasAttribute('open')
  assert.equal(aberto(C), true); assert.equal(aberto(A), true); assert.equal(aberto(B), false, 'a posição não herda o estado')
})

test('andamento: tarefa nova entra fechada, tarefa que saiu some e as outras mantêm o estado', () => {
  const { a } = montar()
  const A = tarefa('a', 'A', true), B = tarefa('b', 'B', true)
  const velho = secao(A, B)
  a.mesclar(velho, secao(tarefa('nova'), tarefa('b', 'B')))
  assert.deepEqual(ordem(velho), ['nova', 'b'])
  assert.equal(velho.childNodes[0].childNodes[1], B); assert.equal(B.childNodes[0].hasAttribute('open'), true)
  assert.equal(velho.childNodes[0].childNodes[0].childNodes[0].hasAttribute('open'), false)
})

test('andamento: com a ordem igual nada é trocado nem movido; o foco fica no mesmo botão', () => {
  const { a, doc } = montar()
  const botao = focavel(doc, h('button', {}, ['detalhes']))
  const B = h('li', { class: 'anx', 'data-k': 'b' }, [h('details', {}, [h('summary', {}, [botao]), h('div', {}, ['antes'])])])
  const velho = secao(tarefa('a'), B); doc.activeElement = botao
  const novoB = h('li', { class: 'anx', 'data-k': 'b' }, [h('details', {}, [h('summary', {}, [h('button', {}, ['detalhes'])]), h('div', {}, ['depois'])])])
  const novo = secao(tarefa('a'), novoB)
  Object.assign(contagem, { moves: 0, inserts: 0, removes: 0 })   // conta só o que a atualização faz na tela
  a.mesclar(velho, novo)
  assert.deepEqual(contagem, { moves: 0, inserts: 0, removes: 0 })
  assert.equal(doc.activeElement, botao); assert.equal(B.childNodes[0].childNodes[0].childNodes[0], botao, 'o mesmo botão')
  assert.equal(texto(B), 'detalhesdepois')
})

test('andamento: se a tarefa com o foco muda de lugar, o foco volta ao mesmo botão (e o teclado segue de onde estava)', () => {
  const { a, doc } = montar()
  const botao = focavel(doc, h('button', {}, ['x']))
  aoMover = (c) => { if (c.childNodes.some((f) => (function achar(n) { return n === doc.activeElement || n.childNodes?.some(achar) })(f))) doc.activeElement = null }
  try {
    const B = h('li', { class: 'anx', 'data-k': 'b' }, [h('details', {}, [h('summary', {}, [botao])])])
    const velho = secao(tarefa('a'), B, tarefa('c')); doc.activeElement = botao
    a.mesclar(velho, secao(h('li', { class: 'anx', 'data-k': 'b' }, [h('details', {}, [h('summary', {}, [h('button', {}, ['x'])])])]), tarefa('a'), tarefa('c')))
    assert.deepEqual(ordem(velho), ['b', 'a', 'c'])
    assert.equal(doc.activeElement, botao, 'o foco voltou ao botão da tarefa b, que foi movida')
  } finally { aoMover = null }
})

test('andamento: o bloco do chat e itens protegidos dentro de uma lista com chaves não são trocados', () => {
  const { a } = montar()
  const chat = h('aside', { id: 'chat', class: 'chatlat' }, [h('textarea', {}, ['rascunho'])])
  const velho = h('div', {}, [tarefa('a'), chat, tarefa('b')])
  a.mesclar(velho, h('div', {}, [tarefa('b'), tarefa('a'), h('aside', { id: 'chat', class: 'chatlat' }, [h('textarea', {}, ['outro'])])]))
  assert.ok(velho.childNodes.includes(chat)); assert.equal(texto(chat), 'rascunho')
  assert.deepEqual(velho.childNodes.filter((n) => n.getAttribute('data-k')).map((n) => n.getAttribute('data-k')), ['b', 'a'])
})
