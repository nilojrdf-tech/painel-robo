import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'empurrador-'));
const DADOS = path.join(T, 'dados');
const ARQ = path.join(T, 'projetos.json');
process.env.PAINEL_PROJETOS = ARQ;
process.env.EMPURRADOR_DADOS = DADOS;
process.env.PAINEL_GERENTE_DADOS = path.join(T, 'gerente');
// Os testes podem rodar dentro de uma sessão do próprio PainelRobô (fila ou gerente): sem estas variáveis, para valer o caso comum.
delete process.env.AUTOPILOTO; delete process.env.PAINELROBO_SEM_EMPURRAO;
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'empurrador.mjs');
const E = await import('../empurrador.mjs');

const pa = path.join(T, 'ProjA'), pb = path.join(T, 'ProjB');
fs.mkdirSync(path.join(pa, '.trabalho', 'x'), { recursive: true });
fs.mkdirSync(pb, { recursive: true });
const plano = (itens) => `# Plano\n\n### Fase 1 — Primeira\n${itens.map((i) => `- [ ] ${i}`).join('\n')}\n`;
const montar = ({ itens = ['Fazer a tela de listagem'], controle = '', pessoas = ['Fulana'], palavras = [] } = {}) => {
  fs.writeFileSync(path.join(pa, 'PLANO.md'), plano(itens));
  fs.writeFileSync(path.join(pa, 'CONTROLE.md'), controle);
  fs.writeFileSync(ARQ, JSON.stringify({
    projetos: [
      { nome: 'A', apelido: 'a', pasta: pa, plano: 'PLANO.md', controle: 'CONTROLE.md', empurrador: true },
      { nome: 'B', apelido: 'b', pasta: pb, plano: 'PLANO.md' },
    ],
    empurrador: { pessoas, palavras },
  }));
  fs.rmSync(DADOS, { recursive: true, force: true });
};
const reg = () => { try { return fs.readFileSync(path.join(DADOS, 'empurroes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
const ent = (o = {}) => ({ session_id: 'sessao-teste-1', cwd: pa, hook_event_name: 'Stop', ...o });
const transcript = (texto) => {
  const f = path.join(T, `t-${Math.random().toString(36).slice(2)}.jsonl`);
  fs.writeFileSync(f, JSON.stringify({ type: 'user', message: { content: 'oi' } }) + '\n' + JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: texto }] } }) + '\n');
  return f;
};

test('projeto sem "empurrador": deixa parar e não registra', () => {
  montar();
  assert.equal(E.decidir(ent({ cwd: pb })).empurrar, false);
  assert.equal(E.decidir(ent({ cwd: path.join(T, 'outro') })).empurrar, false);
  assert.equal(reg().length, 0);
});

test('item simples: bloqueia com o item; pasta .trabalho conta e maiúsculas não importam', () => {
  montar();
  const r = E.decidir(ent({ cwd: path.join(pa, '.trabalho', 'x').toUpperCase() }));
  assert.equal(r.empurrar, true);
  assert.match(r.reason, /^Continue com o próximo item: Fazer a tela de listagem\./);
  const l = reg();
  assert.equal(l.length, 1);
  assert.equal(l[0].decisao, 'empurrou');
  assert.equal(l[0].sessao, 'sessao-t');
  assert.equal(l[0].projeto, 'a');
});

test('palavra sensível e nome configurado pulam para o próximo', () => {
  montar({ itens: ['Pagar a assinatura do servidor', 'Ligar para Fulana sobre a tela', 'Escrever a ajuda da tela'] });
  const r = E.decidir(ent());
  assert.equal(r.empurrar, true);
  assert.match(r.reason, /Escrever a ajuda da tela/);
});

test('só itens que dependem do dono: deixa parar', () => {
  montar({ itens: ['Trocar a senha do banco', 'Subir em produção', 'Combinar com Fulana'], palavras: [] });
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(reg()[0].motivo, 'o que resta depende do dono');
});

test('lista configurável de palavras', () => {
  montar({ itens: ['Revisar o contrato'], palavras: ['contrato'] });
  assert.equal(E.decidir(ent()).empurrar, false);
});

test('fila vazia e item já em "Trabalhando agora": deixa parar', () => {
  montar({ itens: [] });
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(reg()[0].motivo, 'a fila acabou');
  montar({ itens: ['Fazer a tela de listagem'], controle: '## Trabalhando agora\n- Fazer a tela de listagem (sessão 2)\n' });
  assert.equal(E.decidir(ent()).empurrar, false);
});

