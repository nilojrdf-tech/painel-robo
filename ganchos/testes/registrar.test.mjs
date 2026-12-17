import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resumirComando, montarLinha, nomeProjeto, rotacionar, registrar } from '../registrar.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'registrar.mjs');
const pastaTemp = () => { const d = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gancho-')), '_atividade'); fs.mkdirSync(d); return d; };

test('push com token na URL: grava só tipo e branch, nunca o token', () => {
  const r = resumirComando('git push https://ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@github.com/dono/repo.git feat/x');
  assert.equal(r, 'git push feat/x');
  assert.ok(!r.includes('ghp_') && !r.includes('github.com'));
});

test('export de token e outros comandos viram só "bash"', () => {
  assert.equal(resumirComando('export GH_TOKEN=' + 'ghp_' + 'falso'), 'bash');
  assert.equal(resumirComando('cat .env && echo $GH_TOKEN'), 'bash');
  assert.equal(resumirComando('npm test'), 'bash');
  assert.equal(resumirComando(undefined), 'bash');
});

test('linha completa de Bash não contém o comando nem o segredo', () => {
  const l = montarLinha({ hook_event_name: 'PreToolUse', session_id: 's', cwd: 'C:\\trabalho\\X', tool_name: 'Bash',
    tool_input: { command: 'GH_TOKEN=ghp_xyz git push https://x:ghp_xyz@github.com/a/b main' } });
  const txt = JSON.stringify(l);
  assert.ok(!txt.includes('ghp_xyz'));
  assert.equal(l.descricao, 'git push main');
});

test('extração de push, merge, checkout, reset, pr', () => {
  assert.equal(resumirComando('git push -u origin feat/painel'), 'git push feat/painel');
  assert.equal(resumirComando('git push origin HEAD:main'), 'git push main');
  assert.equal(resumirComando('git push'), 'git push');
  assert.equal(resumirComando('git -C "D:/x" merge origin/main'), 'git merge origin/main');
  assert.equal(resumirComando('git checkout -b nova-tela'), 'git checkout nova-tela');
  assert.equal(resumirComando('git reset --hard origin/main'), 'git reset --hard');
  assert.equal(resumirComando('git reset HEAD~1'), 'bash');
  assert.equal(resumirComando('git commit -m "mensagem com segredo ghp_x"'), 'git commit');
  assert.equal(resumirComando('git clean -fdx'), 'git clean');
  assert.equal(resumirComando('gh pr create --title "x" --head feat/y --body "z"'), 'gh pr create feat/y');
  assert.equal(resumirComando('gh pr merge 40 --squash'), 'gh pr merge #40');
  assert.equal(resumirComando('cd repo && git add . && git commit -m x && git push origin main'), 'git commit + git push main');
});

test('branch com cara de token é descartada', () => {
  assert.equal(resumirComando('git push origin ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'), 'git push');
});

test('Agent: só a descrição (máx. 80) e o tipo; prompt nunca entra', () => {
  const l = montarLinha({ hook_event_name: 'PreToolUse', session_id: 's', cwd: 'C:\\x', tool_name: 'Agent',
    tool_input: { description: 'd'.repeat(200), subagent_type: 'Explore', prompt: 'SEGREDO' } });
  assert.equal(l.descricao.length, 80);
  assert.equal(l.agent_type, 'Explore');
  assert.ok(!JSON.stringify(l).includes('SEGREDO'));
});

test('Notification e PermissionRequest: só o tipo / a ferramenta', () => {
  const n = montarLinha({ hook_event_name: 'Notification', session_id: 's', notification_type: 'permission_prompt', message: 'Claude quer rodar rm -rf' });
  assert.equal(n.descricao, 'permission_prompt');
  assert.ok(!JSON.stringify(n).includes('rm -rf'));
  const p = montarLinha({ hook_event_name: 'PermissionRequest', session_id: 's', tool_name: 'Bash', tool_input: { command: 'rm -rf /' } });
  assert.equal(p.descricao, 'Bash');
  assert.ok(!JSON.stringify(p).includes('rm -rf'));
});

test('nome do projeto', () => {
  assert.equal(nomeProjeto('C:\\trabalho\\Meu Projeto\\dados', 'C:\\trabalho'), 'Meu Projeto');
  assert.equal(nomeProjeto('c:/trabalho/loja', 'C:\\trabalho'), 'loja');
  assert.equal(nomeProjeto('C:\\outra\\coisa'), 'coisa');
});

test('rotação: renomeia o do dia anterior e apaga só eventos-*.jsonl com mais de 30 dias', () => {
  const d = pastaTemp();
  const atual = path.join(d, 'eventos.jsonl');
  fs.writeFileSync(atual, '{"x":1}\n');
  const ontem = new Date(2026, 11, 16, 12); fs.utimesSync(atual, ontem, ontem);
  for (const n of ['eventos-2026-10-01.jsonl', 'eventos-2026-11-20.jsonl', 'outro-2020-01-01.jsonl', 'eventos-2020-01-01.txt']) fs.writeFileSync(path.join(d, n), 'x');
  rotacionar(d, new Date(2026, 11, 17, 9));
  const ficou = fs.readdirSync(d).sort();
  assert.deepEqual(ficou, ['eventos-2020-01-01.txt', 'eventos-2026-11-20.jsonl', 'eventos-2026-12-16.jsonl', 'outro-2020-01-01.jsonl']);
});

test('rotação nunca apaga fora de pasta _atividade*', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'outra-'));
  fs.writeFileSync(path.join(d, 'eventos.jsonl'), 'x');
  const velho = new Date(2026, 0, 1); fs.utimesSync(path.join(d, 'eventos.jsonl'), velho, velho);
  fs.writeFileSync(path.join(d, 'eventos-2020-01-01.jsonl'), 'x');
  rotacionar(d, new Date(2026, 11, 17));
  assert.ok(fs.existsSync(path.join(d, 'eventos-2020-01-01.jsonl')));
});

