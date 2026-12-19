/* "Trabalhando agora" de verdade: pastas com commit/arquivo recente, sessões ativas, sem duplicar, e o logo. Nomes genéricos. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const raiz = mkdtempSync(join(tmpdir(), 'ao-vivo-'))
const ger = join(raiz, 'gerente'), dados = join(raiz, 'dados')
mkdirSync(join(dados, 'estado'), { recursive: true }); mkdirSync(ger, { recursive: true })
process.env.PAINEL_PROJETOS = join(raiz, 'projetos.json')
process.env.PAINEL_GERENTE_DADOS = ger
process.env.PAINEL_ROBO_DADOS = dados
const { linhasAoVivo, contarAoVivo } = await import('./ao_vivo.mjs')
const { estadoRobo, barraEstadoHtml } = await import('./estado_robo.mjs')

const AGORA = new Date(2026, 11, 17, 15, 0, 0).getTime()
const antes = (min) => AGORA - min * 60000
const pasta = (extra) => ({ nome: 'tarefa-a', caminho: 'C:/proj/.trabalho/tarefa-a', branch: 'tarefa-a', commitQuando: 0, commitAssunto: '', mudouQuando: 0, ...extra })
const L = (o) => linhasAoVivo({ agora: AGORA, ...o })

test('commit há 5 min: linha ativa com o título do commit; há 20 min: nenhuma', () => {
  const a = L({ pastas: [pasta({ commitQuando: antes(5), commitAssunto: 'Faz algo' })] })
  assert.equal(a.length, 1); assert.equal(a[0].pasta, 'tarefa-a'); assert.equal(a[0].texto, 'Faz algo'); assert.equal(a[0].desde, antes(5))
  assert.deepEqual(L({ pastas: [pasta({ commitQuando: antes(20), commitAssunto: 'Velho' })] }), [])
})

test('arquivo mudando há 3 min conta; commit na main não conta como trabalho', () => {
  assert.equal(L({ pastas: [pasta({ mudouQuando: antes(3) })] })[0].texto, 'arquivos mudando')
  assert.deepEqual(L({ pastas: [pasta({ branch: 'main', commitQuando: antes(2), commitAssunto: 'Junta' })] }), [])
})

test('sessão ativa pelos ganchos vira linha; sessão parada há 20 min não', () => {
  const s = (ultimo, p = 'C:/proj/.trabalho/outra') => ({ pasta: p, projeto: 'proj', inicio: antes(40), ultimo })
  const a = L({ sessoes: [s(antes(2))] })
  assert.equal(a.length, 1); assert.equal(a[0].pasta, 'outra'); assert.equal(a[0].texto, 'sessão ativa'); assert.equal(a[0].desde, antes(40))
  assert.deepEqual(L({ sessoes: [s(antes(20))] }), [])
})

test('mesma pasta no git e na sessão = uma linha só; a mais antiga dá o "desde"', () => {
  const a = L({ pastas: [pasta({ commitQuando: antes(5), commitAssunto: 'Faz algo' })], sessoes: [{ pasta: 'C:\\proj\\.trabalho\\tarefa-a', projeto: 'proj', inicio: antes(12), ultimo: antes(1) }] })
  assert.equal(a.length, 1); assert.equal(a[0].desde, antes(12)); assert.equal(a[0].texto, 'Faz algo')
})

test('nada ativo: nenhuma linha e logo parado; algo ativo em outro projeto: logo trabalhando', () => {
  const lista = [{ nome: 'Alfa', apelido: 'alfa', pasta: 'C:/proj/Alfa' }, { nome: 'Beta', apelido: 'beta', pasta: 'C:/proj/Beta' }]
  const pastasDe = (p) => p.apelido === 'beta' ? [pasta({ nome: 'beta-x', caminho: 'C:/proj/Beta/.trabalho/beta-x', mudouQuando: antes(1) })] : []
  assert.equal(contarAoVivo({ lista, atividade: null, agora: AGORA, pastasDe: () => [] }), 0)
  assert.equal(contarAoVivo({ lista, atividade: null, agora: AGORA, pastasDe }), 1)
  const parado = estadoRobo({ agora: new Date(AGORA), dados, pastaGerente: ger, lista: [], aoVivo: 0, atividade: null })
  assert.notEqual(parado.estado, 'trabalhando'); assert.doesNotMatch(barraEstadoHtml(parado), /est-trabalhando/)
  const vivo = estadoRobo({ agora: new Date(AGORA), dados, pastaGerente: ger, lista: [], aoVivo: 1, atividade: null })
  assert.equal(vivo.estado, 'trabalhando'); assert.match(barraEstadoHtml(vivo), /est-trabalhando/)
})

test('sessão ativa de um projeto da lista faz o logo trabalhar (visão geral)', () => {
  const lista = [{ nome: 'Alfa', apelido: 'alfa', pasta: join(raiz, 'Alfa') }]
  const atividade = { trabalhando: [{ pasta: join(raiz, 'Alfa'), projeto: 'Alfa', inicio: antes(30), ultimo: antes(1) }], esperando: [] }
  const e = estadoRobo({ agora: new Date(AGORA), dados, pastaGerente: ger, lista, atividade })
  assert.equal(e.estado, 'trabalhando'); assert.equal(e.aoVivo, 1)
})
