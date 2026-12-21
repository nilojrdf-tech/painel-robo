/* "Pôr na fila" / "Agora não" pelo painel (POST /acao/proposta). Dados temporários e projeto inventado; nunca toca na fila real. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const raiz = mkdtempSync(join(tmpdir(), 'acao-proposta-'))
const sub = (n) => { const p = join(raiz, n); mkdirSync(p, { recursive: true }); return p }
const pastaProj = sub('proj')
mkdirSync(join(pastaProj, '.trabalho', 'gerente-1'), { recursive: true })
mkdirSync(join(pastaProj, 'src'), { recursive: true })
writeFileSync(join(pastaProj, 'src', 'rodape.js'), '// rodapé\n')
writeFileSync(join(pastaProj, 'PLANO.md'), '### Fase 1 — Telas: em andamento\n- [ ] tela de listagem\n')
writeFileSync(join(pastaProj, 'CONTROLE.md'), '## Esperando você\n- Nada\n## Já decidido\n- Nada.\n')
const projetos = join(raiz, 'projetos.json')
writeFileSync(projetos, JSON.stringify({ projetos: [{ nome: 'Teste', apelido: 'teste', pasta: pastaProj, plano: 'PLANO.md', controle: 'CONTROLE.md', gerente: true, buscarNovidades: false }] }))
process.env.PAINEL_PROJETOS = projetos
process.env.PAINEL_ROBO_DADOS = sub('robo-dados')
process.env.PAINEL_GERENTE_DADOS = sub('gerente-padrao')
process.env.CHAT_DADOS = sub('chat-padrao')
process.env.EMPURRADOR_DADOS = sub('emp-padrao')

const { agirNaProposta } = await import('./acao_proposta.mjs')
const { lerProjetos } = await import('./projetos.mjs')
const { lerTrabalhoDoDia } = await import('./gerente_rodada.mjs')
const lista = lerProjetos().lista

const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const prop = (titulo, extra = {}) => ({ titulo, item: 'tela de listagem', porque: 'item do plano', tipo: 'painel', mexeNoBanco: false, escopo: ['src/rodape.js'], maxArquivos: 2, prioridade: 'MEDIA', ...extra })
function ambiente(tarefas) {
  const pastaGerente = sub('ger-' + Math.random().toString(36).slice(2)), fila = []
  mkdirSync(join(pastaGerente, hoje()), { recursive: true })
  writeFileSync(join(pastaGerente, hoje(), 'teste.json'), JSON.stringify({ ok: true, quando: new Date().toISOString(), tarefas, perguntas: [] }))
  const f = { ativa: () => true, tarefas: () => fila, pastas: () => ['Teste/gerente-1'], caminhoDe: (p) => join(pastaProj, '.trabalho', p.split('/')[1]),
    adicionar: (d) => { const id = `T${fila.length + 1}`; fila.push({ id, status: ' ', projeto: 'Teste', pasta: d.pasta.split('/')[1], descricao: d.descricao }); return id } }
  return { pastaGerente, fila, ctx: { pastaGerente, pasta: sub('chat-' + Math.random().toString(36).slice(2)), pastaEmpurrador: sub('e-' + Math.random().toString(36).slice(2)), lista, fila: f, arqProjetos: projetos, comPRs: false } }
}
const estado = (e, i = 0) => lerTrabalhoDoDia('teste', { pasta: e.pastaGerente }).tarefas[i]

test('pôr na fila: cria a tarefa, marca a proposta "na fila" com o número e não deixa usar de novo', async () => {
  const e = ambiente([prop('Ajustar o rodapé da tela')])
  const r = await agirNaProposta({ apelido: 'teste', titulo: 'Ajustar o rodapé da tela', decisao: 'fila' }, { lista, ctx: e.ctx, somenteTela: false })
  assert.equal(r.ok, true, r.texto); assert.match(r.texto, /T1/)
  assert.equal(e.fila.length, 1); assert.equal(estado(e).estado, 'na fila'); assert.equal(estado(e).filaId, 'T1')
  const de = await agirNaProposta({ apelido: 'teste', titulo: 'Ajustar o rodapé da tela', decisao: 'fila' }, { lista, ctx: e.ctx, somenteTela: false })
  assert.equal(de.ok, false); assert.equal(de.status, 409); assert.equal(e.fila.length, 1, 'não duplica')
})

test('agora não: marca a proposta e não põe nada na fila', async () => {
  const e = ambiente([prop('Uma'), prop('Outra')])
  const r = await agirNaProposta({ apelido: 'teste', titulo: 'Outra', decisao: 'agora-nao' }, { lista, ctx: e.ctx, somenteTela: false })
  assert.equal(r.ok, true); assert.equal(e.fila.length, 0)
  assert.equal(estado(e, 0).estado, undefined); assert.equal(estado(e, 1).estado, 'agora não', 'achou pela chave certa, não pela posição')
})

test('recusas: somenteTela, decisão ou projeto desconhecido, proposta que não existe, título gigante', async () => {
  const e = ambiente([prop('Uma')])
  const base = { lista, ctx: e.ctx, somenteTela: false }
  const st = await agirNaProposta({ apelido: 'teste', titulo: 'Uma', decisao: 'fila' }, { ...base, somenteTela: true })
  assert.equal(st.ok, false); assert.equal(st.status, 409); assert.match(st.texto, /somente tela/)
  assert.equal(e.fila.length, 0); assert.equal(estado(e).estado, undefined)
  assert.equal((await agirNaProposta({ apelido: 'teste', titulo: 'Uma', decisao: 'apagar' }, base)).status, 400)
  assert.equal((await agirNaProposta({ apelido: 'nao-existe', titulo: 'Uma', decisao: 'fila' }, base)).status, 400)
  assert.equal((await agirNaProposta({ apelido: 'teste', titulo: 'Nunca proposta', decisao: 'fila' }, base)).status, 409)
  assert.equal((await agirNaProposta({ apelido: 'teste', titulo: 'x'.repeat(500), decisao: 'fila' }, base)).status, 400)
  assert.equal(e.fila.length, 0)
})

test('as regras da fila continuam valendo no clique: fila pausada e arquivo que não existe recusam sem marcar a proposta', async () => {
  const e = ambiente([prop('Com arquivo fantasma', { escopo: ['src/nao-existe.js'] }), prop('Boa')])
  const f = await agirNaProposta({ apelido: 'teste', titulo: 'Com arquivo fantasma', decisao: 'fila' }, { lista, ctx: e.ctx, somenteTela: false })
  assert.equal(f.ok, false); assert.equal(e.fila.length, 0); assert.equal(estado(e, 0).estado, undefined, 'continua proposta')
  e.ctx.fila.ativa = () => false
  const p = await agirNaProposta({ apelido: 'teste', titulo: 'Boa', decisao: 'fila' }, { lista, ctx: e.ctx, somenteTela: false })
  assert.equal(p.ok, false); assert.match(p.texto, /pausada/); assert.equal(estado(e, 1).estado, undefined)
  const dec = readFileSync(join(e.pastaGerente, 'decisoes.jsonl'), 'utf8')
  assert.match(dec, /não pôs/)
})
