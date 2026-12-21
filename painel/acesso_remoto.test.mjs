import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ehRemoto, carregarSenha, criarAcesso, voltaSegura, paginaEntrar, caminhoLivre, NOME_COOKIE, SESSAO_MS, MIN_SENHA } from './acesso_remoto.mjs'

const SENHA = 'uma-senha-bem-grande-123'
const req = (local, remoto, headers = {}) => ({ socket: { localAddress: local, remoteAddress: remoto }, headers })

test('ehRemoto: só o 127.0.0.1 puro é local; rede privada e cabeçalho de intermediário são remotos', () => {
  assert.equal(ehRemoto(req('127.0.0.1', '127.0.0.1')), false)
  assert.equal(ehRemoto(req('::1', '::1')), false)
  assert.equal(ehRemoto(req('::ffff:127.0.0.1', '::ffff:127.0.0.1')), false)
  assert.equal(ehRemoto(req('100.64.0.5', '100.64.0.9')), true, 'entrou pelo endereço da rede privada')
  assert.equal(ehRemoto(req('100.64.0.5', '127.0.0.1')), true, 'mesmo vindo do próprio computador, pelo endereço da rede privada')
  for (const h of ['x-forwarded-for', 'forwarded', 'x-real-ip', 'tailscale-user-login', 'via']) assert.equal(ehRemoto(req('127.0.0.1', '127.0.0.1', { [h]: 'x' })), true, h)
})

test('carregarSenha: ambiente, arquivo existente, arquivo novo (aleatório, 0600) e senha curta (falha fechada)', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'senha-')), arquivo = join(pasta, 'sub', 'senha-rede.txt')
  assert.equal(carregarSenha({ env: { PAINEL_SENHA_REDE: SENHA }, arquivo }).senha, SENHA)
  assert.match(carregarSenha({ env: { PAINEL_SENHA_REDE: 'curta' }, arquivo }).erro, /menos de 12/)
  const nova = carregarSenha({ env: {}, arquivo })
  assert.equal(nova.criada, true); assert.ok(nova.senha.length >= MIN_SENHA)
  assert.equal(readFileSync(arquivo, 'utf8').trim(), nova.senha)
  assert.equal(carregarSenha({ env: {}, arquivo }).senha, nova.senha, 'a segunda vez lê a mesma')
  assert.notEqual(carregarSenha({ env: {}, arquivo: join(pasta, 'outra.txt') }).senha, nova.senha, 'cada instalação tem a sua')
  writeFileSync(arquivo, 'fraca\n')
  assert.match(carregarSenha({ env: {}, arquivo }).erro, /menos de 12/)
})

test('sessão: vale 12 h, não vale adulterada, vencida ou de outra senha', () => {
  let agora = 1_800_000_000_000
  const a = criarAcesso(SENHA, { agora: () => agora })
  const s = a.novaSessao()
  const h = (valor) => ({ cookie: `outro=1; ${NOME_COOKIE}=${valor}; x=2` })
  assert.equal(a.autorizado(h(s.valor)), true)
  assert.equal(a.autorizado(h(s.valor.slice(0, -2) + 'AA')), false, 'assinatura trocada')
  const [exp, sig] = s.valor.split('.')
  assert.equal(a.autorizado(h(`${Number(exp) + 999999}.${sig}`)), false, 'prazo esticado')
  assert.equal(a.autorizado({}), false)
  assert.equal(criarAcesso('outra-senha-bem-grande', { agora: () => agora }).autorizado(h(s.valor)), false, 'senha trocada encerra as sessões')
  agora += SESSAO_MS + 1
  assert.equal(a.autorizado(h(s.valor)), false, 'vencida')
})

test('Bearer vale como senha; erros contam e bloqueiam (5 erros = 15 min), inclusive para o login', () => {
  let agora = 1_800_000_000_000
  const a = criarAcesso(SENHA, { agora: () => agora })
  assert.equal(a.autorizado({ authorization: `Bearer ${SENHA}` }, 'o1'), true)
  assert.equal(a.autorizado({ authorization: 'Bearer errada' }, 'o1'), false)
  for (let i = 0; i < 4; i++) assert.equal(a.entrar('o2', 'errada' + i), false)
  assert.equal(a.bloqueadoPor('o2'), 0, 'ainda não bloqueou com 4 erros')
  assert.equal(a.entrar('o2', 'errada5'), false)
  assert.ok(a.bloqueadoPor('o2') > 800)
  assert.equal(a.entrar('o2', SENHA), false, 'bloqueada: nem a senha certa entra')
  assert.equal(a.autorizado({ authorization: `Bearer ${SENHA}` }, 'o2'), false, 'nem por Bearer')
  assert.equal(a.entrar('o3', SENHA), true, 'outra origem não é afetada')
  agora += 16 * 60_000
  assert.equal(a.bloqueadoPor('o2'), 0)
  assert.equal(a.entrar('o2', SENHA), true, 'passado o prazo, volta')
  // tentativas por Bearer também enchem o contador
  for (let i = 0; i < 5; i++) a.autorizado({ authorization: 'Bearer x' + i }, 'o4')
  assert.ok(a.bloqueadoPor('o4') > 0)
})

test('voltaSegura, caminhoLivre e página de entrada (sem script, com escape)', () => {
  assert.equal(voltaSegura('/novo/p/proj-teste'), '/novo/p/proj-teste')
  for (const ruim of ['//evil.example', 'http://evil.example', '/\\evil', '/a?b=c', 'javascript:1', '', null]) assert.equal(voltaSegura(ruim), '/novo', String(ruim))
  assert.equal(caminhoLivre('/app.webmanifest'), true); assert.equal(caminhoLivre('/app/icones/x.png'), true)
  assert.equal(caminhoLivre('/novo'), false); assert.equal(caminhoLivre('/acao/fila'), false); assert.equal(caminhoLivre('/versao.json'), false)
  const html = paginaEntrar({ erro: '<img src=x onerror=1>', volta: '/novo"><script>' })
  assert.doesNotMatch(html, /<script|<img/); assert.match(html, /type="password"/)
  assert.ok(!existsSync('/nada'))
})
