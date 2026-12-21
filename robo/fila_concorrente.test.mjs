import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const ESC = pathToFileURL(join(aqui, 'escalonador.mjs')).href

// O robô, o painel e o chat criam e mudam tarefas ao mesmo tempo: nenhuma pode sumir e nenhum ID pode repetir.
const FILHO = `
import { adicionarTarefa, marcar, lerFila, FILA_PADRAO } from ${JSON.stringify(ESC)}
const [quem, n] = process.argv.slice(1)
for (let i = 0; i < Number(n); i++) {
  adicionarTarefa(FILA_PADRAO, { prioridade: 'MEDIA', area: 'teste', pasta: 'Proj', descricao: 'tarefa de ' + quem + ' numero ' + i })
  // e mexe no estado de uma tarefa já existente (como o robô faz)
  const t = lerFila(FILA_PADRAO).tarefas[0]; if (t) marcar(FILA_PADRAO, t, ' ', 'nota de ' + quem)
}`

test('quatro processos criando e marcando tarefas na mesma fila: nada se perde e nenhum ID repete', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'fila-conc-'))
  const dados = join(raiz, 'robo'); mkdirSync(dados)
  mkdirSync(join(raiz, 'Proj')); spawnSync('git', ['init', '-q'], { cwd: join(raiz, 'Proj') })
  writeFileSync(join(dados, 'config.json'), JSON.stringify({ pastaBase: '..' }))
  writeFileSync(join(dados, 'FILA_ATUAL.md'), '# fila\n\n')
  const env = { ...process.env, ROBO_DADOS: dados }
  const roda = (quem) => new Promise((ok, erro) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', FILHO, quem, '10'], { env, stdio: 'pipe' })
    let e = ''; p.stderr.on('data', (d) => (e += d)); p.on('close', (c) => (c === 0 ? ok() : erro(new Error(e))))
  })
  await Promise.all(['a', 'b', 'c', 'd'].map(roda))
  const linhas = readFileSync(join(dados, 'FILA_ATUAL.md'), 'utf8').split(/\r?\n/).filter((l) => /^- \[/.test(l))
  const ids = linhas.map((l) => /\] (T\d+) /.exec(l)?.[1])
  assert.equal(linhas.length, 40, 'as 40 tarefas estão na fila')
  assert.equal(new Set(ids).size, 40, 'nenhum ID repetido')
  for (const quem of ['a', 'b', 'c', 'd']) assert.equal(linhas.filter((l) => l.includes(`tarefa de ${quem} `)).length, 10)
})