test('registrar acrescenta uma linha por evento', () => {
  const d = pastaTemp();
  assert.ok(registrar(JSON.stringify({ hook_event_name: 'Stop', session_id: 'a', cwd: 'C:\\trabalho\\loja' }), d));
  assert.ok(registrar(JSON.stringify({ hook_event_name: 'SessionEnd', session_id: 'a', reason: 'other' }), d));
  const linhas = fs.readFileSync(path.join(d, 'eventos.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(linhas.length, 2);
  assert.equal(linhas[0].projeto, 'loja');
});

test('JSON inválido: falha em silêncio (sai 0, nada no stdout, nada gravado)', () => {
  const d = pastaTemp();
  for (const entrada of ['{nao e json', '', 'null', '[]']) {
    const r = spawnSync(process.execPath, [SCRIPT], { input: entrada, env: { ...process.env, ATIVIDADE_DIR: d }, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
  }
  assert.ok(!fs.existsSync(path.join(d, 'eventos.jsonl')));
});

test('processo real grava e sai 0 sem stdout', () => {
  const d = pastaTemp();
  const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify({ hook_event_name: 'SubagentStart', session_id: 's', agent_id: 'a1', agent_type: 'Explore', cwd: 'C:\\trabalho\\loja' }), env: { ...process.env, ATIVIDADE_DIR: d }, encoding: 'utf8' });
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  const l = JSON.parse(fs.readFileSync(path.join(d, 'eventos.jsonl'), 'utf8'));
  assert.equal(l.agent_id, 'a1');
});

test('destino do envio: git -C, cd antes e gh -R; nunca a URL', async () => {
  const { destinoComando, montarLinha } = await import('../registrar.mjs');
  assert.equal(destinoComando('git -C "C:/trabalho/loja_b1" push origin b1', 'C:\\temp\\x').alvo, 'C:/trabalho/loja_b1');
  assert.equal(destinoComando('cd ../kit && git push origin main', 'C:\\trabalho\\loja').alvo, 'C:\\trabalho\\kit');
  assert.equal(destinoComando('gh pr create -R dono/kit --fill', 'C:\\temp\\x').alvoRepo, 'dono/kit');
  assert.equal(destinoComando('git status', 'C:\\x'), null);
  const l = montarLinha({ hook_event_name: 'PreToolUse', session_id: 's', cwd: 'C:\\temp\\x', tool_name: 'Bash',
    tool_input: { command: 'git -C C:/trabalho/kit push https://x:segredo@github.com/a/b main' } });
  assert.equal(l.alvo, 'C:/trabalho/kit');
  assert.ok(!JSON.stringify(l).includes('segredo'));
});
