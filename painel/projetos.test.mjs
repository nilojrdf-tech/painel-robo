/* Testes do campo "buscarNovidades" do projetos.json (node --test). Dados inventados; nada da máquina. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// projetos.mjs lê o caminho do projetos.json ao ser carregado: a variável vem antes do import.
const raiz = mkdtempSync(join(tmpdir(), 'projetos-'))
mkdirSync(join(raiz, 'logos'))
writeFileSync(join(raiz, 'logos', 'largo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 80"></svg>')
writeFileSync(join(raiz, 'logos', 'quadrado.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"></svg>')
const pasta = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
writeFileSync(join(raiz, 'projetos.json'), JSON.stringify({ projetos: [
  { nome: 'Alfa', apelido: 'alfa', pasta: pasta('Alfa'), github: 'dono/alfa', logo: 'logos/largo.svg', logoEscuro: 'logos/quadrado.svg' },
  { nome: 'Particular', apelido: 'particular', pasta: pasta('Particular'), github: 'dono/publico', buscarNovidades: false },
  { nome: 'Beta', apelido: 'beta', pasta: pasta('Beta'), buscarNovidades: true, logo: 'logos/largo.svg', logoComNome: false },
  { nome: 'Errado', apelido: 'errado', pasta: pasta('Errado'), buscarNovidades: 'nao' },
] }))
process.env.PAINEL_PROJETOS = join(raiz, 'projetos.json')
const { lerProjetos, projetosParaBuscar } = await import('./projetos.mjs')
const { buscarOrigem, estadoFetch } = await import('./gerar_painel.mjs')

test('buscarNovidades: padrão true, false só quando escrito', () => {
  const { lista } = lerProjetos()
  const por = Object.fromEntries(lista.map((p) => [p.apelido, p.buscarNovidades]))
  assert.deepEqual(por, { alfa: true, particular: false, beta: true })
})

test('valor que não é true/false tira o projeto do seletor, com o motivo', () => {
  const { recusados } = lerProjetos()
  assert.equal(recusados.length, 1)
  assert.equal(recusados[0].nome, 'Errado')
  assert.match(recusados[0].motivo, /buscarNovidades/)
})

test('projeto com buscarNovidades:false não entra na rodada do git fetch', () => {
  const nomes = projetosParaBuscar(lerProjetos().lista).map((p) => p.apelido)
  assert.deepEqual(nomes, ['alfa', 'beta'])
  assert.ok(!nomes.includes('particular'))
})

test('buscarOrigem não roda git fetch em pasta particular, nem chamada direto', async () => {
  const p = lerProjetos().lista.find((x) => x.apelido === 'particular')
  const r = await buscarOrigem(p)
  assert.equal(r.pulado, true)
  assert.equal(estadoFetch.has(p.pasta), false)   // nem começou: nenhum estado de fetch registrado
})

test('nome no logo: logo largo já traz o nome (por tema); "logoComNome" manda mais que a conta', () => {
  const por = Object.fromEntries(lerProjetos().lista.map((p) => [p.apelido, p.nomeNoLogo]))
  assert.deepEqual(por.alfa, { claro: true, escuro: false })
  assert.deepEqual(por.beta, { claro: false, escuro: false })
  assert.deepEqual(por.particular, { claro: false, escuro: false })
})
