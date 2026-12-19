// Empurrador: gancho de parada (Stop) do Claude Code.
// Quando uma sessão de um projeto tenta parar, confere a fila do projeto. Se houver item que NÃO depende
// do dono, não deixa parar: imprime {"decision":"block","reason":"Continue com o próximo item: ..."}.
// Regras: só age em projeto com "empurrador": true no local/projetos.json; qualquer erro deixa parar
// (sai 0, sem imprimir); nunca grava conteúdo do transcript; só lê os projetos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lerProjetos, ARQ_PROJETOS } from '../painel/projetos.mjs';
import { resumoGerente, lerPlano } from '../painel/gerente.mjs';
import { entregaQueCobre, entregasDoProjeto } from '../painel/pergunta_feita.mjs';
import { achaSensivel, escopoDeBanco, seguradasHoje, itemDecisao } from '../painel/gerente_auto.mjs';
import { tarefasDoProjeto } from '../painel/chat.mjs';
import { lerFontes, lerTrabalhoDoDia } from '../painel/gerente_rodada.mjs';
import { ordensValidas, lerOrdens } from '../painel/ordens.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PASTA_DADOS = () => path.resolve(process.env.EMPURRADOR_DADOS || path.join(RAIZ, 'local', 'empurrador'));
export const LIMITE_MESMO = 3;
export const LIMITE_TOTAL = 8;
export const INTERVALO_MS = 30 * 60 * 1000;
const LER_FIM = 200 * 1024;

const sem = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// O que depende do dono (texto sem acento, minúsculo). Além desta lista, vale a MESMA regra de assunto sensível
// do gerente (achaSensivel, em painel/gerente_auto.mjs): o que o gerente não faz sozinho, o empurrador não manda fazer.
const SENSIVEL = [
  /\b(dinheiro|pagament|pagar|compra|comprar|assinatura|cobranca|cartao)/,
  /\b(servidor|producao|deploy|subida|easypanel|vps)/,
  /\bdados? reais?\b|\bcliente real\b|\bdados? de clientes?\b/,
  /\b(senha|chave|segredo|token)/, /\.env\b/, /\blgpd\b/,
  /\b(apagar|excluir|deletar)/,
];

/** Lista configurável em local/projetos.json: { "empurrador": { "pessoas": [], "palavras": [] } }. */
export function lerListas(arq = ARQ_PROJETOS) {
  try {
    const j = JSON.parse(fs.readFileSync(arq, 'utf8').replace(/^\uFEFF/, ''));
    const e = j && typeof j.empurrador === 'object' && j.empurrador ? j.empurrador : {};
    const l = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => sem(x.trim())) : []);
    return { pessoas: l(e.pessoas), palavras: l(e.palavras) };
  } catch { return { pessoas: [], palavras: [] }; }
}

export function dependeDoDono(texto, listas = { pessoas: [], palavras: [] }) {
  const t = sem(texto);
  if (SENSIVEL.some((r) => r.test(t))) return true;
  if (achaSensivel(texto)) return true;
  if (listas.palavras.some((p) => t.includes(p))) return true;
  return listas.pessoas.some((p) => new RegExp(`(^|[^a-z0-9])${esc(p)}($|[^a-z0-9])`).test(t));
}

/** Há uma ordem do dono (chat) valendo para o projeto? Enquanto houver, o projeto conta como "empurrador": true. */
export const ordemValida = (apelido, agora = Date.now(), ordens) => {
  try { return ordensValidas(apelido, new Date(agora), ordens ?? lerOrdens()).length > 0; } catch { return false; }
};
/** O dono pediu para parar (chat: "pare")? Existe local/empurrador/PAUSAR-<apelido>. */
export const empurradorPausado = (apelido, pasta = PASTA_DADOS()) => /^[a-z0-9][a-z0-9-]{0,30}$/.test(apelido || '') && fs.existsSync(path.join(pasta, `PAUSAR-${apelido}`));

const norm = (p) => path.win32.normalize(String(p)).replace(/[\\/]+$/, '').toLowerCase();

