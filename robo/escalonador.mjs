// Escalonador por precedência e área (estilo PERT/CPM), compartilhado pelo robô e pelo painel.
// O robô usa para DECIDIR a próxima tarefa; o painel usa para MOSTRAR o motivo de cada estado.
// Só lê arquivos e roda comandos git de leitura; quem grava a fila é marcar(), chamado só pelo robô.
//
// Formato de cada linha da fila:
//   - [ ] T1 | CRITICA | Area: banco | Depende: nenhuma | Pasta: meu_projeto | descrição
//   Com "projetos" no config.json: "Projeto: <nome> | Pasta: <tarefa>" = <trabalho do projeto>/<tarefa>.
//   Opcionais: "Permite: <arquivo>" (exceção à regra de não mexer em docs/painel),
//              "Entrega: direto" (conclui como [x] em vez de [~]) e "(diagnóstico)" na descrição.
// Estados: [ ] pendente | [~] commit feito, aguardando você/CI/merge | [!] travou | [x] concluída.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { comTrava } from "./trava.mjs";
import { lerEscopo } from "./escopo.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG } from "./config.mjs";
import { PASTA_CODIGO, PASTA_DADOS } from "./caminhos.mjs";

export { CONFIG };

export const RAIZ_ROBO = PASTA_CODIGO;                                  // pasta do código
export { PASTA_DADOS };                                                 // fila, estado, diário etc.
export const BASE_PASTAS = CONFIG.pastaBase;                            // onde ficam as pastas da fila
export const FILA_PADRAO = path.join(PASTA_DADOS, "FILA_ATUAL.md");
export const PASTA_ESTADO = path.join(PASTA_DADOS, "estado");
export const ARQ_STATUS = path.join(PASTA_ESTADO, "robo_status.json");
export const ARQ_VIGIA = path.join(PASTA_ESTADO, "vigia.jsonl");
export const ARQ_PAUSAR = path.join(PASTA_DADOS, "PAUSAR");
export const ARQ_AUTOMATICO = path.join(PASTA_ESTADO, "automatico.json"); // estado do modo automático
export const ARQ_LOG = path.join(PASTA_ESTADO, "robo.log");               // saída das execuções automáticas
export const PASTA_DIARIO = path.join(PASTA_DADOS, "diario");
export const PASTA_PROGRESSO = CONFIG.pastaProgresso;                   // null = não grava progresso
export const PESO = { CRITICA: 0, ALTA: 1, MEDIA: 2, NORMAL: 3, BAIXA: 4 };
export const ROTULO_STATUS = { " ": "pendente", "~": "aguardando você", "!": "travou", x: "concluída" };

/**
 * Grava o arquivo inteiro de uma vez: escreve num temporário ao lado e troca pelo nome final (rename).
 * Quem lê (a tela, o painel, outra rodada) nunca pega o arquivo pela metade, e uma queda no meio da
 * gravação não deixa a fila ou o estado cortado. É só atomicidade: NÃO é trava entre processos.
 * Quem lê, muda e grava a fila usa comTrava (robo/trava.mjs) em volta de tudo isso.
 */
