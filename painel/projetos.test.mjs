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

test('corte do logo: subtítulo pequeno embaixo sai; acento e logo sem subtítulo não', async () => {
  const { fracaoDasLinhas } = await import('./logo-corte.mjs')
  const linhas = (h, faixas) => Array.from({ length: h }, (_, y) => faixas.some(([a, b]) => y >= a && y < b))
  assert.equal(fracaoDasLinhas(linhas(100, [[5, 70], [80, 95]])), 0.75)       // subtítulo: corta no meio do vão
  assert.equal(fracaoDasLinhas(linhas(100, [[5, 95]])), 1)                    // uma faixa só
  assert.equal(fracaoDasLinhas(linhas(100, [[5, 30], [40, 95]])), 1)          // parte de baixo grande: não é subtítulo
  assert.equal(fracaoDasLinhas(linhas(100, [[5, 70], [71, 95]])), 1)          // vão de acento não separa
  assert.equal(fracaoDasLinhas(linhas(100, [[5, 30], [40, 50]])), 1)          // faixa de cima: não é subtítulo
})

// Auditoria do back end (18/12/2026): "registro" e "mensagens" são arquivos internos do chat (local/chat/<nome>.jsonl).
test('apelidos que o painel usa para si não entram no seletor', async () => {
  const { spawnSync } = await import('node:child_process')
  const outra = mkdtempSync(join(tmpdir(), 'projetos-reservados-'))
  const mk = (n) => { const p = join(outra, n); mkdirSync(p); return p }
  writeFileSync(join(outra, 'projetos.json'), JSON.stringify({ projetos: [
    { nome: 'Geral', apelido: 'geral', pasta: mk('a') }, { nome: 'Registro', apelido: 'registro', pasta: mk('b') },
    { nome: 'Mensagens', apelido: 'mensagens', pasta: mk('c') }, { nome: 'Bom', apelido: 'bom', pasta: mk('d') },
  ] }))
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const { lerProjetos } = await import(${JSON.stringify(new URL('./projetos.mjs', import.meta.url).href)}); const x = lerProjetos(); console.log(JSON.stringify({ ok: x.lista.map((p) => p.apelido), fora: x.recusados.length }))`], { env: { ...process.env, PAINEL_PROJETOS: join(outra, 'projetos.json') }, encoding: 'utf8' })
  assert.deepEqual(JSON.parse(r.stdout), { ok: ['bom'], fora: 3 })
})

test('o tamanho do logo é lido uma vez e de novo só quando o arquivo muda', async () => {
  const { logoTemNome } = await import('./projetos.mjs')
  assert.equal(logoTemNome('logos/largo.svg'), true)
  assert.equal(logoTemNome('logos/largo.svg'), true)
  writeFileSync(join(raiz, 'logos', 'largo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><!-- agora quadrado --></svg>')
  assert.equal(logoTemNome('logos/largo.svg'), false)
})
