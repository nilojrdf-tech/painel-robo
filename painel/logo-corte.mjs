/*
 * Parte principal de um logo PNG: muitos logos têm um subtítulo pequeno embaixo ("gestão de ...") que fica
 * ilegível no seletor. Aqui o PNG é lido (só zlib do Node, sem dependência) e as linhas com desenho viram
 * faixas. Se a última faixa estiver separada das outras por uma linha vazia, começar na parte de baixo
 * (depois de 55% da altura) e for baixa (até 25% da altura), ela é o subtítulo: o corte fica no meio do
 * espaço vazio antes dela. Vãos de menos de 2% da altura (acentos) não contam como separação.
 *
 * Devolve a fração da altura que é a parte principal (0.5 a 1). 1 = sem corte (sem subtítulo, SVG,
 * formato que não sei ler ou erro). Guardado por arquivo e data de alteração.
 */
import { readFileSync, statSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

const guardado = new Map()

export function fracaoPrincipal(abs) {
  if (!abs || !/\.png$/i.test(abs)) return 1
  let chave
  try { chave = `${abs}|${statSync(abs).mtimeMs}` } catch { return 1 }
  if (guardado.has(chave)) return guardado.get(chave)
  let f = 1
  try { f = calcular(readFileSync(abs)) } catch { f = 1 }
  guardado.set(chave, f)
  return f
}

/* Linhas do PNG que têm desenho (pixel visível e não branco). Só PNG de 8 bits, sem paleta. */
export function linhasComDesenho(b) {
  if (b.toString('latin1', 1, 4) !== 'PNG') return null
  let p = 8, w = 0, h = 0, tipo = -1, bits = 0, entrelacado = 0
  const idat = []
  while (p + 8 <= b.length) {
    const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n)
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bits = d[8]; tipo = d[9]; entrelacado = d[12] }
    else if (t === 'IDAT') idat.push(d)
    else if (t === 'IEND') break
    p += 12 + n
  }
  const bpp = { 6: 4, 2: 3, 4: 2, 0: 1 }[tipo]
  if (bits !== 8 || !bpp || entrelacado || !w || !h || w * h > 40e6) return null
  const cru = inflateSync(Buffer.concat(idat)), passo = w * bpp
  if (cru.length < h * (passo + 1)) return null
  let ant = Buffer.alloc(passo)
  const temAlfa = tipo === 6 || tipo === 4, linhas = new Array(h)
  for (let y = 0; y < h; y++) {
    const filtro = cru[y * (passo + 1)], l = Buffer.from(cru.subarray(y * (passo + 1) + 1, (y + 1) * (passo + 1)))
    for (let i = 0; i < passo; i++) {
      const a = i >= bpp ? l[i - bpp] : 0, c = ant[i], ac = i >= bpp ? ant[i - bpp] : 0
      if (filtro === 1) l[i] = (l[i] + a) & 255
      else if (filtro === 2) l[i] = (l[i] + c) & 255
      else if (filtro === 3) l[i] = (l[i] + ((a + c) >> 1)) & 255
      else if (filtro === 4) {
        const pp = a + c - ac, pa = Math.abs(pp - a), pb = Math.abs(pp - c), pc = Math.abs(pp - ac)
        l[i] = (l[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? c : ac)) & 255
      }
    }
    let tem = false
    for (let x = 0; x < w && !tem; x++) {
      const o = x * bpp, alfa = temAlfa ? l[o + bpp - 1] : 255
      const claro = bpp >= 3 ? l[o] + l[o + 1] + l[o + 2] > 735 : l[o] > 245
      tem = alfa > 40 && !(claro && !temAlfa)
    }
    linhas[y] = tem
    ant = l
  }
  return linhas
}

/* Fração da altura da parte principal, a partir das linhas com desenho. */
export function fracaoDasLinhas(linhas) {
  if (!linhas?.length) return 1
  const h = linhas.length, faixas = []
  let ini = -1
  linhas.forEach((v, y) => { if (v && ini < 0) ini = y; if (!v && ini >= 0) { faixas.push([ini, y]); ini = -1 } })
  if (ini >= 0) faixas.push([ini, h])
  // Vãos muito finos (acentos, til) não separam faixas: junta as que ficam a menos de 2% da altura.
  for (let i = faixas.length - 1; i > 0; i--) if (faixas[i][0] - faixas[i - 1][1] < 0.02 * h) { faixas[i - 1][1] = faixas[i][1]; faixas.splice(i, 1) }
  if (faixas.length < 2) return 1
  const [ia, fa] = faixas.at(-1), fimAntes = faixas.at(-2)[1]
  if (ia < 0.55 * h || fa - ia > 0.25 * h) return 1
  return Math.max(0.5, Math.min(1, Math.round(((fimAntes + ia) / 2 / h) * 1000) / 1000))
}

function calcular(b) { return fracaoDasLinhas(linhasComDesenho(b)) }
