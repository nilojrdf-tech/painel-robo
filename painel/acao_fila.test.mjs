import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import { definirPausaFila, barraEstadoHtml } from './estado_robo.mjs'
import { portaLivre } from './porta_livre.mjs'

test('definirPausaFila: cria e apaga só o PAUSAR', () => {
  const dados = mkdtempSync(join(tmpdir(), 'fila-'))
  definirPausaFila(true, { dados })
  assert.equal(existsSync(join(dados, 'PAUSAR')), true)
  definirPausaFila(false, { dados })
  assert.equal(existsSync(join(dados, 'PAUSAR')), false)
  assert.equal(definirPausaFila(false, { dados }).ok, true)
})

test('barra: mostra o botão certo da fila conforme o estado', () => {
  const est = (filaPausada) => ({ estado: 'ligado', filaPausada, filaRodando: false, projetos: [], decisoes: [], esperando: 0, total: 0, tarefasHoje: 0, agoraTexto: '', proximaRodadaTexto: '' })
  const f = (acao, rotulo) => `<form>${acao}|${rotulo}</form>`
  assert.match(barraEstadoHtml(est(false), { formFila: f }), /pausar\|Pausar a fila/)
  assert.match(barraEstadoHtml(est(true), { formFila: f }), /ligar\|Ligar a fila/)
})

function pedir(porta, { origem, corpo }) {
  return new Promise((ok, falha) => {
    const req = http.request({ host: '127.0.0.1', port: porta, path: '/acao/fila', method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origem ? { origin: origem } : {}) } },
      (res) => { res.resume(); res.on('end', () => ok(res.statusCode)) })
    req.on('error', falha); req.end(corpo)
  })
}

test('POST /acao/fila: recusa sem Origin, aceita com Origin e só cria/apaga o PAUSAR', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'fila-srv-'))
  const porta = await portaLivre()
  const srv = spawn(process.execPath, [fileURLToPath(new URL('./painel-servidor.mjs', import.meta.url))], {
    env: { ...process.env, PAINEL_AO_VIVO: '0', PAINEL_PORTA: String(porta), PAINEL_ROBO_DADOS: raiz, PAINEL_GERENTE_DADOS: join(raiz, 'g') }, stdio: 'ignore' })
  try {
    for (let i = 0; i < 50; i++) { try { await pedir(porta, { corpo: '' }); break } catch { await new Promise((r) => setTimeout(r, 100)) } }
    assert.equal(await pedir(porta, { corpo: 'acao=pausar' }), 403)
    assert.equal(await pedir(porta, { origem: 'http://evil.example', corpo: 'acao=pausar' }), 403)
    assert.equal(existsSync(join(raiz, 'PAUSAR')), false)
    const o = `http://127.0.0.1:${porta}`
    assert.equal(await pedir(porta, { origem: o, corpo: 'acao=apagar' }), 400)
    assert.equal(await pedir(porta, { origem: o, corpo: 'acao=pausar&volta=/robo' }), 303)
    assert.equal(existsSync(join(raiz, 'PAUSAR')), true)
    assert.equal(await pedir(porta, { origem: o, corpo: 'acao=ligar' }), 303)
    assert.equal(existsSync(join(raiz, 'PAUSAR')), false)
  } finally { srv.kill() }
})
