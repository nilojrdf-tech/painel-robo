// Gancho do Claude Code: registra UMA linha por evento em <pasta>/eventos.jsonl.
// Regras: nunca grava conteúdo de arquivo, prompt, segredo nem comando completo;
// nunca escreve no stdout; sempre sai com código 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Onde gravar: variável ATIVIDADE_DIR; senão local/atividade na raiz do PainelRobô (fora do git).
// Raiz dos projetos (para dar nome ao projeto de cada evento): ATIVIDADE_RAIZ; senão a pasta que contém o PainelRobô.
const RAIZ_PAINEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA_PADRAO = process.env.ATIVIDADE_DIR || path.join(RAIZ_PAINEL, 'local', 'atividade');
const RAIZ_PADRAO = process.env.ATIVIDADE_RAIZ || path.dirname(RAIZ_PAINEL);
const DIAS_GUARDAR = 30;
const ROTULO_SEGURO = /^[A-Za-z0-9._\/-]{1,100}$/;
const LOG_ANTIGO = /^eventos-(\d{4}-\d{2}-\d{2})\.jsonl$/;

const corta = (s, n) => (typeof s === 'string' ? s.replace(/[\r\n\t]+/g, ' ').trim().slice(0, n) : null);
const diaLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Nome de branch só passa se parecer nome de branch (sem URL, @, =, :, nem cara de token).
function rotulo(s) {
  if (typeof s !== 'string') return null;
  s = s.replace(/^['"]|['"]$/g, '');
  if (s.includes(':')) s = s.split(':').pop(); // refspec HEAD:main -> main
  if (!ROTULO_SEGURO.test(s) || s.startsWith('-')) return null;
  if (/[A-Za-z0-9]{32,}/.test(s) || /^(gh[pousr]_|github_pat_|sk-|xox)/i.test(s)) return null;
  return s;
}

// Recebe o texto de um comando (Bash/PowerShell) e devolve SÓ um resumo seguro.
export function resumirComando(cmd) {
  if (typeof cmd !== 'string') return 'bash';
  const achados = [];
  for (const trecho of cmd.split(/&&|\|\||[;|\n]/)) {
    let t = trecho.trim().split(/\s+/).filter(Boolean);
    while (t.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) t.shift(); // VAR=x cmd
    if (!t.length) continue;
    const prog = path.basename(t[0].replace(/^['"&]+|['"]+$/g, '')).toLowerCase().replace(/\.exe$/, '');
    if (prog === 'git') {
      let i = 1;
      while (i < t.length && t[i].startsWith('-')) i += (t[i] === '-C' || t[i] === '-c') ? 2 : 1;
      const sub = (t[i] || '').toLowerCase();
      const args = t.slice(i + 1);
      const pos = args.filter((a) => !a.startsWith('-'));
      if (sub === 'push') {
        const b = rotulo(pos[1]); // pos[0] é o remoto (pode ser URL com token: nunca gravado)
        achados.push(b ? `git push ${b}` : 'git push');
      } else if (sub === 'merge') {
        const b = rotulo(pos[0]);
        achados.push(b ? `git merge ${b}` : 'git merge');
      } else if (sub === 'checkout' || sub === 'switch') {
        const iB = args.findIndex((a) => a === '-b' || a === '-B' || a === '-c' || a === '-C');
        const b = rotulo(iB >= 0 ? args[iB + 1] : pos[0]);
        achados.push(b ? `git ${sub} ${b}` : `git ${sub}`);
      } else if (sub === 'reset' && args.includes('--hard')) {
        achados.push('git reset --hard');
      } else if (sub === 'commit' || sub === 'clean') {
        achados.push(`git ${sub}`);
      }
    } else if (prog === 'gh' && (t[1] || '').toLowerCase() === 'pr') {
      const acao = (t[2] || '').toLowerCase();
      if (acao === 'create') {
        const iH = t.findIndex((a) => a === '--head' || a === '-H');
        const b = iH >= 0 ? rotulo(t[iH + 1]) : null;
        achados.push(b ? `gh pr create ${b}` : 'gh pr create');
      } else if (acao === 'merge') {
        const n = /^\d{1,7}$/.test(t[3] || '') ? ` #${t[3]}` : '';
        achados.push(`gh pr merge${n}`);
      }
    }
  }
  return achados.length ? achados.join(' + ') : 'bash';
}

// Projeto = primeiro nível abaixo da raiz dos projetos, senão o nome da pasta.
export function nomeProjeto(cwd, raiz = RAIZ_PADRAO) {
  if (typeof cwd !== 'string' || !cwd) return null;
  const c = path.win32.normalize(cwd).replace(/[\\/]+$/, '');
  const r = path.win32.normalize(raiz).replace(/[\\/]+$/, '');
  if (c.toLowerCase().startsWith(r.toLowerCase() + '\\')) return c.slice(r.length + 1).split('\\')[0];
  if (/\\Claude-Data\\/i.test(c)) return 'sessao-claude';
  return path.win32.basename(c) || c;
}

// Destino de um envio ou junção (git push/merge, gh pr create/merge): a pasta do "git -C <pasta>" ou do
// "cd <pasta> &&" anterior (relativa à pasta da sessão), e o "-R dono/repo" do gh. Serve para o painel saber
// de QUAL projeto é o envio, mesmo quando a sessão roda em outra pasta. Nunca grava URL nem token.
export function destinoComando(cmd, cwd) {
  if (typeof cmd !== 'string') return null;
  let dir = null;
  const abs = (d) => { try { d = d.replace(/^['"]|['"]$/g, ''); return typeof cwd === 'string' && !path.win32.isAbsolute(d) && !/^\//.test(d) ? path.win32.resolve(cwd, d) : d; } catch { return null; } };
  for (const trecho of cmd.split(/&&|\|\||[;|\n]/)) {
    const bruto = trecho.trim();
    const t = bruto.match(/"[^"]*"|'[^']*'|\S+/g) || [];
    while (t.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) t.shift();
    if (!t.length) continue;
    const prog = path.basename(t[0].replace(/^['"&]+|['"]+$/g, '')).toLowerCase().replace(/\.exe$/, '');
    if ((prog === 'cd' || prog === 'set-location' || prog === 'pushd') && t[1]) { dir = abs(t[1]); continue; }
    if (prog === 'git') {
      let i = 1, pastaC = null;
      while (i < t.length && t[i].startsWith('-')) { if (t[i] === '-C') pastaC = abs(t[i + 1] || ''); i += (t[i] === '-C' || t[i] === '-c') ? 2 : 1; }
      const sub = (t[i] || '').toLowerCase();
      if (sub === 'push' || sub === 'merge') return { alvo: pastaC || dir || cwd || null, alvoRepo: null };
    }
    if (prog === 'gh' && (t[1] || '').toLowerCase() === 'pr' && /^(create|merge)$/i.test(t[2] || '')) {
      const iR = t.findIndex((a) => a === '-R' || a === '--repo');
      const repo = iR >= 0 ? (t[iR + 1] || '').replace(/^['"]|['"]$/g, '') : null;
      return { alvo: dir || cwd || null, alvoRepo: repo && /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : null };
    }
  }
  return null;
}

// Transforma o JSON do gancho em uma linha de registro (sem nada sensível).
export function montarLinha(e, agora = new Date(), raiz = RAIZ_PADRAO) {
  const ev = e.hook_event_name;
  const ti = e.tool_input && typeof e.tool_input === 'object' ? e.tool_input : {};
  const ferramenta = typeof e.tool_name === 'string' ? e.tool_name : null;
  let descricao = null;
  let destino = null;
  if (ev === 'SessionStart') descricao = corta(e.source, 20);
  else if (ev === 'SessionEnd') descricao = corta(e.reason, 30);
  else if (ev === 'Notification') descricao = corta(e.notification_type, 40);
  else if (ev === 'PermissionRequest') descricao = ferramenta;
  else if (ev === 'PreToolUse' || ev === 'PostToolUse' || ev === 'PostToolUseFailure') {
    if (ferramenta === 'Bash' || ferramenta === 'PowerShell') {
      descricao = resumirComando(ti.command);
      if (/(^| \+ )(git push|git merge|gh pr create|gh pr merge)\b/.test(descricao)) destino = destinoComando(ti.command, e.cwd);
    }
    else if (ferramenta === 'Agent' || ferramenta === 'Task') descricao = corta(ti.description, 80);
  }
  return {
    hora: agora.toISOString(),
    evento: corta(ev, 40),
    session_id: corta(e.session_id, 80),
    agent_id: corta(e.agent_id, 80),
    agent_type: corta(e.agent_type || ((ferramenta === 'Agent' || ferramenta === 'Task') ? ti.subagent_type : null), 60),
    ferramenta,
    id_uso: corta(e.tool_use_id, 80),
    pasta: typeof e.cwd === 'string' ? e.cwd : null,
    projeto: nomeProjeto(e.cwd, raiz),
    descricao,
    ...(destino ? { alvo: destino.alvo, alvoRepo: destino.alvoRepo } : {}),
  };
}

// Rotação: no 1º evento de um dia novo, eventos.jsonl vira eventos-AAAA-MM-DD.jsonl
// e somem os eventos-AAAA-MM-DD.jsonl com mais de 30 dias. Só mexe na própria pasta,
// só em nomes desse formato e só se a pasta se chamar atividade* ou _atividade*.
export function rotacionar(pasta, agora = new Date(), dias = DIAS_GUARDAR) {
  const atual = path.join(pasta, 'eventos.jsonl');
  let st;
  try { st = fs.statSync(atual); } catch { return; }
  const diaArq = diaLocal(st.mtime);
  if (diaArq === diaLocal(agora)) return;
  try {
    const destino = path.join(pasta, `eventos-${diaArq}.jsonl`);
    if (fs.existsSync(destino)) { fs.appendFileSync(destino, fs.readFileSync(atual)); fs.unlinkSync(atual); }
    else fs.renameSync(atual, destino);
  } catch { /* outro processo já rodou */ }
  if (!/^_?atividade/.test(path.basename(pasta).toLowerCase())) return;
  const limite = new Date(agora); limite.setDate(limite.getDate() - dias);
  const corte = diaLocal(limite);
  for (const nome of fs.readdirSync(pasta)) {
    const m = LOG_ANTIGO.exec(nome);
    if (m && m[1] < corte) { try { fs.unlinkSync(path.join(pasta, nome)); } catch { /* ignora */ } }
  }
}

export function registrar(textoJson, pasta = PASTA_PADRAO, agora = new Date()) {
  try {
    const e = JSON.parse(textoJson);
    if (!e || typeof e !== 'object' || !e.hook_event_name) return false;
    fs.mkdirSync(pasta, { recursive: true });
    rotacionar(pasta, agora);
    fs.appendFileSync(path.join(pasta, 'eventos.jsonl'), JSON.stringify(montarLinha(e, agora)) + '\n');
    return true;
  } catch { return false; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { registrar(fs.readFileSync(0, 'utf8'), PASTA_PADRAO); } catch { /* nunca falha */ }
  process.exitCode = 0;
}