/** O projeto cuja pasta contém o cwd (inclui <pasta>/.trabalho/...). */
export function acharProjeto(cwd, lista) {
  if (typeof cwd !== 'string' || !cwd) return null;
  const c = norm(cwd);
  let melhor = null;
  for (const p of lista) {
    const r = norm(p.pasta);
    if ((c === r || c.startsWith(r + '\\')) && (!melhor || r.length > norm(melhor.pasta).length)) melhor = p;
  }
  return melhor;
}

/** Próximo item que não depende do dono. { item } | { motivo: 'fila vazia' | 'so dono' }.
    seguradas: títulos (itemDecisao) das propostas que o gerente registrou hoje como "só propôs"; essas esperam o dono. */
export function escolherItem({ tarefasDia = [], plano = '', controle = '' }, listas, pular = null, seguradas = null) {
  const r = resumoGerente({ plano, controle });
  const emAndamento = r.trabalhando.map((t) => sem(t));
  const jaFazendo = (txt) => { const k = sem(txt).slice(0, 40); return !!k && emAndamento.some((t) => t.includes(k)); };
  const candidatos = [];
  for (const t of tarefasDia) {
    if (!t || t.estado || !(t.titulo || t.item)) continue;
    // Proposta do gerente: depende do dono se ele a segurou hoje, se mexe no banco ou se o escopo aponta para banco.
    const dono = !!seguradas?.has(itemDecisao(t.titulo)) || t.mexeNoBanco === true || escopoDeBanco(t.escopo);
    candidatos.push({ texto: String(t.titulo || t.item), completo: `${t.titulo || ''} ${t.item || ''} ${t.mudar || ''} ${[].concat(t.escopo || []).join(' ')}`, dono });
  }
  for (const p of r.pendentes) if (!p.depende) candidatos.push({ texto: p.texto, completo: p.texto });
  if (!candidatos.length) return { motivo: 'fila vazia' };
  let feitos = 0;
  for (const c of candidatos) {
    if (c.dono || dependeDoDono(c.completo, listas) || jaFazendo(c.texto)) continue;
    if (pular && pular(c)) { feitos++; continue; }
    return { item: c.texto.replace(/\s+/g, ' ').trim() };
  }
  return { motivo: feitos === candidatos.length ? 'fila vazia' : 'so dono' };
}

// ---- Item já feito: não empurra de novo ----
export const VALIDADE_CONCLUIDO_MS = 3 * 24 * 3600 * 1000;
const chaveItem = (item) => sem(item).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);
const arqConcluidos = (pasta) => path.join(pasta, 'concluidos.json');
function lerConcluidos(pasta) { try { return JSON.parse(fs.readFileSync(arqConcluidos(pasta), 'utf8')) || {}; } catch { return {}; } }
/** Registro do PRÓPRIO empurrador (local/empurrador/concluidos.json); nunca escreve no projeto. */
export function marcarConcluido(apelido, item, motivo, { pasta = PASTA_DADOS(), agora = Date.now() } = {}) {
  try {
    const todos = lerConcluidos(pasta);
    const meus = todos[apelido] && typeof todos[apelido] === 'object' ? todos[apelido] : {};
    for (const [k, v] of Object.entries(meus)) if (agora - Date.parse(v?.quando) > VALIDADE_CONCLUIDO_MS) delete meus[k];
    meus[chaveItem(item)] = { quando: new Date(agora).toISOString(), motivo: String(motivo).slice(0, 80) };
    todos[apelido] = meus;
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(arqConcluidos(pasta), JSON.stringify(todos, null, 1));
  } catch { /* nunca falha */ }
}
export function jaConcluido(apelido, item, { pasta = PASTA_DADOS(), agora = Date.now() } = {}) {
  const v = lerConcluidos(pasta)?.[apelido]?.[chaveItem(item)];
  return !!v && agora - Date.parse(v.quando) <= VALIDADE_CONCLUIDO_MS;
}
/** A sessão disse que o item já está feito? Resposta com ressalva ("já está pronto, mas falta...", "fiz metade",
    "ainda não", "em parte") NÃO conta: marcar concluído sem estar pronto esconderia o item por 3 dias. */
