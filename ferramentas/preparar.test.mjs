// preparar.mjs roda numa CÓPIA do projeto em pasta temporária (ele cria local/ e liga o verificador no git da pasta
// onde está): assim o teste não mexe nesta pasta nem na configuração do git de ninguém.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function copiaDoProjeto() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'preparar-'))
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: raiz })
  for (const f of ['ferramentas/preparar.mjs', 'exemplos/projetos.exemplo.json', 'robo/config.exemplo.json', 'robo/robo_settings.exemplo.json', 'ganchos/config-usuario.exemplo.json']) {
    fs.mkdirSync(path.dirname(path.join(raiz, f)), { recursive: true })
    fs.copyFileSync(path.join(RAIZ, f), path.join(raiz, f))
  }
  return raiz
}
const preparar = (raiz) => spawnSync(process.execPath, [path.join(raiz, 'ferramentas', 'preparar.mjs')], { cwd: raiz, encoding: 'utf8' })

test('preparar: o arquivo dos ganchos sai com o caminho desta pasta em todos os comandos (registrar e empurrador)', () => {
  const raiz = copiaDoProjeto()
  const r = preparar(raiz)
  assert.equal(r.status, 0, r.stderr)
  const texto = fs.readFileSync(path.join(raiz, 'local', 'ganchos-settings.json'), 'utf8')
  assert.doesNotMatch(texto, /CAMINHO\/DO/)
  const comandos = Object.values(JSON.parse(texto).hooks).flat().flatMap((g) => g.hooks.map((h) => h.command))
  const pasta = path.join(raiz, 'ganchos').replace(/\\/g, '/')
  assert.ok(comandos.some((c) => c.includes(`${pasta}/registrar.mjs`)))
  assert.ok(comandos.some((c) => c.includes(`${pasta}/empurrador.mjs`)))
  for (const c of comandos) assert.ok(c.includes(pasta), c)
  fs.rmSync(raiz, { recursive: true, force: true })
})

test('preparar: rodar de novo não regrava o que já existe em local/', () => {
  const raiz = copiaDoProjeto()
  assert.equal(preparar(raiz).status, 0)
  const meus = { 'ganchos-settings.json': '{"hooks":{},"meu":"ajuste"}', 'projetos.json': '{"projetos":[]}', 'termos-proibidos.txt': 'meu-termo\n' }
  for (const [f, t] of Object.entries(meus)) fs.writeFileSync(path.join(raiz, 'local', f), t)
  const r = preparar(raiz)
  assert.equal(r.status, 0, r.stderr)
  for (const [f, t] of Object.entries(meus)) assert.equal(fs.readFileSync(path.join(raiz, 'local', f), 'utf8'), t, f)
  assert.doesNotMatch(r.stdout, /ganchos-settings\.json/)
  fs.rmSync(raiz, { recursive: true, force: true })
})
