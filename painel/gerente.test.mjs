import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lerPlano, lerControle, resumoGerente } from './gerente.mjs'

const PLANO = `# Plano
## 1. Ideia
- [ ] isto não é de fase nenhuma
### Fase 1 — Botão de tema: feita (18/12/2026)
1. Botão na barra.
### Fase 2 — Nuvem: em construção
1. Workflow. **Feito.**
2. Teste final, depende da Fase 1.
- [ ] [ALTA] proteger a main
- [x] etiquetas criadas
- FALTA: segredo do token
### Fase 3 — Escopo no CI
Texto solto sem item.
## 9. Outro assunto
- [ ] fora de fase
`

test('lerPlano acha fases, situação e itens', () => {
  const p = lerPlano(PLANO)
  assert.equal(p.fases.length, 3)
  assert.deepEqual(p.fases.map((f) => [f.n, f.titulo, f.feita]), [[1, 'Botão de tema', true], [2, 'Nuvem', false], [3, 'Escopo no CI', false]])
  const f2 = p.fases[1].itens
  assert.equal(f2.length, 5)
  assert.equal(f2[0].feito, true)
  assert.equal(f2[1].depende, 'Fase 1')
  assert.equal(f2[2].alta, true)
  assert.equal(f2[3].feito, true)
  assert.equal(f2[4].texto, 'FALTA: segredo do token')
  assert.equal(p.aviso, '')
})

test('lerPlano sem fases avisa', () => {
  assert.match(lerPlano('# Só um título\n- [ ] coisa').aviso, /plano sem fases/)
})

test('lerControle separa perguntas, decisões e o que está em andamento', () => {
  const c = lerControle(`# CONTROLE\n## Esperando pela pessoa\n\n- Nada urgente.\n- Qual porta usar?\n## Trabalhando agora\n- tarefa X | 10:00\n## Já decidido\n- VPS não.\n## Outra\n- ignorar`)
  assert.deepEqual(c, { esperando: ['Qual porta usar?'], decidido: ['VPS não.'], trabalhando: ['tarefa X | 10:00'] })
})

test('resumoGerente lista só o que falta, ALTA primeiro, e pula fases feitas', () => {
  const r = resumoGerente({ plano: PLANO, controle: '## Esperando por você\n- Decidir o nome' })
  assert.deepEqual(r.pendentes.map((i) => i.texto), ['[ALTA] proteger a main', 'Teste final, depende da Fase 1.', 'FALTA: segredo do token'])
  assert.deepEqual(r.perguntas, ['Decidir o nome'])
  assert.deepEqual(r.fases.map((f) => [f.n, f.faltam, f.total]), [[1, 1, 1], [2, 3, 5], [3, 0, 0]])
})

test('resumoGerente com textos vazios não quebra', () => {
  const r = resumoGerente()
  assert.equal(r.pendentes.length, 0)
  assert.match(r.aviso, /plano sem fases/)
})
