/* Testes da leitura de atividade das sessões (node --test). Dados inventados; nada da máquina. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analisar, lerEventos, lerAtividade, configAtividade, filtrar, doProjeto, itensAprovacao, itensAlerta, blocoSessoes } from './atividade.mjs'

const RAIZ = join(tmpdir(), 'projetos-teste')
const PASTA = join(RAIZ, 'Alfa')
const T0 = new Date(2026, 11, 17, 10, 0, 0).getTime()
const ev = (min, evento, session_id, extra = {}) => ({ hora: new Date(T0 + min * 60000).toISOString(), evento, session_id, agent_id: null, agent_type: null, ferramenta: null, id_uso: null, pasta: PASTA, projeto: 'Alfa', descricao: null, ...extra })
const CTRL = { session_ids: ['ctrl'], cwdPrefixos: [join(tmpdir(), 'controle')] }
const em = (min) => new Date(T0 + min * 60000)
const temp = () => mkdtempSync(join(tmpdir(), 'atividade-'))

test('(a) esperando aprovação e limpeza ao continuar', () => {
  const evs = [ev(0, 'SessionStart', 's1'), ev(1, 'PermissionRequest', 's1', { ferramenta: 'Bash' }), ev(1.1, 'Notification', 's1', { descricao: 'permission_prompt' })]
  const r = analisar(evs, { agora: em(6) })
  assert.equal(r.esperando.length, 1)
  assert.equal(Math.round(r.esperando[0].haMs / 60000), 5)
  assert.match(itensAprovacao(r)[0], /Aprovação/)
  const r2 = analisar([...evs, ev(7, 'PostToolUse', 's1', { ferramenta: 'Bash', descricao: 'bash' })], { agora: em(8) })
  assert.equal(r2.esperando.length, 0)
})

test('(b) duas sessões ativas na mesma pasta = alerta vermelho; sessão parada não conta', () => {
  const evs = [ev(0, 'UserPromptSubmit', 's1'), ev(1, 'UserPromptSubmit', 's2', { pasta: PASTA.replace(/\\/g, '/') + '/' })]
  const r = analisar(evs, { agora: em(2) })
  assert.equal(r.conflitos.length, 1)
  assert.match(itensAlerta(r)[0], /^<li class="grave">.*mesma pasta/)
  assert.equal(analisar([...evs, ev(1.5, 'Stop', 's2')], { agora: em(2) }).conflitos.length, 0)
  assert.equal(r.sobreposicoesHoje.length, 1)
})

test('(b) dois subagentes rodando na mesma sessão (fora do controle) = alerta', () => {
  const evs = [ev(0, 'UserPromptSubmit', 's1'), ev(1, 'SubagentStart', 's1', { agent_id: 'a1', agent_type: 'x' }), ev(1, 'SubagentStart', 's1', { agent_id: 'a2', agent_type: 'y' })]
  assert.equal(analisar(evs, { agora: em(2) }).conflitos[0].tipo, 'subagentes da mesma sessão')
})

test('(c) push fora do controle: amarelo (sem projeto de outra sessão envolvido); no controle não alerta', () => {
  const evs = [
    ev(0, 'PreToolUse', 's1', { ferramenta: 'Bash', id_uso: 'u1', descricao: 'git commit + git push main' }),
    ev(0.1, 'PostToolUse', 's1', { ferramenta: 'Bash', id_uso: 'u1', descricao: 'git commit + git push main' }),
    ev(1, 'PostToolUse', 'ctrl', { ferramenta: 'Bash', id_uso: 'u2', descricao: 'gh pr merge #40' }),
    ev(2, 'PostToolUse', 's3', { ferramenta: 'Bash', id_uso: 'u3', descricao: 'gh pr create', pasta: join(tmpdir(), 'controle', 'abc') }),
    ev(3, 'PreToolUse', 's4', { ferramenta: 'Bash', id_uso: 'u4', descricao: 'git merge feat/x' }),
    ev(4, 'PostToolUse', 's5', { ferramenta: 'Bash', id_uso: 'u5', descricao: 'git commit' }),
  ]
  const r = analisar(evs, { agora: em(5), controle: CTRL })
  assert.deepEqual(r.gitAlertas.map((g) => [g.sessao, g.acao, g.estado]), [['s4', 'git merge feat/x', 'tentado (negado ou sem retorno)'], ['s1', 'git push main', 'feito']])
  const li = itensAlerta(r).filter((x) => x.includes('Push/PR/merge'))
  assert.match(li[0], /^<li class="leve">.*tentado/)
  assert.match(li[1], /^<li class="leve">.*feito/)
})

test('(d) árvore sessão → subagentes, com a linha do progresso', () => {
  const prog = temp()
  writeFileSync(join(prog, 'Alfa.txt'), 'etapa 2 de 5 | lendo\n')
  const evs = [ev(0, 'UserPromptSubmit', 's1'), ev(1, 'PreToolUse', 's1', { ferramenta: 'Agent', agent_type: 'Explore', descricao: 'ler leia-me' }), ev(1, 'SubagentStart', 's1', { agent_id: 'a1', agent_type: 'Explore' })]
  const r = analisar(evs, { agora: em(4), pastaProgresso: prog })
  assert.equal(r.trabalhando.length, 1)
  assert.equal(r.trabalhando[0].subagentes[0].desc, 'ler leia-me')
  assert.equal(r.trabalhando[0].progresso, 'etapa 2 de 5 | lendo')
  const h = blocoSessoes(r)
  assert.match(h, /ler leia-me/)
  assert.match(h, /etapa 2 de 5 \| lendo/)
})

test('(e) fantasmas: 30 min sem evento, ou sessão encerrada sem SubagentStop', () => {
  const evs = [ev(0, 'SessionStart', 's1'), ev(0, 'SubagentStart', 's1', { agent_id: 'a1', agent_type: 'general-purpose' }), ev(5, 'PreToolUse', 's1', { agent_id: 'a1', ferramenta: 'Bash', descricao: 'bash' })]
  assert.equal(analisar(evs, { agora: em(20) }).fantasmas.length, 0)
  const r = analisar(evs, { agora: em(40) })
  assert.ok(r.fantasmas.some((f) => f.tipo === 'subagente' && f.desc === 'general-purpose'))
  assert.match(blocoSessoes(r), /sem resposta \/ interrompido/)
  assert.equal(analisar(evs, { agora: em(40), fantasmaMin: 60 }).fantasmas.length, 0)
  assert.equal(analisar([...evs, ev(6, 'SessionEnd', 's1')], { agora: em(7) }).fantasmas.length, 1)
})

test('(f) terminados hoje: recolhido, com contagem e tempo total', () => {
  const evs = [ev(0, 'SubagentStart', 's1', { agent_id: 'a1', agent_type: 'Explore' }), ev(3, 'SubagentStop', 's1', { agent_id: 'a1', agent_type: 'Explore' }),
    ev(4, 'SubagentStart', 's1', { agent_id: 'a2', agent_type: 'Explore' }), ev(6, 'SubagentStop', 's1', { agent_id: 'a2', agent_type: 'Explore' })]
  const r = analisar(evs, { agora: em(10) })
  assert.equal(r.terminadosHoje.quantidade, 2)
  assert.equal(r.terminadosHoje.totalMs, 5 * 60000)
  assert.match(blocoSessoes(r), /<details class="terminados"><summary>Terminados hoje: 2 subagentes · 5 min no total/)
})

test('filtro por projeto: pelo campo projeto ou pela pasta dentro do projeto', () => {
  const evs = [ev(0, 'UserPromptSubmit', 's1'), ev(0, 'PermissionRequest', 's1', { ferramenta: 'Bash' }),
    ev(0, 'UserPromptSubmit', 's2', { projeto: 'Beta', pasta: join(RAIZ, 'Beta') }), ev(0, 'PermissionRequest', 's2', { ferramenta: 'Edit', projeto: 'Beta', pasta: join(RAIZ, 'Beta') }),
    ev(0, 'UserPromptSubmit', 's3', { projeto: 'outro', pasta: join(PASTA, 'sub') })]
  const r = analisar(evs, { agora: em(1) })
  const f = filtrar(r, doProjeto({ pasta: PASTA }))
  assert.deepEqual(f.esperando.map((x) => x.sessao), ['s1'])
  assert.deepEqual(f.trabalhando.map((x) => x.id).sort(), ['s1', 's3'])
  assert.equal(r.esperando.length, 2)
})

test('lerEventos ignora linha quebrada, junta o arquivo de ontem e diz quando não achou nada', () => {
  const d = temp()
  assert.equal(lerEventos(d, em(1)).achou, false)
  writeFileSync(join(d, 'eventos-2026-12-16.jsonl'), JSON.stringify(ev(-60 * 24, 'SessionStart', 'v')) + '\n')
  writeFileSync(join(d, 'eventos.jsonl'), 'lixo\n{"sem":"campos"}\n' + JSON.stringify(ev(0, 'Stop', 'v')) + '\n')
  const r = lerEventos(d, em(1))
  assert.equal(r.achou, true)
  assert.equal(r.eventos.length, 2)
})

test('configuração vem do bloco "atividade" do projetos.json; PAINEL_ATIVIDADE manda mais', () => {
  const d = temp()
  const arq = join(d, 'projetos.json')
  writeFileSync(arq, JSON.stringify({ atividade: { pasta: 'eventos-aqui', fantasmaMin: 45, controle: { session_ids: ['c1', 3], cwdPrefixos: ['X:/ctl'] } } }))
  const antes = process.env.PAINEL_ATIVIDADE
  delete process.env.PAINEL_ATIVIDADE
  try {
    const c = configAtividade(arq)
    assert.equal(c.pasta, join(d, 'eventos-aqui'))
    assert.equal(c.fantasmaMin, 45)
    assert.deepEqual(c.controle, { session_ids: ['c1'], cwdPrefixos: ['X:/ctl'] })
    process.env.PAINEL_ATIVIDADE = join(d, 'outra')
    assert.equal(configAtividade(arq).pasta, join(d, 'outra'))
  } finally { if (antes === undefined) delete process.env.PAINEL_ATIVIDADE; else process.env.PAINEL_ATIVIDADE = antes }
})

test('sem arquivo de eventos: "sem dados de atividade", sem quebrar', () => {
  const d = temp()
  const arq = join(d, 'projetos.json')
  writeFileSync(arq, JSON.stringify({ atividade: { pasta: join(d, 'nao-existe') } }))
  const antes = process.env.PAINEL_ATIVIDADE
  delete process.env.PAINEL_ATIVIDADE
  try {
    const r = lerAtividade({ arquivo: arq })
    assert.equal(r.ausente, true)
    assert.match(blocoSessoes(r), /sem dados de atividade/)
    assert.deepEqual(itensAprovacao(r), [])
    assert.deepEqual(itensAlerta(r), [])
    assert.equal(filtrar(r, () => false), r)
  } finally { if (antes !== undefined) process.env.PAINEL_ATIVIDADE = antes }
})

test('HTML vindo dos eventos é sempre escapado', () => {
  const mau = '<img src=x onerror=alert(1)>'
  const evs = [ev(0, 'PreToolUse', 's1', { ferramenta: 'Agent', agent_type: mau, descricao: mau, pasta: mau, projeto: mau }), ev(0, 'SubagentStart', 's1', { agent_id: 'a', agent_type: mau, pasta: mau, projeto: mau }),
    ev(0, 'PermissionRequest', 's1', { ferramenta: mau, pasta: mau, projeto: mau }),
    ev(0, 'PostToolUse', 's2', { id_uso: 'u', descricao: `git push ${mau}`, pasta: mau, projeto: mau }), ev(0, 'UserPromptSubmit', 's3', { pasta: mau, projeto: mau })]
  const r = analisar(evs, { agora: em(1) })
  const tudo = [...itensAprovacao(r), ...itensAlerta(r), blocoSessoes(r)].join('')
  assert.ok(tudo.includes('&lt;img'))
  assert.ok(!tudo.includes('<img'))
})

test('atividade.mjs só lê: não usa child_process nem escreve arquivo', () => {
  const fonte = readFileSync(new URL('./atividade.mjs', import.meta.url), 'utf8')
  assert.ok(!/child_process|writeFile|appendFile|mkdir|unlink|rmSync|renameSync/.test(fonte))
})

test('controle por projeto: cada sessão de controle só envia no próprio projeto', async () => {
  const { analisar } = await import('./atividade.mjs')
  const agora = new Date()
  const h = (min) => new Date(agora.getTime() - min * 60000).toISOString()
  const ev = (sid, pasta, id, desc, alvo, alvoRepo) => [
    { hora: h(5), evento: 'UserPromptSubmit', session_id: sid, pasta },
    { hora: h(4), evento: 'PreToolUse', session_id: sid, pasta, id_uso: id, descricao: desc, ...(alvo ? { alvo } : {}), ...(alvoRepo ? { alvoRepo } : {}) },
    { hora: h(4), evento: 'PostToolUse', session_id: sid, pasta, id_uso: id, descricao: desc, ...(alvo ? { alvo } : {}), ...(alvoRepo ? { alvoRepo } : {}) },
  ]
  const regras = [
    { nome: 'Kit', pastas: ['C:\\trabalho\\kit'], repos: ['dono/kit'], session_ids: ['sKit'], cwdPrefixos: [] },
    { nome: 'Loja', pastas: ['C:\\trabalho\\loja_'], repos: ['dono/loja'], session_ids: [], cwdPrefixos: ['C:\\temp\\controle\\'] },
  ]
  const eventos = [
    ...ev('sKit', 'C:\\trabalho\\kit', 'u1', 'git push main'),                                   // ok: kit pelo kit
    ...ev('sLoja', 'C:\\temp\\controle\\x', 'u2', 'git push b1', 'C:\\trabalho\\loja_b1'),       // ok: loja pela loja (git -C)
    ...ev('sKit', 'C:\\trabalho\\kit', 'u3', 'git push b2', 'C:\\trabalho\\loja_b2'),           // alerta: kit enviando na loja
    ...ev('sLoja', 'C:\\temp\\controle\\x', 'u4', 'gh pr create', null, 'dono/kit'),             // alerta: loja abrindo PR no kit
    ...ev('sOutra', 'C:\\trabalho\\outro', 'u5', 'git push'),                                     // alerta: sem regra e sem controle geral
  ]
  const r = analisar(eventos, { agora, controle: {}, controlePorProjeto: regras })
  assert.deepEqual(r.gitAlertas.map((g) => g.id_uso || g.acao + '@' + g.sessao).sort(), ['gh pr create@sLoja', 'git push b2@sKit', 'git push@sOutra'])
})

test('controle por projeto: a sessão na pasta do projeto é a de controle dele; vermelho só para envio de outro projeto', async () => {
  const { analisar, regrasPorProjeto, itensAlerta } = await import('./atividade.mjs')
  const agora = new Date()
  const h = (min) => new Date(agora.getTime() - min * 60000).toISOString()
  const ev = (sid, pasta, id, desc, alvo) => [
    { hora: h(5), evento: 'UserPromptSubmit', session_id: sid, pasta },
    { hora: h(4), evento: 'PreToolUse', session_id: sid, pasta, id_uso: id, descricao: desc, ...(alvo ? { alvo } : {}) },
    { hora: h(4), evento: 'PostToolUse', session_id: sid, pasta, id_uso: id, descricao: desc, ...(alvo ? { alvo } : {}) },
  ]
  const regras = regrasPorProjeto([], [{ nome: 'Alfa', pasta: 'D:/proj/Alfa' }, { nome: 'Beta', pasta: 'D:/proj/Beta' }, { nome: 'Alfa2', pasta: 'D:/proj/Alfa2' }])
  assert.deepEqual(regras.map((r) => [r.nome, r.cwdPrefixos]), [['Alfa', ['D:/proj/Alfa']], ['Beta', ['D:/proj/Beta']], ['Alfa2', ['D:/proj/Alfa2']]])
  const eventos = [
    ...ev('sA', 'D:\\proj\\Alfa', 'u1', 'gh pr merge #17', '/d/proj/Alfa/publico'),   // ok: Alfa pela sessão do Alfa (caminho do Git Bash)
    ...ev('sB', 'D:\\proj\\Beta', 'u2', 'git push', 'D:\\proj\\Alfa'),              // vermelho: Beta enviando no Alfa
    ...ev('sA2', 'D:\\proj\\Alfa2', 'u3', 'git push'),                                  // ok: Alfa2 não é confundido com Alfa
  ]
  const r = analisar(eventos, { agora, controle: {}, controlePorProjeto: regras })
  assert.deepEqual(r.gitAlertas.map((g) => [g.sessao, g.outroProjeto]), [['sB', 'Beta']])
  assert.match(itensAlerta(r).find((x) => x.includes('Push/PR/merge')), /^<li class="grave">.*pela sessão de outro projeto \(Beta\)/)
})