const RESSALVA = /\b(faltam?|faltando|faltou|mas|metade|ainda nao|parte)\b/;
export const respondeuJaFeito = (t) => { const s = sem(t); return !RESSALVA.test(s) && /\bja\s+(esta|foi|estava|ficou|entrou|terminou|acabou|concluiu|fiz)\b|\bisso\s+ja\s+(terminou|acabou)\b/.test(s); };
/** Por que o item já está feito (texto) ou ''. f: { apelido, pasta, agora, planoFeitos, fila, entregas } */
export function motivoFeito(c, f) {
  if (jaConcluido(f.apelido, c.texto, f)) return 'já marcado como concluído';
  if (/\bFeit[oa]\./.test(c.completo)) return '"Feito." no plano';
  if (entregaQueCobre(c.texto, f.planoFeitos || [])) return '"Feito." no plano';
  if (entregaQueCobre(c.texto, (f.fila || []).filter((t) => t.status === 'concluída').map((t) => ({ titulo: t.descricao })))) return 'concluído na fila';
  if (!achaSensivel(c.completo) && entregaQueCobre(c.texto, f.entregas || [], f.agora - 24 * 3600 * 1000)) return 'entrega já juntada';
  return '';
}

/** Última mensagem do assistente termina com pergunta? Lê só o fim do transcript. Olha os 3 últimos parágrafos:
    depois da pergunta costuma vir a lista de opções ("- A: ...", "- B: ..."), e a sessão continua esperando o dono. */
export const terminaComPergunta = (arq) => ultimaMensagem(arq).split(/\n\s*\n/).filter((p) => p.trim()).slice(-3).some((p) => p.includes('?'));
export function ultimaMensagem(arq) {
  try {
    if (!arq) return "";
    const fd = fs.openSync(arq, 'r');
    let texto;
    try {
      const tam = fs.fstatSync(fd).size;
      const n = Math.min(tam, LER_FIM);
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, tam - n);
      texto = buf.toString('utf8');
    } finally { fs.closeSync(fd); }
    const linhas = texto.split('\n');
    for (let i = linhas.length - 1; i >= 0; i--) {
      let e; try { e = JSON.parse(linhas[i]); } catch { continue; }
      if (e?.type !== 'assistant') continue;
      const c = e.message?.content;
      const partes = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text) : [];
      const t = partes.join('\n').trim();
      if (!t) continue;
      return t;
    }
  } catch { /* sem texto */ }
  return '';
}

/** Anti-laço. Devolve { ok, estado }: ok=false quando estourou. Não grava. */
export function contarEmpurrao(estado, item, agora = Date.now()) {
  let e = estado && typeof estado === 'object' ? { ...estado } : {};
  if (!e.ultimo || agora - e.ultimo > INTERVALO_MS) e = { total: 0, mesmo: 0, item: null };
  const mesmo = e.item === item ? (e.mesmo || 0) + 1 : 1;
  const total = (e.total || 0) + 1;
  if (mesmo > LIMITE_MESMO || total > LIMITE_TOTAL) return { ok: false, estado: e };
  return { ok: true, estado: { ultimo: agora, total, mesmo, item } };
}

export const textoEmpurrao = (item) =>
  `Continue com o próximo item: ${item}. (Empurrador do PainelRobô: só pare quando a fila acabar, quando o próximo item depender do dono, ou se travar de verdade — nesse caso escreva a pergunta em local/PERGUNTAS.md com a sua sugestão e siga para o item seguinte.)`;

function registro(linha, pasta) {
  try {
    fs.mkdirSync(pasta, { recursive: true });
    fs.appendFileSync(path.join(pasta, 'empurroes.jsonl'), JSON.stringify(linha) + '\n');
  } catch { /* nunca falha */ }
}

/** Sessão que o próprio PainelRobô abriu: o gerente e o chat (PAINELROBO_SEM_EMPURRAO=1, em painel/gerente_rodada.mjs)
    e o trabalhador da fila (AUTOPILOTO=1, em robo/empurrar_claude.mjs). Essas têm uma tarefa só: nunca são empurradas. */
export const sessaoDoPainel = (amb = process.env) => amb?.PAINELROBO_SEM_EMPURRAO === '1' || amb?.AUTOPILOTO === '1';

