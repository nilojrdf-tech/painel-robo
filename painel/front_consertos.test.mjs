/* Testes dos consertos da tela nova (auditoria do front). Dados inventados; nada toca os projetos reais. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lerControle } from './gerente.mjs'
import { dataDoTexto } from './avisos.mjs'
import { analisar, doProjeto } from './atividade.mjs'
import { linhasAoVivoGeral, sessaoDoProjeto } from './ao_vivo.mjs'

test('"(nada no momento)" e parecidos não viram decisão esperando você', () => {
  const r = lerControle('## Esperando por você\n- (nada no momento)\n- Nada por enquanto.\n- (nenhum)\n- nada\n- Escolher as empresas do piloto\n')
  assert.deepEqual(r.esperando, ['Escolher as empresas do piloto'])
})

test('"Fase 7/8" e "etapa 2/3" não são datas; "18/12 às 14:30" e "18/12/2026" são', () => {
  const agora = new Date(2026, 11, 18, 22, 0).getTime()
  assert.equal(dataDoTexto('Fase 7/8 (em casa)', agora), null)
  assert.equal(dataDoTexto('etapa 2/3', agora), null)
  assert.equal(dataDoTexto('itens 3/5 feitos', agora), null)
  assert.ok(dataDoTexto('aviso de 15/12', agora) > 0)
  assert.ok(dataDoTexto('aviso de 18/12 às 14:30', agora) > 0)
  assert.ok(dataDoTexto('de 18/12/2026', agora) > 0)
})

test('git feito: o Post só com "bash" fecha o par pelo id do uso (não fica "tentado")', () => {
  const hora = (m) => new Date(2026, 11, 18, 22, m).toISOString()
  const base = { session_id: 's1', agent_id: null, pasta: 'C:\\x', projeto: 'x' }
  const ev = [
    { ...base, hora: hora(1), evento: 'SessionStart', descricao: 'startup' },
    { ...base, hora: hora(2), evento: 'PreToolUse', id_uso: 'u1', ferramenta: 'Bash', descricao: 'gh pr merge 65' },
    { ...base, hora: hora(3), evento: 'PostToolUse', id_uso: 'u1', ferramenta: 'Bash', descricao: 'bash' },
  ]
  const r = analisar(ev, { agora: new Date(2026, 11, 18, 22, 5) })
  assert.equal(r.gitAlertas.length, 1)
  assert.equal(r.gitAlertas[0].estado, 'feito')
})

test('pasta com acento a menos (PainelRobo x PainelRobô) é do mesmo projeto', () => {
  const p = { pasta: 'D:\\projetos\\PainelRobô', apelido: 'painelrobo' }
  assert.ok(doProjeto(p)({ projeto: 'PainelRobo' }))
  assert.ok(sessaoDoProjeto({ projeto: 'PainelRobo', pasta: 'D:\\projetos\\PainelRobo' }, p))
  assert.ok(!sessaoDoProjeto({ projeto: 'Outro', pasta: 'D:\\outro' }, p))
})

test('Trabalhando agora geral: sessão fora dos projetos cadastrados aparece, com os ajudantes rodando', () => {
  const agora = Date.now()
  const atividade = { trabalhando: [{ projeto: 'Solto', pasta: 'D:\\solto', inicio: agora - 60000, ultimo: agora - 5000, subagentes: [{ estado: 'rodando', desc: 'auditar' }, { estado: 'terminado', desc: 'velho' }] }] }
  const r = linhasAoVivoGeral({ lista: [], atividade, agora, pastasDe: () => [] })
  assert.equal(r.length, 1)
  assert.equal(r[0].proj, '')
  assert.deepEqual(r[0].ajudantes, ['auditar'])
})

test('sessão encerrada não fica em "trabalhando" mesmo com ajudante sem fim', () => {
  const hora = (m) => new Date(2026, 11, 18, 20, m).toISOString()
  const base = { session_id: 's2', pasta: 'C:\\x', projeto: 'x' }
  const ev = [
    { ...base, hora: hora(0), evento: 'SessionStart', agent_id: null, descricao: 'startup' },
    { ...base, hora: hora(1), evento: 'SubagentStart', agent_id: 'a1', agent_type: 'general-purpose' },
    { ...base, hora: hora(2), evento: 'SessionEnd', agent_id: null, descricao: 'other' },
  ]
  const r = analisar(ev, { agora: new Date(2026, 11, 18, 22, 0) })
  assert.equal(r.trabalhando.length, 0)
})

test('lerPastasGitAsync lê as mesmas pastas que a versão que trava, e a de cache não espera o git', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { execFileSync } = await import('node:child_process')
  const { lerPastasGit, lerPastasGitAsync, pastasGitComCache } = await import('./ao_vivo.mjs')
  const raiz = mkdtempSync(join(tmpdir(), 'pastasgit-'))   // repositório de mentira, parado: o teste não depende do estado do projeto real
  try {
    const g = (...a) => execFileSync('git', ['-C', raiz, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    g('init', '-q'); writeFileSync(join(raiz, 'a.txt'), 'x'); g('add', '.'); g('commit', '-q', '-m', 'um')
    const a = lerPastasGit(raiz).map((w) => `${w.nome}|${w.branch}|${w.commitAssunto}`).sort()
    const b = (await lerPastasGitAsync(raiz)).map((w) => `${w.nome}|${w.branch}|${w.commitAssunto}`).sort()
    assert.equal(a.length, 1)
    assert.deepEqual(b, a)
    const cache = pastasGitComCache(join(raiz, 'x-cache-teste'))
    assert.deepEqual(cache, [], 'a primeira leitura devolve um resultado síncrono, sem esperar o git')
  } finally { rmSync(raiz, { recursive: true, force: true }) }
})
