import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { conferirResposta, rodadaProjeto, lerTrabalhoDoDia, montarPedido } from './gerente_rodada.mjs'
import { resumoGerente } from './gerente.mjs'

const PLANO = `### Fase 1 — Login: em andamento\n- [ ] tela de login\n- [ ] [ALTA] recuperar senha por e-mail\n- [x] cadastro\n`
const CONTROLE = `## Trabalhando agora\n- Ajustar o rodapé | 10:00\n## Já decidido\n- Sem servidor novo.\n`

function projetoFalso() {
  const raiz = mkdtempSync(join(tmpdir(), 'gerente-'))
  writeFileSync(join(raiz, 'PLANO.md'), PLANO)
  writeFileSync(join(raiz, 'CONTROLE.md'), CONTROLE)
  mkdirSync(join(raiz, 'local'))
  writeFileSync(join(raiz, 'local', 'PERGUNTAS.md'), '## 1. Cor do botão\nSugestão: azul.\n')
  return { raiz, projeto: { nome: 'Teste', apelido: 'teste', pasta: raiz, plano: 'PLANO.md', controle: 'CONTROLE.md' } }
}

test('conferirResposta descarta o que foge das regras', () => {
  const resumo = resumoGerente({ plano: PLANO, controle: CONTROLE })
  const r = conferirResposta({
    tarefas: [
      { titulo: 'Fazer a tela de login', item: 'tela de login', fase: 1, prioridade: 'ALTA', escopo: ['src/login/'], porque: 'está no plano' },
      { titulo: 'Inventada', item: 'algo que não existe', escopo: ['src/'] },
      { titulo: 'Escopo fora', item: 'recuperar senha por e-mail', escopo: ['../outro/'] },
      { titulo: 'Ajustar o rodapé', item: 'tela de login', escopo: ['src/'] },
    ],
    respostas: [
      { pergunta: 'Cor do botão?', resposta: 'azul', simples: true },
      { pergunta: 'Trocar a senha do servidor?', resposta: 'sim', simples: true },
    ],
    perguntas: [{ texto: 'Qual o prazo?', mensagem: 'Oi, qual o prazo?' }],
    riscos: ['a', 'b', 'c', 'd'],
  }, resumo)
  assert.deepEqual(r.tarefas.map((t) => t.titulo), ['Fazer a tela de login'])
  assert.equal(r.descartes.length, 4)
  assert.deepEqual(r.respostas.map((x) => x.simples), [true, false])
  assert.equal(r.perguntas[0].mensagem, 'Oi, qual o prazo?')
  assert.equal(r.riscos.length, 3)
})

test('montarPedido leva o resumo e as perguntas, e diz que só propõe', () => {
  const { projeto } = projetoFalso()
  const p = montarPedido(projeto, resumoGerente({ plano: PLANO, controle: CONTROLE }), 'Cor do botão?')
  assert.match(p, /SÓ PROPÕE/)
  assert.match(p, /\[ALTA\] recuperar senha/)
  assert.match(p, /Cor do botão\?/)
  assert.doesNotMatch(p, /- \(Fase 1\) cadastro/)
})

test('rodadaProjeto grava o trabalho do dia com custo, e o painel lê', async () => {
  const { raiz, projeto } = projetoFalso()
  const pasta = join(raiz, 'saida')
  let pedido = ''
  const executar = async (p, cwd) => { pedido = p; assert.equal(cwd, raiz); return { ok: true, custoUSD: 0.42, tokens: 1234,
    texto: '```json\n{"tarefas":[{"titulo":"Tela de login","item":"tela de login","fase":1,"escopo":["src/"]}],"respostas":[],"perguntas":[],"riscos":[]}\n```' } }
  const r = await rodadaProjeto(projeto, { executar, pasta })
  assert.equal(r.ok, true)
  assert.equal(r.tarefas.length, 1)
  assert.equal(r.custoUSD, 0.42)
  assert.match(pedido, /Cor do botão/)
  const lido = lerTrabalhoDoDia('teste', { pasta })
  assert.equal(lido.tarefas[0].titulo, 'Tela de login')
  assert.equal(lido.modo, 'só propõe')
})

test('rodadaProjeto com resposta fora do formato não inventa nada', async () => {
  const { raiz, projeto } = projetoFalso()
  const pasta = join(raiz, 'saida')
  const r = await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: true, texto: 'não sei', custoUSD: 0.1 }) })
  assert.equal(r.ok, false)
  assert.match(r.aviso, /formato/)
  const r2 = await rodadaProjeto(projeto, { pasta, executar: async () => ({ ok: false, erro: 'caiu' }) })
  assert.match(r2.aviso, /falhou: caiu/)
})

test('projeto sem fases no plano não chama o Claude', async () => {
  const { raiz, projeto } = projetoFalso()
  writeFileSync(join(raiz, 'PLANO.md'), '# nada\n')
  let chamou = false
  const r = await rodadaProjeto(projeto, { pasta: join(raiz, 's'), executar: async () => { chamou = true; return { ok: true } } })
  assert.equal(chamou, false)
  assert.match(r.aviso, /plano sem fases/)
})
