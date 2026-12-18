import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const pasta = mkdtempSync(join(tmpdir(), 'empurroes-'))
process.env.EMPURRADOR_DADOS = pasta
const { lerEmpurroes, htmlEmpurroes } = await import('./empurroes.mjs')

const agora = new Date()
const ontem = new Date(agora.getTime() - 36 * 3600e3)
const L = (o) => JSON.stringify({ sessao: 'abcd1234', ...o })
writeFileSync(join(pasta, 'empurroes.jsonl'), [
  L({ quando: ontem.toISOString(), projeto: 'a', decisao: 'empurrou', motivo: 'm', item: 'velho' }),
  L({ quando: agora.toISOString(), projeto: 'a', decisao: 'empurrou', motivo: 'm', item: 'Item <b>1</b>' }),
  L({ quando: agora.toISOString(), projeto: 'b', decisao: 'deixou', motivo: 'a fila acabou', item: '' }),
  'lixo',
].join('\n') + '\n')

test('lê só hoje e filtra por projeto', () => {
  assert.equal(lerEmpurroes().length, 2)
  assert.equal(lerEmpurroes({ dias: 3 }).length, 3)
  assert.equal(lerEmpurroes({ projeto: 'b' }).length, 1)
})

test('html: contagem, últimas linhas e escape', () => {
  const h = htmlEmpurroes()
  assert.match(h, /1 empurrão, 1 parada permitida/)
  assert.match(h, /Item &lt;b&gt;1&lt;\/b&gt;/)
  assert.ok(!h.includes('<b>1</b>'))
  assert.match(htmlEmpurroes('zzz'), /Nada registrado hoje/)
})