test('trabalho do dia do gerente vem antes do plano e "na fila" é ignorado', () => {
  montar();
  const r = E.escolherItem({ tarefasDia: [{ titulo: 'Velha', estado: 'na fila' }, { titulo: 'Nova do gerente', item: 'x' }], plano: plano(['Do plano']) }, { pessoas: [], palavras: [] });
  assert.equal(r.item, 'Nova do gerente');
});

test('última mensagem com pergunta: deixa parar', () => {
  montar();
  const r = E.decidir(ent({ transcript_path: transcript('Terminei.\n\nQuer que eu siga com a opção A ou B?') }));
  assert.equal(r.empurrar, false);
  assert.match(reg()[0].motivo, /esperando resposta/);
  assert.equal(E.decidir(ent({ transcript_path: transcript('Pronto. Tudo feito.') })).empurrar, true);
});

test('anti-laço: 3 iguais seguidos, depois limite', () => {
  montar();
  for (let i = 0; i < 3; i++) assert.equal(E.decidir(ent()).empurrar, true);
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(reg().at(-1).motivo, 'limite');
});

test('anti-laço: 8 no total com itens diferentes', () => {
  montar({ itens: Array.from({ length: 12 }, (_, i) => `Tarefa numero ${i}`) });
  const marcar = (n) => fs.writeFileSync(path.join(pa, 'CONTROLE.md'), `## Trabalhando agora\n${Array.from({ length: n }, (_, i) => `- Tarefa numero ${i}`).join('\n')}\n`);
  for (let i = 0; i < 8; i++) { marcar(i); assert.equal(E.decidir(ent()).empurrar, true, `empurrão ${i + 1}`); }
  marcar(8);
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(reg().at(-1).motivo, 'limite');
});

test('intervalo de mais de 30 minutos zera a contagem', () => {
  montar();
  const t0 = Date.now();
  for (let i = 0; i < 3; i++) assert.equal(E.decidir(ent(), { agora: t0 + i * 1000 }).empurrar, true);
  assert.equal(E.decidir(ent(), { agora: t0 + 5000 }).empurrar, false);
  assert.equal(E.decidir(ent(), { agora: t0 + 31 * 60 * 1000 }).empurrar, true);
});

test('registro: uma linha por decisão, item cortado e sem conteúdo do transcript', () => {
  montar({ itens: ['Z'.repeat(300)] });
  E.decidir(ent({ transcript_path: transcript('SEGREDO-NO-TRANSCRIPT') }));
  const l = reg();
  assert.equal(l.length, 1);
  assert.equal(l[0].item.length, 120);
  assert.ok(!JSON.stringify(l).includes('SEGREDO'));
  assert.deepEqual(Object.keys(l[0]).sort(), ['decisao', 'item', 'motivo', 'projeto', 'quando', 'sessao']);
});

const rodar = (entrada) => spawnSync(process.execPath, [SCRIPT], { input: entrada, encoding: 'utf8', env: { ...process.env } });

test('processo: bloqueia imprimindo o JSON e sai 0', () => {
  montar();
  const r = rodar(JSON.stringify(ent({ session_id: 'proc1' })));
  assert.equal(r.status, 0);
  const j = JSON.parse(r.stdout);
  assert.equal(j.decision, 'block');
  assert.match(j.reason, /Continue com o próximo item/);
});

test('processo: stdin inválido ou vazio sai 0 sem imprimir', () => {
  montar();
  for (const entrada of ['{ quebrado', '', 'null']) {
    const r = rodar(entrada);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
});

test('sessão do próprio PainelRobô (gerente, chat ou fila) nunca é empurrada e não entra no registro', () => {
  montar();
  for (const amb of [{ PAINELROBO_SEM_EMPURRAO: '1' }, { AUTOPILOTO: '1' }]) {
    assert.equal(E.decidir(ent(), { ambiente: amb }).empurrar, false, JSON.stringify(amb));
    const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(ent({ session_id: 'proc-painel' })), encoding: 'utf8', env: { ...process.env, ...amb } });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '', JSON.stringify(amb));
  }
  assert.equal(reg().length, 0);
  // valor diferente de "1" não desliga; sem a variável, a mesma entrada é empurrada
  assert.equal(E.decidir(ent(), { ambiente: { PAINELROBO_SEM_EMPURRAO: '0' } }).empurrar, true);
  assert.equal(E.decidir(ent(), { ambiente: {} }).empurrar, true);
});