/** Decide. Devolve { empurrar: boolean, reason?: string }. Grava registro e estado. */
export function decidir(entrada, { agora = Date.now(), pasta = PASTA_DADOS(), arqProjetos = ARQ_PROJETOS, ambiente = process.env } = {}) {
  let projeto = null, sessao = '', item = '';
  if (sessaoDoPainel(ambiente)) return { empurrar: false };
  const fim = (empurrar, motivo, extra = {}) => {
    if (projeto) registro({ quando: new Date(agora).toISOString(), projeto: projeto.apelido, sessao: sessao.slice(0, 8), decisao: empurrar ? 'empurrou' : 'deixou', motivo, item: item.slice(0, 120) }, pasta);
    return { empurrar, ...extra };
  };
  try {
    sessao = String(entrada?.session_id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
    projeto = acharProjeto(entrada?.cwd, lerProjetos().lista);
    if (!projeto) return { empurrar: false };
    if (!projeto.empurrador && !ordemValida(projeto.apelido, agora)) { projeto = null; return { empurrar: false }; }
    if (empurradorPausado(projeto.apelido, pasta)) return fim(false, 'o dono mandou parar (chat)');
    const arqEstado = sessao ? path.join(pasta, 'sessoes', `${sessao}.json`) : null;
    const lerEstado = () => { try { return JSON.parse(fs.readFileSync(arqEstado, 'utf8')); } catch { return null; } };
    const zerar = () => { if (arqEstado) { try { fs.unlinkSync(arqEstado); } catch { /* ok */ } } };
    if (terminaComPergunta(entrada?.transcript_path)) { zerar(); return fim(false, 'a sessão está esperando resposta'); }
    const fontes = lerFontes(projeto);
    const dia = projeto.gerente ? lerTrabalhoDoDia(projeto.apelido) : null;
    // A sessão respondeu que o item empurrado antes já está feito: aceita, marca e não repete.
    const antes = lerEstado()?.item;
    if (antes && respondeuJaFeito(ultimaMensagem(entrada?.transcript_path).slice(0, 600))) marcarConcluido(projeto.apelido, antes, 'a sessão disse que já estava feito', { pasta, agora });
    const planoFeitos = lerPlano(fontes.plano).fases.flatMap((f) => f.itens).filter((i) => i.feito).map((i) => ({ titulo: i.texto }));
    let fila = []; try { fila = tarefasDoProjeto(projeto, process.env.EMPURRADOR_FILA ? { dados: process.env.EMPURRADOR_FILA } : undefined); } catch { /* sem fila */ }
    let entregas = null;
    const pular = (c) => {
      if (entregas === null) { try { entregas = process.env.EMPURRADOR_ENTREGAS ? JSON.parse(process.env.EMPURRADOR_ENTREGAS) : entregasDoProjeto(projeto.pasta, agora - 24 * 3600 * 1000); } catch { entregas = []; } }
      const m = motivoFeito(c, { apelido: projeto.apelido, pasta, agora, planoFeitos, fila, entregas });
      if (m) marcarConcluido(projeto.apelido, c.texto, m, { pasta, agora });
      return !!m;
    };
    let seguradas = null; try { if (dia) seguradas = seguradasHoje(projeto.apelido, { agora: new Date(agora) }); } catch { /* sem registro */ }
    const r = escolherItem({ tarefasDia: dia?.tarefas || [], plano: fontes.plano, controle: fontes.controle }, lerListas(arqProjetos), pular, seguradas);
    if (!r.item) { zerar(); return fim(false, r.motivo === 'so dono' ? 'o que resta depende do dono' : 'a fila acabou'); }
    item = r.item;
    if (!arqEstado) return fim(false, 'sem identificador de sessão');
    const c = contarEmpurrao(lerEstado(), item, agora);
    if (!c.ok) return fim(false, 'limite');
    fs.mkdirSync(path.dirname(arqEstado), { recursive: true });
    fs.writeFileSync(arqEstado, JSON.stringify(c.estado));
    return fim(true, 'há item na fila que não depende do dono', { reason: textoEmpurrao(item) });
  } catch (e) { if (process.env.DEBUG_EMP) console.error(e); return { empurrar: false }; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const r = decidir(JSON.parse(fs.readFileSync(0, 'utf8')));
    if (r.empurrar) process.stdout.write(JSON.stringify({ decision: 'block', reason: r.reason }));
  } catch { /* deixa parar */ }
  process.exitCode = 0;
}