export function gravarAtomico(arq, conteudo) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  let alvo = arq;
  try { alvo = fs.realpathSync(arq); } catch { /* ainda não existe */ } // atalho (symlink): troca o arquivo de verdade, não o atalho
  const tmp = `${alvo}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, conteudo);
  for (let tentativa = 1; ; tentativa++) {
    try { fs.renameSync(tmp, alvo); return; }
    catch (e) {
      // Windows: antivírus ou editor segurando o arquivo por um instante. Espera um pouco e tenta de novo.
      if (tentativa < 6 && ["EPERM", "EBUSY", "EACCES"].includes(e.code)) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40); continue; }
      fs.rmSync(tmp, { force: true });
      throw e;
    }
  }
}

const RE_LINHA = /^(\s*- \[)([ x~!])(\]\s*)(.*)$/i;
// Só estes nomes são campos da fila. Qualquer outro pedaço "Palavra: ..." (ex.: "Plano: marcar...") é descrição.
export const CAMPOS_FILA = ["Area", "Depende", "Projeto", "Pasta", "Permite", "Escopo", "MaxArquivos", "Merge", "Entrega"];
// O ID vira nome de arquivo (diário, progresso) e vai para a tela e para o prompt: só letras, números, "_", "." e "-".
export const RE_ID_TAREFA = /^[\w.-]{1,40}$/;
const RE_CAMPO = new RegExp(`^(${CAMPOS_FILA.join("|")}):`, "i");

/** Lê a fila. Devolve { linhas, tarefas }; cada tarefa traz índice da linha e motivo/nota anotados abaixo. */
export function lerFila(caminho = FILA_PADRAO) {
  const linhas = fs.readFileSync(caminho, "utf8").split(/\r?\n/);
  const tarefas = [];
  linhas.forEach((texto, indice) => {
    const m = texto.match(RE_LINHA);
    if (!m) {
      const anot = texto.match(/^\s+- (MOTIVO|NOTA|AJUSTE):\s*(.+)$/);
      if (anot && tarefas.length) tarefas[tarefas.length - 1].anotacoes.push({ tipo: anot[1], texto: anot[2] });
      return;
    }
    const partes = m[4].split("|").map((s) => s.trim());
    // Campo = pedaço (depois do ID e da prioridade) que começa com um nome conhecido; vale a primeira vez de
    // cada nome. O resto, inclusive um nome repetido ou "Palavra:" desconhecida, é texto da descrição.
    const campos = {}, textoDescricao = [];
    partes.forEach((p, i) => {
      if (i < 2) return;
      const nome = RE_CAMPO.exec(p)?.[1].toLowerCase();
      if (nome && !(nome in campos)) campos[nome] = p.slice(nome.length + 1).trim();
      else textoDescricao.push(p);
    });
    const campo = (nome) => campos[nome.toLowerCase()] || "";
    const depende = campo("Depende");
    let escopo = [], erroEscopo = null;
    try { escopo = lerEscopo(campo("Escopo")); } catch (e) { erroEscopo = e.message; }
    const maxArq = Number(campo("MaxArquivos"));
    tarefas.push({
      indice,
      id: partes[0],
      status: m[2].toLowerCase(),
      prioridade: (partes[1] || "NORMAL").toUpperCase(),
      area: campo("Area").toLowerCase() || "geral",
      depende: !depende || /^nenhuma$/i.test(depende) ? [] : depende.split(/[,\s]+/).filter(Boolean),
      projeto: campo("Projeto"),
      pasta: campo("Pasta"),
      permite: campo("Permite"),
      escopo, erroEscopo,
      erroId: RE_ID_TAREFA.test(partes[0]) ? null : `ID de tarefa inválido: "${partes[0].slice(0, 60)}" (use só letras, números, "_", "." e "-", até 40 caracteres)`,
      maxArquivos: Number.isInteger(maxArq) && maxArq > 0 ? maxArq : null,
      merge: campo("Merge").replace(/[^\w./-]/g, "") || null, // "Merge: main" = a tarefa é trazer a main (conflito é o trabalho)
      entregaDireta: /^direto$/i.test(campo("Entrega")),
      descricao: textoDescricao.join(" | "),
      diagnostico: /\(diagn[oó]stico\)/i.test(m[4]),
      anotacoes: [],
    });
  });
  for (const t of tarefas) t.devolvida = t.status === " " && t.anotacoes.some((a) => a.tipo === "AJUSTE");
  return { linhas, tarefas };
}

/** Tolerância da tarefa: a da prioridade, com o MaxArquivos da fila por cima. */
export function toleranciaDe(t) {
  const base = CONFIG.tolerancias[t.prioridade] || CONFIG.tolerancias.NORMAL;
  return { ...base, ...(t.maxArquivos ? { maxArquivos: t.maxArquivos } : {}) };
}

/** Grava o novo estado de uma tarefa (e uma anotação abaixo dela). Só o robô chama. */
export function marcar(caminho, tarefa, status, anotacao) {
  return comTrava(caminho, () => marcarSemTrava(caminho, tarefa, status, anotacao));
}
function marcarSemTrava(caminho, tarefa, status, anotacao) {
  // Acha a tarefa pelo ID na fila de AGORA: a fila pode ter mudado (tela, edição à mão) desde que foi lida.
  const { linhas, tarefas } = lerFila(caminho);
  const atual = tarefas.find((x) => x.id === tarefa.id);
  if (!atual) throw new Error(`tarefa ${tarefa.id} não está mais na fila`);
  const i = atual.indice;
  linhas[i] = linhas[i].replace(RE_LINHA, `$1${status}$3$4`);
  if (anotacao) linhas.splice(i + 1, 0, `  - ${status === "!" ? "MOTIVO" : "NOTA"}: ${anotacao}`);
  gravarAtomico(caminho, linhas.join("\n"));
}

/* ---------- comandos da fila (usados pela tela do robô) ----------
   Cada um valida tudo, relê a fila na hora e grava de uma vez. Erros viram mensagem para a tela. */
export const PRIORIDADES = Object.keys(PESO);
const RE_AREA = /^[a-z0-9][a-z0-9_-]{0,29}$/;
const RE_PERMITE = /^[\w./-]{1,120}$/;

/** Bloco de uma tarefa: a linha dela e as anotações logo abaixo. */
function blocoDe(linhas, indice) {
  let fim = indice + 1;
  while (fim < linhas.length && /^\s+- (MOTIVO|NOTA|AJUSTE):/.test(linhas[fim])) fim++;
  return [indice, fim];
}

/** Pastas que podem receber tarefa: subpastas da pasta base que são checkout git. */
export function pastasDisponiveis() {
  const projetos = Object.entries(CONFIG.projetos || {});
  if (projetos.length) {
    const r = [];
    for (const [nome, p] of projetos) {
      let ds = [];
      try { ds = fs.readdirSync(p.trabalho, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch {}
      for (const n of ds) if (/^[\w.-]+$/.test(n) && !n.startsWith(".") && fs.existsSync(path.join(p.trabalho, n, ".git"))) r.push(`${nome}/${n}`);
    }
    return r.sort();
  }
  let nomes = [];
  try { nomes = fs.readdirSync(BASE_PASTAS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch {}
  return nomes.filter((n) => /^[\w.-]+$/.test(n) && !n.startsWith(".") && fs.existsSync(path.join(BASE_PASTAS, n, ".git"))).sort();
}

/* Pastas de trabalho de um projeto do gerente (pasta do projeto em local/projetos.json): as pastas da fila
   cujo "trabalho" fica dentro da pasta do projeto, no formato "Projeto/pasta". */
const normalCaminho = (s) => String(s || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
export function nomesDoProjeto(pj) {
  return Object.entries(CONFIG.projetos || {}).filter(([, p]) => normalCaminho(p.trabalho).startsWith(normalCaminho(pj.pasta) + "/")).map(([n]) => n);
}
export function pastasDoProjeto(pj) {
  const nomes = nomesDoProjeto(pj);
  return pastasDisponiveis().filter((x) => nomes.includes(x.split("/")[0]));
}
/** Caminho completo de uma pasta "Projeto/pasta" da fila (ou null). */
export function caminhoDaPasta(pasta) {
  const [nome, resto] = String(pasta).split("/");
  const p = Object.hasOwn(CONFIG.projetos || {}, nome) ? CONFIG.projetos[nome] : null; // hasOwn: "constructor" e "__proto__" não são projetos
  return p && resto ? path.join(p.trabalho, resto) : null;
}

/** Próximo ID livre (T1, T2...). */
export function proximoId(tarefas) {
  const n = tarefas.map((t) => Number(/^T(\d+)$/i.exec(t.id)?.[1] || 0));
  return `T${Math.max(0, ...n) + 1}`;
}

/** Acrescenta uma tarefa pendente no fim da fila. Devolve o ID criado. */
export function adicionarTarefa(caminho, dados) {
  // Ler a fila, escolher o ID e gravar é uma operação só, protegida entre processos (senão dois criam o mesmo ID ou um apaga a tarefa do outro).
  return comTrava(caminho, () => adicionarSemTrava(caminho, dados));
}
function adicionarSemTrava(caminho, { prioridade, area, depende = [], pasta, descricao, permite = "", escopo = "", maxArquivos = "" }) {
  const { linhas, tarefas } = lerFila(caminho);
  prioridade = String(prioridade || "").toUpperCase();
  area = String(area || "").trim().toLowerCase();
  descricao = String(descricao || "").replace(/\s+/g, " ").trim();
  permite = String(permite || "").trim();
  const ids = new Set(tarefas.map((t) => t.id));
  depende = [...new Set((Array.isArray(depende) ? depende : [depende]).map(String).filter(Boolean))];
  if (!PRIORIDADES.includes(prioridade)) throw new Error("prioridade inválida");
  if (!RE_AREA.test(area)) throw new Error("área: use letras minúsculas, números, - ou _ (até 30)");
  if (!pastasDisponiveis().includes(pasta)) throw new Error("pasta inválida");
  let projeto = "";
  if (pasta.includes("/")) [projeto, pasta] = pasta.split("/");
  if (descricao.length < 10 || descricao.length > 800) throw new Error("descrição: de 10 a 800 caracteres");
  if (/[|]/.test(descricao)) throw new Error('a descrição não pode ter o caractere "|"');
  if (RE_CAMPO.test(descricao)) throw new Error(`a descrição não pode começar com nome de campo da fila (${CAMPOS_FILA.join(", ")}); comece de outro jeito`);
  if (permite && !RE_PERMITE.test(permite)) throw new Error("Permite: informe um caminho de arquivo simples");
  for (const d of depende) if (!ids.has(d)) throw new Error(`dependência ${d} não existe na fila`);
  const padroes = lerEscopo(escopo);
  const maxArq = String(maxArquivos || "").trim();
  if (maxArq && !/^\d{1,3}$/.test(maxArq)) throw new Error("MaxArquivos: número de 1 a 999");
  const id = proximoId(tarefas);
  const campos = [id, prioridade, `Area: ${area}`, `Depende: ${depende.length ? depende.join(", ") : "nenhuma"}`, ...(projeto ? [`Projeto: ${projeto}`] : []), `Pasta: ${pasta}`];
  if (permite) campos.push(`Permite: ${permite}`);
  if (padroes.length) campos.push(`Escopo: ${padroes.join(", ")}`);
  if (maxArq && Number(maxArq) > 0) campos.push(`MaxArquivos: ${Number(maxArq)}`);
  campos.push(descricao);
  while (linhas.length && linhas[linhas.length - 1].trim() === "") linhas.pop();
  linhas.push(`- [ ] ${campos.join(" | ")}`, "");
  gravarAtomico(caminho, linhas.join("\n"));
  return id;
}

/**
 * Uma tarefa [~] só pode ser liberada ([x]) depois de enviada pela tela, ou se o commit dela já
 * está na branch principal (merge feito por outro caminho). Devolve null se pode, ou o motivo.
 */
export function impedeLiberar(t) {
  const ultNota = t.anotacoes.find((a) => a.tipo === "NOTA");
  if (ultNota && /^enviada/.test(ultNota.texto)) return null;
  const nota = t.anotacoes.find((a) => a.tipo === "NOTA" && /^commit [0-9a-f]{7,}/.test(a.texto));
  if (nota && pastaExiste(t)) {
    const hash = nota.texto.split(" ")[1];
    const r = spawnSync("git", ["merge-base", "--is-ancestor", hash, CONFIG.branchPrincipal], { cwd: caminhoPasta(t), windowsHide: true });
    if (r.status === 0) return null;
  }
  return "ainda não foi enviada nem está na branch principal: revise e use Aprovar e enviar; depois do merge, Liberar";
}

/**
 * "Squash and merge": o GitHub cria um commit NOVO na principal, e o commit da tarefa nunca vira ancestral
 * dela. Aqui a tarefa só conta como "entrou" quando TODOS os arquivos que o commit dela mudou estão idênticos
 * entre esse commit e a principal, e a principal de fato mudou algum deles desde o ponto em que a branch saiu
 * (senão trazer a main para dentro da branch, ou um commit que desfaz o anterior, pareceria "entrou").
 * Na dúvida (erro do git, commit sem arquivos, sem base em comum) responde não: a tarefa continua em [~].
 */
function entrouPorSquash(dir, hash, principal) {
  const roda = (...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8", timeout: 20000, windowsHide: true });
  const nomes = roda("diff", "--name-only", "--no-renames", "-z", `${hash}^`, hash);
  const arquivos = nomes.status === 0 ? (nomes.stdout || "").split("\0").filter(Boolean) : [];
  if (!arquivos.length) return false;
  const base = roda("merge-base", hash, principal);
  const saiuDe = base.status === 0 ? (base.stdout || "").trim() : "";
  if (!saiuDe) return false;
  let principalMudou = false;
  for (let i = 0; i < arquivos.length; i += 50) { // em lotes: a linha de comando do Windows tem limite
    const lote = arquivos.slice(i, i + 50);
    if (roda("--literal-pathspecs", "diff", "--quiet", hash, principal, "--", ...lote).status !== 0) return false; // algum arquivo diferente (ou erro)
    const mudou = roda("--literal-pathspecs", "diff", "--quiet", saiuDe, principal, "--", ...lote).status;
    if (mudou === 1) principalMudou = true; else if (mudou !== 0) return false;
  }
  return principalMudou;
}

/**
 * Tarefas [~] cujo commit já está na branch principal (merge feito por fora) viram [x] sozinhas.
 * Vale também o merge por squash (ver entrouPorSquash).
 * Faz "git fetch" (só leitura) em cada pasta, no máximo uma vez por chamada. Devolve os IDs liberados.
 */
export function detectarMerges(caminho = FILA_PADRAO) {
  const { tarefas } = lerFila(caminho);
  const liberadas = [];
  const buscadas = new Set();
  for (const t of tarefas.filter((x) => x.status === "~")) {
    if (!pastaExiste(t)) continue;
    const dir = caminhoPasta(t);
    if (!buscadas.has(dir)) {
      spawnSync("git", ["fetch", "-q", "origin"], { cwd: dir, timeout: 60000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
      buscadas.add(dir);
    }
    const nota = t.anotacoes.find((a) => a.tipo === "NOTA" && /^commit [0-9a-f]{7,}/.test(a.texto));
    if (!nota) continue;
    const hash = nota.texto.split(" ")[1];
    const r = spawnSync("git", ["merge-base", "--is-ancestor", hash, CONFIG.branchPrincipal], { cwd: dir, windowsHide: true });
    const squash = r.status === 1 && entrouPorSquash(dir, hash, CONFIG.branchPrincipal); // 1 = "não é ancestral" (outro código é erro)
    if (r.status === 0 || squash) {
      marcar(caminho, t, "x", squash
        ? `merge detectado (squash): os arquivos do commit ${hash} estão iguais em ${CONFIG.branchPrincipal} (${new Date().toLocaleString("pt-BR")})`
        : `merge detectado: o commit está em ${CONFIG.branchPrincipal} (${new Date().toLocaleString("pt-BR")})`);
      liberadas.push(t.id);
    }
  }
  return liberadas;
}

/** Muda o estado à mão. Só as passagens que cabem a você: [~]→[x] (liberar) e [!]→[ ] (tentar de novo). */
export function mudarEstado(caminho, id, acao) {
  return comTrava(caminho, () => mudarEstadoSemTrava(caminho, id, acao));
}
function mudarEstadoSemTrava(caminho, id, acao) {
  const { tarefas } = lerFila(caminho);
  const t = tarefas.find((x) => x.id === id);
  if (!t) throw new Error(`tarefa ${id} não existe`);
  const regra = { liberar: ["~", "x", "liberada na tela"], "tentar-de-novo": ["!", " ", "devolvida à fila na tela"] }[acao];
  if (!regra) throw new Error("ação inválida");
  if (t.status !== regra[0]) throw new Error(`${id} não está em [${regra[0]}]`);
  if (acao === "liberar") { const imp = impedeLiberar(t); if (imp) throw new Error(`${id} ${imp}`); }
  marcar(caminho, t, regra[1], `${regra[2]} em ${new Date().toLocaleString("pt-BR")}`);
}

/** Sobe ou desce uma tarefa (com as anotações dela) uma posição. */
export function moverTarefa(caminho, id, direcao) {
  return comTrava(caminho, () => moverSemTrava(caminho, id, direcao));
}
function moverSemTrava(caminho, id, direcao) {
  const { linhas, tarefas } = lerFila(caminho);
  const i = tarefas.findIndex((x) => x.id === id);
  if (i < 0) throw new Error(`tarefa ${id} não existe`);
  const j = direcao === "subir" ? i - 1 : direcao === "descer" ? i + 1 : NaN;
  if (!(j >= 0 && j < tarefas.length)) return;
  const [a, b] = [Math.min(i, j), Math.max(i, j)];
  const [ai, af] = blocoDe(linhas, tarefas[a].indice);
  const [bi, bf] = blocoDe(linhas, tarefas[b].indice);
  const novo = [...linhas.slice(0, ai), ...linhas.slice(bi, bf), ...linhas.slice(af, bi), ...linhas.slice(ai, af), ...linhas.slice(bf)];
  gravarAtomico(caminho, novo.join("\n"));
}

/**
 * Onde a tarefa trabalha: { dir } ou { erro }. Com "projetos" no config.json, só dentro do <trabalho> do
 * projeto da tarefa ("Projeto:"); sem projetos, na pastaBase (modo antigo). O nome da pasta é uma palavra
 * simples (sem barra, sem ".."), e o caminho real (junções e links resolvidos) precisa ficar dentro do <trabalho>.
 */
export function pastaDaTarefa(t) {
  if (!t.pasta) return { erro: "sem campo Pasta" };
  if (!/^[\w.-]+$/.test(t.pasta) || t.pasta.startsWith(".")) return { erro: `nome de pasta inválido: ${t.pasta} (use só o nome da pasta dentro do .trabalho)` };
  const nomes = Object.keys(CONFIG.projetos || {});
  if (!t.projeto) {
    if (nomes.length) return { erro: `falta "Projeto:" na tarefa: o robô só trabalha no .trabalho de um projeto (${nomes.join(", ")})` };
    return { dir: path.join(BASE_PASTAS, t.pasta) };
  }
  const p = Object.hasOwn(CONFIG.projetos || {}, t.projeto) ? CONFIG.projetos[t.projeto] : null; // hasOwn: "constructor" e "__proto__" não são projetos
  if (!p) return { erro: `projeto ${t.projeto} não está em "projetos" do config.json do robô` };
  const dir = path.join(p.trabalho, t.pasta);
  if (fs.existsSync(dir)) {
    let real, base;
    try { real = fs.realpathSync(dir); base = fs.realpathSync(p.trabalho); } catch { return { erro: `não consegui conferir a pasta ${t.pasta}` }; }
    const rel = path.relative(base, real);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return { erro: `pasta ${t.pasta} está fora do .trabalho do projeto ${t.projeto}` };
  }
  return { dir };
}
export const caminhoPasta = (t) => pastaDaTarefa(t).dir || null;
const pastaExiste = (t) => { const d = caminhoPasta(t); return !!d && fs.existsSync(d); };

/** Pasta de progresso da tarefa: a do projeto dela; sem projeto, a geral (pastaProgresso). */
export function pastaProgressoDe(t) {
  return (t.projeto && Object.hasOwn(CONFIG.projetos || {}, t.projeto) && CONFIG.projetos[t.projeto].progresso) || PASTA_PROGRESSO || null;
}

/* ---------- revisão de tarefa [~] (diff, devolver, enviar) ---------- */
const LIMITE_DIFF = 250_000;

/** Tudo o que a tela precisa para revisar uma tarefa [~]: branch, o que vai subir, diff e diário. */
export function dadosRevisao(t, diario = null) {
  const imp = pastaExiste(t) ? null : (pastaDaTarefa(t).erro || `pasta ${t.pasta || "?"} não existe`);
  if (imp) return { erro: imp };
  const dir = caminhoPasta(t);
  const branch = git(dir, "branch", "--show-current").out;
  // Sempre origin/<mesma branch>: o upstream configurado pode apontar para outra (ex.: origin/main).
  const remotaRef = branch ? `refs/remotes/origin/${branch}` : null;
  const upstream = remotaRef ? git(dir, "rev-parse", "--verify", "--quiet", remotaRef) : { ok: false };
  if (upstream.ok) upstream.out = `origin/${branch}`;
  const sujo = git(dir, "status", "--porcelain").out;
  const aSubir = upstream.ok ? git(dir, "log", "--format=%h %s", `${remotaRef}..HEAD`).out.split("\n").filter(Boolean) : null;
  // Faixa do diff: o que vai subir; sem upstream, o que o robô fez (diário) ou o commit anotado na fila.
  const nota = t.anotacoes.find((a) => a.tipo === "NOTA" && /^commit [0-9a-f]{7,}/.test(a.texto));
  const hashNota = nota ? nota.texto.split(" ")[1] : null;
  let faixa, faixaTexto;
  if (aSubir?.length) [faixa, faixaTexto] = [[`${remotaRef}..HEAD`], `o que ainda não está em ${upstream.out} (${aSubir.length} commit${aSubir.length > 1 ? "s" : ""})`];
  else if (diario?.headAntes && diario?.headDepois) [faixa, faixaTexto] = [[`${diario.headAntes}..${diario.headDepois}`], "o que o robô fez nesta tarefa"];
  else if (hashNota) [faixa, faixaTexto] = [[`${hashNota}^!`], `o commit ${hashNota} anotado na fila`];
  else return { branch, upstream: upstream.ok ? upstream.out : null, aSubir, sujo, erro: "não achei o que revisar (sem diário, sem commit anotado e nada a enviar)" };
  const stat = git(dir, "diff", "--stat=120", ...faixa).out;
  let diff = git(dir, "diff", "--no-color", "--no-ext-diff", ...faixa).out;
  const cortado = diff.length > LIMITE_DIFF;
  if (cortado) diff = diff.slice(0, LIMITE_DIFF);
  return { branch, upstream: upstream.ok ? upstream.out : null, aSubir, sujo, faixaTexto, stat, diff, cortado };
}

/** Devolve uma tarefa [~] para a fila com o seu ajuste; o robô refaz em cima do commit que já fez. */
export function devolverTarefa(caminho, id, comentario) {
  return comTrava(caminho, () => devolverSemTrava(caminho, id, comentario));
}
function devolverSemTrava(caminho, id, comentario) {
  const texto = String(comentario || "").replace(/\s+/g, " ").trim();
  if (texto.length < 5 || texto.length > 1000) throw new Error("ajuste: escreva de 5 a 1000 caracteres");
  const { tarefas } = lerFila(caminho);
  const t = tarefas.find((x) => x.id === id);
  if (!t) throw new Error(`tarefa ${id} não existe`);
  if (t.status !== "~") throw new Error(`${id} não está em [~]`);
  const { linhas } = lerFila(caminho);
  linhas[t.indice] = linhas[t.indice].replace(RE_LINHA, "$1 $3$4");
  linhas.splice(t.indice + 1, 0, `  - AJUSTE: ${texto} (devolvida em ${new Date().toLocaleString("pt-BR")})`);
  gravarAtomico(caminho, linhas.join("\n"));
}

/** Envia (git push, nunca forçado) a branch de uma tarefa [~]. Só a tela chama, com o seu clique. */
export function enviarTarefa(caminho, id) {
  if (CONFIG.permitirEnvio === false) throw new Error("o envio pela tela está desligado (permitirEnvio: false): quem envia, abre PR e junta é a revisão");
  const { tarefas } = lerFila(caminho);
  const t = tarefas.find((x) => x.id === id);
  if (!t) throw new Error(`tarefa ${id} não existe`);
  if (t.status !== "~") throw new Error(`${id} não está em [~]`);
  if (!pastaExiste(t)) throw new Error(pastaDaTarefa(t).erro || `pasta ${t.pasta} não existe`);
  const dir = caminhoPasta(t);
  const branch = git(dir, "branch", "--show-current").out;
  if (!branch) throw new Error(`${t.pasta} não está numa branch`);
  if (["main", "master"].includes(branch)) throw new Error(`${t.pasta} está na ${branch}: não envio direto para a ${branch}`);
  const estado = statusDaPasta(dir);
  if (!estado.ok) throw new Error(`não consegui conferir ${t.pasta} (o git status falhou ou demorou): nada foi enviado`);
  if (estado.sujo) throw new Error(`${t.pasta} tem mudanças sem commit; envie só depois de resolver`);
  if (!/^[\w./-]+$/.test(branch) || branch.startsWith("-")) throw new Error(`nome de branch inesperado: ${branch}`);
  // Envia SEMPRE para origin/<mesma branch>, com refspec explícito: o upstream configurado pode ser outro
  // (ex.: origin/main), e um "git push" simples seguiria ele. Nunca forçado.
  const remotaRef = `refs/remotes/origin/${branch}`;
  const existe = git(dir, "rev-parse", "--verify", "--quiet", remotaRef).ok;
  if (existe && !git(dir, "log", "--oneline", `${remotaRef}..HEAD`).out) throw new Error(`nada a enviar: ${branch} já está no remoto`);
  const args = ["push", ...(existe ? [] : ["-u"]), "origin", `refs/heads/${branch}:refs/heads/${branch}`];
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", timeout: 120000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  const saida = `${r.stdout || ""}${r.stderr || ""}`.trim();
  if (r.status !== 0) throw new Error(`o push falhou: ${saida.split("\n").slice(-3).join(" ") || r.error?.message || "erro"}`);
  let pr = null;
  const g = spawnSync("gh", ["pr", "view", branch, "--json", "url,state", "-q", ".state + \" \" + .url"], { cwd: dir, encoding: "utf8", timeout: 20000, windowsHide: true });
  if (g.status === 0 && /^OPEN https:\/\//.test((g.stdout || "").trim())) pr = g.stdout.trim().split(" ")[1];
  marcar(caminho, t, "~", `enviada (push) para origin/${branch} em ${new Date().toLocaleString("pt-BR")}${pr ? ` · PR ${pr}` : ""}`);
  return { branch, pr };
}

export function git(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 20000 });
  return { ok: r.status === 0, out: (r.stdout || "").trim(), bruto: r.stdout || "" };
}

/**
 * O que está solto na pasta, pelo "git status". Lê a saída SEM aparar: a 1ª coluna pode ser um espaço
 * (" M arquivo") e aparar comia a 1ª letra do primeiro caminho. core.quotepath=false: nome com acento vem
 * como é, e não escapado entre aspas. ok=false (erro ou demora do git) significa "não sei": quem chama tem
 * de tratar como impedimento, nunca como pasta limpa.
 */
export function statusDaPasta(dir) {
  const r = git(dir, "-c", "core.quotepath=false", "status", "--porcelain");
  const linhas = r.bruto.split("\n").filter(Boolean);
  const arquivos = linhas.map((l) => l.slice(3).split(" -> ").pop().replace(/^"|"$/g, ""));
  return { ok: r.ok, sujo: linhas.length > 0, arquivos, linhas };
}

/**
 * Lookahead / Make-Ready (Last Planner): o que precisa estar pronto antes de gastar cota.
 * Cada item: { item, ok, bloqueia, detalhe }. bloqueia=true impede a tarefa; false é só aviso.
 */
const cachePrevisao = new Map();
export function prontidao(t) {
  const itens = [];
  const add = (item, ok, bloqueia, detalhe = "") => itens.push({ item, ok, bloqueia: !ok && bloqueia, detalhe });
  if (t.erroId) add("ID da tarefa válido", false, true, t.erroId);
  if (t.erroEscopo) add("campo Escopo válido", false, true, t.erroEscopo);
  const imp = impedimentoBasico(t);
  add("pasta pronta (existe, numa branch, fora da main, limpa)", !imp, true, imp || t.pasta);
  if (imp) return itens;
  const dir = caminhoPasta(t);
  for (const e of CONFIG.exigencias || []) {
    const alvo = path.isAbsolute(e) ? e : path.join(dir, e);
    add(`exigência do projeto: ${e}`, fs.existsSync(alvo), true, fs.existsSync(alvo) ? "existe" : "não existe");
  }
  const principal = CONFIG.branchPrincipal;
  const temPrincipal = git(dir, "rev-parse", "--verify", "--quiet", `${principal}^{commit}`);
  if (!temPrincipal.ok) { add(`${principal} conhecida`, false, false, "não achei a branch principal no remoto local (faça git fetch)"); return itens; }
  const head = git(dir, "rev-parse", "HEAD").out;
  const chave = `${dir}|${head}|${temPrincipal.out}`;
  let prev = cachePrevisao.get(chave);
  if (!prev) {
    const atras = Number(git(dir, "rev-list", "--count", `HEAD..${principal}`).out) || 0;
    let conflito = [];
    if (atras) {
      const r = spawnSync("git", ["merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD", principal], { cwd: dir, encoding: "utf8", timeout: 30000, windowsHide: true });
      if (r.status === 1) conflito = (r.stdout || "").trim().split("\n").slice(1).filter(Boolean);
      else if (r.status !== 0) conflito = null; // não deu para prever
    }
    prev = { atras, conflito };
    if (cachePrevisao.size > 200) cachePrevisao.clear();
    cachePrevisao.set(chave, prev);
  }
  if (prev.conflito === null) add("previsão de conflito com " + principal, false, false, "git merge-tree não conseguiu prever");
  else if (prev.conflito.length) {
    const lista = prev.conflito.slice(0, 5).join(", ") + (prev.conflito.length > 5 ? "…" : "");
    if (t.merge) add(`conflito previsto com ${principal}`, false, false, `é o trabalho desta tarefa (Merge: ${t.merge}): ${lista}`);
    else add(`sem conflito previsto com ${principal}`, false, true, `conflito em ${lista}; resolva antes ou crie a tarefa com "Merge: main"`);
  } else add(`sem conflito previsto com ${principal}`, true, false, prev.atras ? "" : "em dia");
  if (prev.atras) add(`em dia com ${principal}`, false, false, `${prev.atras} commit${prev.atras > 1 ? "s" : ""} atrás`);
  // fetch velho: a previsão pode estar desatualizada
  const comum = git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir").out;
  let idadeH = null;
  try { idadeH = (Date.now() - fs.statSync(path.join(comum, "FETCH_HEAD")).mtimeMs) / 3600000; } catch {}
  if (idadeH === null || idadeH > 24) add("fetch recente (24 h)", false, false, idadeH === null ? "nunca houve fetch" : `último fetch há ${Math.round(idadeH)} h`);
  return itens;
}

/** Motivo para a tarefa não poder rodar agora (o primeiro item que bloqueia), ou null. */
export function impedimentoDaPasta(t) {
  const b = prontidao(t).find((i) => i.bloqueia);
  return b ? (b.item.startsWith("pasta pronta") ? b.detalhe : `${b.item}: ${b.detalhe}`) : null;
}

function impedimentoBasico(t) {
  const { dir, erro } = pastaDaTarefa(t);
  if (erro) return erro;
  if (!fs.existsSync(dir)) return `pasta ${t.pasta} não existe`;
  // A pasta tem de ser a RAIZ de um checkout. Numa pasta comum dentro de outro repositório (sobra de uma
  // worktree removida, por exemplo) o git responderia pelo repositório de cima, e o commit iria para a branch dele.
  const topo = git(dir, "rev-parse", "--show-prefix");
  if (topo.ok && topo.out) return `pasta ${t.pasta} não é a raiz de um checkout git: fica dentro de outro repositório (${topo.out})`;
  const branch = git(dir, "branch", "--show-current").out;
  if (!branch) return `pasta ${t.pasta} não está numa branch`;
  if (["main", "master"].includes(branch)) return `pasta ${t.pasta} está na ${branch}: o robô não commita na main`;
  const estado = statusDaPasta(dir);
  if (!estado.ok) return `não consegui conferir a pasta ${t.pasta} (o git status falhou ou demorou)`;
  if (estado.sujo) return `pasta ${t.pasta} tem mudanças sem commit`;
  return null;
}

/**
 * Avalia cada tarefa e diz por que ela está no estado em que está.
 * situacao: "feita" | "espera_voce" | "travada" | "pronta" | "aguarda" | "wip" | "area" | "pasta" | "tentada"
 * Devolve { avaliadas, escolhida, elegiveis } na ordem da fila.
 */
export function avaliar(tarefas, { jaTentadas = new Set(), checarPastas = true, maxAguardando = CONFIG.maxAguardandoHumano } = {}) {
  const wip = { teto: Number(maxAguardando) || 0, aguardando: tarefas.filter((t) => t.status === "~").length };
  const porId = Object.fromEntries(tarefas.map((t) => [t.id, t]));
  const areaPresaPor = new Map();
  for (const t of tarefas) if (t.status === "~" || t.status === "!") if (!areaPresaPor.has(t.area)) areaPresaPor.set(t.area, t.id);

  const avaliadas = tarefas.map((t) => {
    if (t.status === "x") return { ...t, situacao: "feita", motivo: "concluída" };
    if (t.status === "~") {
      const ultNota = t.anotacoes.find((a) => a.tipo === "NOTA"); // a mais nova
      const enviada = ultNota && /^enviada/.test(ultNota.texto) ? ultNota : null;
      return { ...t, situacao: "espera_voce", motivo: enviada ? `${enviada.texto}; falta o merge do PR` : CONFIG.permitirEnvio === false ? "esperando revisão: commit local pronto; quem envia e junta é a revisão (o robô marca [x] ao ver o merge)" : "commit pronto; revise e aprove (envia) ou devolva com ajuste" };
    }
    if (t.status === "!") {
      const ult = t.anotacoes.find((a) => a.tipo === "MOTIVO"); // a mais nova fica logo abaixo da tarefa
      return { ...t, situacao: "travada", motivo: ult ? ult.texto : "travou (sem motivo anotado)" };
    }
    if (jaTentadas.has(t.id)) return { ...t, situacao: "tentada", motivo: "já tentada nesta rodada" };
    const faltam = t.depende.filter((d) => porId[d]?.status !== "x");
    if (faltam.length) {
      const desc = faltam.map((d) => (porId[d] ? `${d} (${ROTULO_STATUS[porId[d].status]})` : `${d} (não existe na fila)`));
      return { ...t, situacao: "aguarda", motivo: `esperando ${desc.join(", ")}` };
    }
    if (wip.teto && wip.aguardando >= wip.teto && !t.devolvida)
      return { ...t, situacao: "wip", motivo: `limite de WIP: ${wip.aguardando} tarefas esperando você (máx. ${wip.teto}); revise antes de abrir frente nova` };
    if (areaPresaPor.has(t.area)) return { ...t, situacao: "area", motivo: `área "${t.area}" ocupada por ${areaPresaPor.get(t.area)}` };
    const imp = checarPastas ? impedimentoDaPasta(t) : null;
    if (imp) return { ...t, situacao: "pasta", motivo: imp };
    return { ...t, situacao: "pronta", motivo: "pronta para rodar" };
  });

  const elegiveis = avaliadas
    .filter((t) => t.situacao === "pronta")
    .sort((a, b) => (PESO[a.prioridade] ?? 9) - (PESO[b.prioridade] ?? 9) || a.indice - b.indice);
  return { avaliadas, escolhida: elegiveis[0] || null, elegiveis, wip };
}

/* ---------- estado do robô (lido pelo painel) ---------- */

export function lerJSON(arq) {
  try { return JSON.parse(fs.readFileSync(arq, "utf8")); } catch { return null; }
}

/** O processo ainda existe? (signal 0 só testa, não mata nada) */
export function processoVivo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

/** Status do robô com a checagem de "morreu no meio". */
export function lerStatusRobo() {
  const s = lerJSON(ARQ_STATUS);
  if (!s) return null;
  if (s.estado === "rodando" && !processoVivo(s.pid)) s.estado = "morreu";
  s.pausaPedida = fs.existsSync(ARQ_PAUSAR);
  return s;
}

/** O robô está ativo? Ativo = não existe o arquivo PAUSAR. */
export const roboAtivo = () => !fs.existsSync(ARQ_PAUSAR);

/** Liga (apaga PAUSAR) ou pausa (cria PAUSAR). Única escrita que o painel pode pedir. */
export function definirAtivo(ativo) {
  if (ativo) fs.rmSync(ARQ_PAUSAR, { force: true });
  else fs.writeFileSync(ARQ_PAUSAR, `pausado em ${new Date().toLocaleString("pt-BR")}\n`);
  return roboAtivo();
}

/** Estado do modo automático (o processo que dispara o robô sozinho). */
export function lerAutomatico() {
  const a = lerJSON(ARQ_AUTOMATICO);
  if (!a) return null;
  a.vivo = processoVivo(a.pid);
  return a;
}

/** Últimas linhas do log das execuções automáticas. */
export function lerLog(linhas = 80) {
  try { return fs.readFileSync(ARQ_LOG, "utf8").split(/\r?\n/).slice(-linhas); } catch { return []; }
}

/** Último registro do diário de obra de cada tarefa: Map id -> objeto. */
export function lerUltimosDiarios() {
  const mapa = new Map();
  let arquivos = [];
  try { arquivos = fs.readdirSync(PASTA_DIARIO).filter((f) => f.endsWith(".json")).sort(); } catch { return mapa; }
  for (const f of arquivos) {
    const d = lerJSON(path.join(PASTA_DIARIO, f));
    if (d?.tarefa) mapa.set(d.tarefa, { ...d, arquivo: f }); // ordenados por nome = por data; o último vence
  }
  return mapa;
}

/** Registros do vigia de uma pasta a partir de um instante (para contar quantas vezes barrou). */
export function lerVigia(desdeMs = 0, pasta = null) {
  let linhas = [];
  try { linhas = fs.readFileSync(ARQ_VIGIA, "utf8").split(/\r?\n/).filter(Boolean); } catch { return []; }
  return linhas
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((r) => r && r.quando >= desdeMs && (!pasta || r.pasta?.toLowerCase() === pasta.toLowerCase()));
}