test('processo: projeto desligado sai 0 sem imprimir', () => {
  montar();
  const r = rodar(JSON.stringify(ent({ cwd: pb })));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

// ---- ordens do dono pelo chat (painel/ordens.mjs) e "pare" (local/empurrador/PAUSAR-<apelido>) ----
const gravarOrdens = (lista) => { fs.mkdirSync(path.join(T, 'chat'), { recursive: true }); fs.writeFileSync(path.join(T, 'chat', 'ordens.json'), JSON.stringify(lista)); };
const semEmpurrador = () => {
  montar();
  const j = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
  j.projetos[0].empurrador = false;
  fs.writeFileSync(ARQ, JSON.stringify(j));
};

test('ordem válida do chat: projeto sem "empurrador" passa a ser empurrado; vencida, não', () => {
  semEmpurrador();
  gravarOrdens([]);
  assert.equal(E.decidir(ent()).empurrar, false);
  const agora = Date.now();
  gravarOrdens([{ id: 'x', projeto: 'a', texto: 'toque o projeto', desde: new Date(agora - 60000).toISOString(), ate: new Date(agora + 3600000).toISOString() }]);
  assert.equal(E.ordemValida('a', agora), true);
  assert.equal(E.ordemValida('b', agora), false);
  const r = E.decidir(ent());
  assert.equal(r.empurrar, true);
  assert.match(r.reason, /Fazer a tela de listagem/);
  // vencida
  gravarOrdens([{ id: 'x', projeto: 'a', texto: 'toque o projeto', desde: new Date(agora - 7200000).toISOString(), ate: new Date(agora - 3600000).toISOString() }]);
  assert.equal(E.ordemValida('a', agora), false);
  fs.rmSync(DADOS, { recursive: true, force: true });
  assert.equal(E.decidir(ent()).empurrar, false);
  // ordem de outro projeto não vale para este
  gravarOrdens([{ id: 'y', projeto: 'b', texto: 'x', desde: new Date().toISOString(), ate: new Date(agora + 3600000).toISOString() }]);
  assert.equal(E.decidir(ent()).empurrar, false);
});

test('quem já tem "empurrador": true continua igual, e PAUSAR-<apelido> deixa parar (mesmo com ordem)', () => {
  montar();
  gravarOrdens([]);
  assert.equal(E.decidir(ent()).empurrar, true);
  fs.mkdirSync(DADOS, { recursive: true });
  fs.writeFileSync(path.join(DADOS, 'PAUSAR-a'), 'pausado');
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(reg().at(-1).decisao, 'deixou');
  assert.match(reg().at(-1).motivo, /mandou parar/);
  const agora = Date.now();
  gravarOrdens([{ id: 'z', projeto: 'a', texto: 'x', desde: new Date().toISOString(), ate: new Date(agora + 3600000).toISOString() }]);
  assert.equal(E.decidir(ent()).empurrar, false);
  fs.rmSync(path.join(DADOS, 'PAUSAR-a'));
  assert.equal(E.decidir(ent()).empurrar, true);
  gravarOrdens([]);
});

// ---- item que já terminou não é empurrado de novo ----
const CONFERIR = 'Conferir o plano com o que já está pronto no código e marcar o que foi feito';
const entregasEnv = (lista) => { process.env.EMPURRADOR_ENTREGAS = JSON.stringify(lista); };
const concl = () => { try { return JSON.parse(fs.readFileSync(path.join(DADOS, 'concluidos.json'), 'utf8')); } catch { return {}; } };
test.afterEach(() => { delete process.env.EMPURRADOR_ENTREGAS; delete process.env.EMPURRADOR_FILA; });

test('bug: entrega juntada cobre o item: não empurra, marca concluído e vai para o próximo', () => {
  montar({ itens: [CONFERIR, 'Escrever a ajuda da tela'] });
  entregasEnv([{ quando: Date.now() - 3600_000, titulo: 'Plano conferido com o que já está pronto no código e marcado o que foi feito (#81)' }]);
  const r = E.decidir(ent());
  assert.equal(r.empurrar, true);
  assert.match(r.reason, /Escrever a ajuda da tela/);
  assert.equal(Object.keys(concl().a).length, 1);
  // nunca volta ao item concluído, mesmo sem a entrega
  delete process.env.EMPURRADOR_ENTREGAS;
  assert.match(E.decidir(ent()).reason, /Escrever a ajuda da tela/);
});

test('entrega vista no git de verdade (origin/main de um repositório temporário)', () => {
  montar({ itens: [CONFERIR] });
  const pc = path.join(T, 'ProjC');
  fs.mkdirSync(pc, { recursive: true });
  const g = (...a) => spawnSync('git', ['-C', pc, ...a], { encoding: 'utf8' });
  g('init', '-q'); g('config', 'user.email', 'x'); g('config', 'user.name', 'x');
  fs.writeFileSync(path.join(pc, 'a.txt'), '1'); g('add', '.');
  g('commit', '-q', '-m', 'Plano conferido com o que já está pronto no código e marcado o que foi feito (#81)');
  g('update-ref', 'refs/remotes/origin/main', 'HEAD');
  fs.writeFileSync(path.join(pc, 'PLANO.md'), plano([CONFERIR]));
  fs.writeFileSync(ARQ, JSON.stringify({ projetos: [{ nome: 'C', apelido: 'c', pasta: pc, plano: 'PLANO.md', empurrador: true }] }));
  const r = E.decidir(ent({ cwd: pc }));
  assert.equal(r.empurrar, false);
  assert.equal(reg().at(-1).motivo, 'a fila acabou');
  assert.ok(concl().c);
});

test('"Feito." no plano: pula', () => {
  montar({ itens: [`${CONFERIR} **Feito.**`, 'Escrever a ajuda da tela'] });
  assert.match(E.decidir(ent()).reason, /Escrever a ajuda da tela/);
  montar({ itens: [CONFERIR, 'Escrever a ajuda da tela'] });
  fs.writeFileSync(path.join(pa, 'PLANO.md'), `# Plano\n\n### Fase 1 — A\n- [x] ${CONFERIR}\n\n### Fase 2 — B\n- [ ] Escrever a ajuda da tela\n`);
  assert.match(E.decidir(ent()).reason, /Escrever a ajuda da tela/);
});

test('concluído na fila: pula', () => {
  montar({ itens: [CONFERIR, 'Escrever a ajuda da tela'] });
  const fila = path.join(T, 'fila'); fs.mkdirSync(fila, { recursive: true });
  fs.writeFileSync(path.join(fila, 'FILA_ATUAL.md'), `- [x] T1 | ALTA | Area: plano | Projeto: a | ${CONFERIR}\n`);
  process.env.EMPURRADOR_FILA = fila;
  assert.match(E.decidir(ent()).reason, /Escrever a ajuda da tela/);
});

test('sessão responde "já está feito": aceita, marca e não repete', () => {
  montar({ itens: [CONFERIR] });
  assert.equal(E.decidir(ent()).empurrar, true);
  const r = E.decidir(ent({ transcript_path: transcript('Isso já está feito, entrou no PR 81.') }));
  assert.equal(r.empurrar, false);
  assert.equal(reg().at(-1).motivo, 'a fila acabou');
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(Object.keys(concl().a).length, 1);
});

test('item sensível com entrega parecida não pula por coincidência', () => {
  const item = 'Conferir o plano de login e permissões com o que já está pronto no código';
  montar({ itens: [item] });
  entregasEnv([{ quando: Date.now() - 1000, titulo: 'Plano de login e permissões conferido com o que já está pronto no código' }]);
  // login e permissões é assunto sensível (mesma regra do gerente): não empurra, e a entrega parecida não marca concluído.
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(reg().at(-1).motivo, 'o que resta depende do dono');
  assert.equal(concl().a, undefined);
  assert.equal(E.motivoFeito({ texto: item, completo: item }, { apelido: 'a', pasta: DADOS, agora: Date.now(), entregas: JSON.parse(process.env.EMPURRADOR_ENTREGAS) }), '');
});

// ---- auditoria: pergunta seguida de opções, e "já está feito" com ressalva ----
test('pergunta seguida da lista de opções (até 3 parágrafos do fim): deixa parar', () => {
  montar();
  for (const texto of ['Qual caminho você prefere?\n\n- A: refazer a tela\n- B: manter como está', 'Terminei a primeira parte.\n\nPosso seguir assim?\n\nOpção A: refazer.\n\nOpção B: manter.']) {
    const r = E.decidir(ent({ transcript_path: transcript(texto) }));
    assert.equal(r.empurrar, false, texto);
    assert.match(reg().at(-1).motivo, /esperando resposta/);
  }
  // pergunta antiga, quatro parágrafos antes do fim: a sessão já seguiu, pode empurrar
  assert.equal(E.decidir(ent({ transcript_path: transcript('Vale a pena?\n\nVale.\n\nEntão fiz.\n\nPronto, tudo feito.') })).empurrar, true);
});

test('"já está pronto, mas falta..." (resposta com ressalva) não marca o item como concluído', () => {
  for (const t of ['Fiz metade: o parser já está pronto, falta o resto.', 'Isso já foi feito em parte.', 'Já está feito, mas o teste quebra.', 'Ainda não: só o começo já está na main.', 'Já fiz a tela; faltam os testes.']) {
    assert.equal(E.respondeuJaFeito(t), false, t);
  }
  for (const t of ['Isso já está feito, entrou no PR 81.', 'Já foi entregue ontem.', 'Isso já terminou.']) assert.equal(E.respondeuJaFeito(t), true, t);
  montar({ itens: [CONFERIR] });
  assert.equal(E.decidir(ent()).empurrar, true);
  E.decidir(ent({ transcript_path: transcript('Fiz metade: a conferência já está pronta, falta marcar no plano.') }));
  assert.equal(concl().a, undefined);
});

// ---- auditoria: o empurrador segue a MESMA regra de assunto sensível do gerente ----
test('mesma regra do gerente: migração, backup, login, schema e RLS dependem do dono', () => {
  const sensiveis = ['Criar migração da tabela de permissões', 'Rodar a migration 012 no banco de dados', 'Ajustar regra de RLS entre empresas (multi-tenant)',
    'Restaurar o backup de ontem', 'Mudar o login para aceitar e-mail', 'Alterar o schema do Supabase', 'Fix password reset e-mail template'];
  for (const s of sensiveis) assert.equal(E.dependeDoDono(s), true, s);
  assert.equal(E.dependeDoDono('Escrever a ajuda da tela'), false);
  montar({ itens: [...sensiveis, 'Escrever a ajuda da tela'] });
  assert.match(E.decidir(ent()).reason, /Escrever a ajuda da tela/);
  montar({ itens: sensiveis });
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(reg().at(-1).motivo, 'o que resta depende do dono');
});

test('proposta do gerente que mexe no banco ou aponta para banco/migração não é empurrada', () => {
  const l = { pessoas: [], palavras: [] };
  const fontes = (t) => ({ tarefasDia: [t, { titulo: 'Arrumar o rodapé', item: 'x' }], plano: plano([]) });
  assert.equal(E.escolherItem(fontes({ titulo: 'Arrumar a listagem', item: 'x', mexeNoBanco: true }), l).item, 'Arrumar o rodapé');
  assert.equal(E.escolherItem(fontes({ titulo: 'Arrumar a listagem', item: 'x', escopo: ['app/migrations/'] }), l).item, 'Arrumar o rodapé');
  assert.equal(E.escolherItem(fontes({ titulo: 'Arrumar a listagem', item: 'x', mudar: 'trocar a senha padrão' }), l).item, 'Arrumar o rodapé');
  assert.equal(E.escolherItem(fontes({ titulo: 'Arrumar a listagem', item: 'x', mexeNoBanco: false, escopo: ['painel/'] }), l).item, 'Arrumar a listagem');
});

test('proposta que o gerente registrou hoje como "só propôs" não é empurrada', async () => {
  const { registrarDecisao } = await import('../../painel/gerente_auto.mjs');
  montar({ itens: [] });
  const j = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
  j.projetos[0].gerente = true;
  fs.writeFileSync(ARQ, JSON.stringify(j));
  const d = new Date(), hoje = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dir = path.join(T, 'gerente', hoje);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ ok: true, tarefas: [{ titulo: 'Arrumar  a listagem', item: 'x' }, { titulo: 'Arrumar o rodapé', item: 'y' }] }));
  // sem decisão registrada: a primeira proposta é empurrada
  assert.match(E.decidir(ent()).reason, /Arrumar a listagem/);
  // o gerente segurou a primeira ("só propôs"): pula para a seguinte
  registrarDecisao({ projeto: 'a', decisao: 'só propôs', motivo: 'tipo “outro” não é de baixo risco', item: 'Arrumar  a listagem' });
  fs.rmSync(DADOS, { recursive: true, force: true });
  assert.match(E.decidir(ent()).reason, /Arrumar o rodapé/);
  // segurou as duas: o que resta depende do dono
  registrarDecisao({ projeto: 'a', decisao: 'só propôs', motivo: 'x', item: 'Arrumar o rodapé' });
  fs.rmSync(DADOS, { recursive: true, force: true });
  assert.equal(E.decidir(ent()).empurrar, false);
  assert.equal(reg().at(-1).motivo, 'o que resta depende do dono');
  // decisão de outro projeto não vale para este
  assert.equal(E.escolherItem({ tarefasDia: [{ titulo: 'Arrumar o rodapé', item: 'y' }], plano: plano([]) }, { pessoas: [], palavras: [] }, null, new Set()).item, 'Arrumar o rodapé');
  fs.rmSync(path.join(T, 'gerente'), { recursive: true, force: true });
});
