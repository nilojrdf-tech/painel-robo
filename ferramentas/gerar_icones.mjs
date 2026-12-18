/* Gera os ícones PNG do app (painel/app/icones/) a partir do logo do robô, com o Chrome/Edge sem janela.
   Uso: node ferramentas/gerar_icones.mjs   (roda uma vez; os PNG ficam versionados). */
import { readFileSync, mkdirSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const svg = readFileSync(join(raiz, 'painel', 'marca', 'painelrobo-marca.svg'), 'utf8').replace(/<svg[^>]*>/, '').replace('</svg>', '')
const saida = join(raiz, 'painel', 'app', 'icones')
const navegador = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((c) => c && existsSync(c))
if (!navegador) { console.error('Chrome ou Edge não encontrado (use CHROME=caminho).'); process.exit(1) }
mkdirSync(saida, { recursive: true })
const tmp = mkdtempSync(join(tmpdir(), 'icones-'))
// proporção do robô dentro do quadrado: "any" ocupa mais; "maskable" fica na zona segura (80% central)
const itens = [['icone-192', 192, 0.78], ['icone-512', 512, 0.78], ['maskable-192', 192, 0.56], ['maskable-512', 512, 0.56], ['apple-touch-icon', 180, 0.66]]
for (const [nome, t, f] of itens) {
  const lado = t * f, m = (t - lado) / 2
  const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#F7F6F2;width:${t}px;height:${t}px;overflow:hidden}</style><svg xmlns="http://www.w3.org/2000/svg" width="${t}" height="${t}" viewBox="0 0 ${t} ${t}"><rect width="${t}" height="${t}" fill="#F7F6F2"/><svg x="${m}" y="${m}" width="${lado}" height="${lado}" viewBox="0 0 64 64">${svg}</svg></svg>`
  const arq = join(tmp, nome + '.html'); writeFileSync(arq, html)
  const r = spawnSync(navegador, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${t},${t}`, `--screenshot=${join(saida, nome + '.png')}`, 'file:///' + arq.replace(/\\/g, '/')], { stdio: 'ignore', timeout: 30000 })
  if (r.status !== 0) { console.error('falhou:', nome); process.exit(1) }
}
rmSync(tmp, { recursive: true, force: true })
console.log('ícones gerados em', saida)
