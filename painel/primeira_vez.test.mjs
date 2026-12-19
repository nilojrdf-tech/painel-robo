/* Clone novo, sem local/projetos.json: a mensagem diz o que fazer (node --test). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.PAINEL_PROJETOS = join(mkdtempSync(join(tmpdir(), 'primeira-')), 'nao-existe.json')
const { lerProjetos } = await import('./projetos.mjs')

test('sem projetos.json: orienta a rodar o preparar, sem mostrar caminho nem ENOENT', () => {
  const r = lerProjetos()
  assert.deepEqual(r.lista, [])
  assert.match(r.erro, /preparar\.mjs/)
  assert.match(r.erro, /COMECAR\.md/)
  assert.doesNotMatch(r.erro, /ENOENT/)
})
