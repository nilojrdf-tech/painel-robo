// Identidade visual: arquivos da marca servidos com segurança, marca animada só com o robô trabalhando,
// "reduzir movimento" sempre com a marca parada, e o kit usando a marca sozinha no seletor.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { arquivoMarca, marcaTopo, marcaSozinha, ehOKit, RAIZ_KIT, PASTA_MARCA, CSS_TEMA } from './marca/tema.mjs'

test('arquivoMarca: só .svg da pasta da marca e .woff2 de fontes/', () => {
  assert.ok(arquivoMarca('painelrobo-marca.svg'))
  assert.equal(arquivoMarca('painelrobo-marca.svg').tipo, 'image/svg+xml')
  assert.equal(arquivoMarca('fontes/inter.woff2').tipo, 'font/woff2')
  for (const ruim of ['../projetos.mjs', '..\\x.svg', 'fontes/../tema.mjs', 'tema.mjs', 'IDENTIDADE.md', 'inter.woff2', 'fontes/painelrobo-marca.svg', '/etc/x.svg', 'nao-existe.svg', ''])
    assert.equal(arquivoMarca(ruim), null, ruim)
})

test('marca do topo: animada só com o robô trabalhando; "reduzir movimento" vê a parada', () => {
  const parada = marcaTopo({ trabalhando: false })
  assert.doesNotMatch(parada, /animada/)
  const anim = marcaTopo({ trabalhando: true })
  assert.match(anim, /painelrobo-horizontal-animada\.svg/)
  assert.match(anim, /painelrobo-horizontal-escuro-animada\.svg" media="\(prefers-color-scheme: dark\)"/)
  // As fontes com "reduce" vêm antes (o navegador usa a primeira que combina) e são as estáticas.
  const fontes = [...anim.matchAll(/<source srcset="([^"]+)" media="([^"]+)"/g)].map((m) => [m[1], m[2]])
  assert.deepEqual(fontes.slice(0, 2), [
    ['/marca/painelrobo-horizontal-escuro.svg', '(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)'],
    ['/marca/painelrobo-horizontal.svg', '(prefers-reduced-motion: reduce)'],
  ])
  assert.match(anim, /alt="PainelRobô"/)
})

test('os SVGs animados param sozinhos com "reduzir movimento" e não têm metadados nem links', () => {
  for (const f of ['painelrobo-horizontal-animada.svg', 'painelrobo-horizontal-escuro-animada.svg', 'painelrobo-marca-animada.svg', 'painelrobo-marca-escuro-animada.svg']) {
    const t = readFileSync(join(PASTA_MARCA, f), 'utf8')
    assert.match(t, /@media \(prefers-reduced-motion: reduce\)\{[^}]*animation:none/, f)
  }
  for (const f of ['painelrobo-marca.svg', 'painelrobo-marca-escuro.svg', 'painelrobo-horizontal.svg', 'painelrobo-horizontal-escuro.svg', 'painelrobo-marca-animada.svg', 'painelrobo-horizontal-animada.svg']) {
    const t = readFileSync(join(PASTA_MARCA, f), 'utf8')
    assert.doesNotMatch(t, /<metadata|href=|url\(|<script/i, f)
  }
})

test('o kit usa a marca sozinha no seletor; outros projetos, não', () => {
  assert.equal(ehOKit({ pasta: RAIZ_KIT }), true)
  assert.equal(ehOKit({ pasta: join(RAIZ_KIT, '..', 'outro') }), false)
  assert.equal(ehOKit({}), false)
  assert.match(marcaSozinha(), /painelrobo-marca\.svg/)
  assert.match(marcaSozinha(), /painelrobo-marca-escuro\.svg" media="\(prefers-color-scheme: dark\)"/)
})

test('tema: cores da identidade nos dois temas, fontes do próprio painel e sem sombras', () => {
  assert.match(CSS_TEMA, /--bg:#F7F6F2/)
  assert.match(CSS_TEMA, /prefers-color-scheme:dark\)\{:root\{--bg:#11171D/)
  assert.match(CSS_TEMA, /url\(\/marca\/fontes\/inter\.woff2\)/)
  assert.match(CSS_TEMA, /"Space Grotesk"/)
  assert.match(CSS_TEMA, /"JetBrains Mono"/)
  assert.doesNotMatch(CSS_TEMA, /box-shadow/)
})

test('logo animado: os dois olhos alternam (verde e âmbar), suave, entre 0.35 e 1; os parados não animam', () => {
  const animados = ['painelrobo-horizontal-animada.svg', 'painelrobo-horizontal-escuro-animada.svg', 'painelrobo-marca-animada.svg', 'painelrobo-marca-escuro-animada.svg']
  for (const f of animados) {
    const t = readFileSync(join(PASTA_MARCA, f), 'utf8')
    assert.match(t, /\.olho-a\{animation:pisca 2\.4s ease-in-out infinite;\}/, f)
    assert.match(t, /\.olho-b\{animation:pisca 2\.4s ease-in-out infinite;animation-delay:-1\.2s;\}/, f)
    assert.match(t, /@keyframes pisca\{0%,100%\{opacity:1\}50%\{opacity:\.35\}\}/, f)
    assert.match(t, /<rect class="olho-a"[^>]*fill="#(34C38F|0F7A5C)"/, f)
    assert.match(t, /<rect class="olho-b"[^>]*fill="#F0A202"/, f)
  }
  for (const f of ['painelrobo-marca.svg', 'painelrobo-marca-escuro.svg', 'painelrobo-horizontal.svg', 'painelrobo-horizontal-escuro.svg']) {
    const t = readFileSync(join(PASTA_MARCA, f), 'utf8')
    assert.doesNotMatch(t, /animation|@keyframes|<animate/i, f)
  }
})
