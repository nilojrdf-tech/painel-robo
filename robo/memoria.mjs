// Memória do projeto (DESCOBERTAS.md): lições permanentes que cada Claude novo recebe no prompt,
// para não redescobrir o projeto a cada tarefa (contexto limpo cobra esse pedágio).
//
// Fluxo: o Claude termina a resposta com até 2 linhas "APRENDIZADO: ..." (ou "LEARNED: ..."); o robô guarda como
// PROPOSTAS (estado/descobertas_pendentes.json). Só entra na memória o que você aprovar na tela
// (pode editar o texto antes). A memória tem teto (maxDescobertas): cheia, aprovar exige remover.
// Cada lição tem uma chave tirada do texto, para não repetir a mesma coisa, e uma área: "global" vale
// para toda tarefa; uma área (ex.: "banco") só entra no prompt das tarefas dessa área.
// Texto com cara de segredo (token, senha, chave) nunca é guardado.
// O arquivo fica na pasta do robô, fora do git do projeto (não suja PR) e fora do git do robô.
import fs from "node:fs";
import path from "node:path";
import { CONFIG, PASTA_DADOS, PASTA_ESTADO } from "./escalonador.mjs";

export const ARQ_DESCOBERTAS = path.resolve(PASTA_DADOS, CONFIG.arquivoDescobertas || "DESCOBERTAS.md");
export const ARQ_PENDENTES = path.join(PASTA_ESTADO, "descobertas_pendentes.json");
export const TETO = Number(CONFIG.maxDescobertas) || 40;
const MAX_TEXTO = 300;
const MAX_PENDENTES = 30;

const CABECALHO = `# Memória do projeto
<!-- Lições permanentes que o robô passa a cada Claude novo. Aprove pela tela do robô; pode editar à mão.
     Uma por linha: "- [global ou área] texto  (tarefa, data)". Teto: ${TETO} linhas. -->
`;

/** Texto limpo: uma linha, sem marcações que o robô usa para ler a resposta, com tamanho máximo. */
export function limparTexto(t) {
  return String(t || "").replace(/\s+/g, " ").replace(/RESULTADO:|APRENDIZADO:|LEARNED:/gi, "").trim().slice(0, MAX_TEXTO);
}

/** Tem cara de segredo? (token conhecido, chave privada, "senha=...", sequência longa e aleatória) */
export function pareceSegredo(t) {
  const s = String(t || "");
  if (/\b(sk-|sk_live_|pk_live_|ghp_|gho_|ghu_|ghs_|github_pat_|xox[abpr]-|AKIA|AIza|glpat-|eyJ[\w-]{10,}\.)[\w-]{8,}/.test(s)) return true;
  if (/-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)/.test(s)) return true;
  if (/\b(senha|password|passwd|pwd|secret|segredo|token|api[_-]?key|client[_-]?secret)\b\s*[:=]\s*\S{4,}/i.test(s)) return true;
  if (/:\/\/[^\s/:@]+:[^\s/@]+@/.test(s)) return true; // usuario:senha@host
  // sequência longa e contínua (sem espaço, "/", "_" ou "-") misturando letras e números: cara de chave ou hash.
  // Nomes como 20261215_0012_rls_policy_uma_vez não casam (o "_" quebra a sequência).
  return (s.match(/[A-Za-z0-9+=]{28,}/g) || []).some((x) => /\d/.test(x) && /[a-z]/i.test(x));
}

const AREA_OK = /^[a-z0-9][\w-]{0,29}$/;
const area = (a) => { const x = String(a || "").trim().toLowerCase(); return !x || x === "geral" ? "global" : x; };

/** Chave para não repetir: o texto sem acento, minúsculo, só letras e números, até 80 caracteres. */
export function chave(texto) {
  return limparTexto(texto).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

function gravarAtomico(arq, conteudo) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  const tmp = `${arq}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, conteudo);
  fs.renameSync(tmp, arq);
}

/** Lições aprovadas: [{ chave, area, texto, origem, linha }]. */
export function lerDescobertas() {
  let txt = "";
  try { txt = fs.readFileSync(ARQ_DESCOBERTAS, "utf8"); } catch { return []; }
  return txt.split(/\r?\n/).map((linha) => {
    const m = linha.match(/^- (?:\[([\w-]+)\] )?(.+?)(?:\s{2,}\(([^)]*)\))?\s*$/);
    if (!m) return null;
    return { chave: chave(m[2]), area: area(m[1]), texto: m[2].trim(), origem: m[3] || "", linha };
  }).filter(Boolean);
}

function gravarDescobertas(lista) {
  gravarAtomico(ARQ_DESCOBERTAS, CABECALHO + lista.map((d) => `- [${d.area}] ${d.texto}${d.origem ? `  (${d.origem})` : ""}`).join("\n") + "\n");
}

export function lerPendentes() {
  try { const l = JSON.parse(fs.readFileSync(ARQ_PENDENTES, "utf8")); return Array.isArray(l) ? l : []; } catch { return []; }
}

/** O robô chama: guarda propostas novas (ignora repetidas, vazias e o excesso). Devolve as aceitas. */
export function proporDescobertas(textos, { tarefa = "", area: areaTarefa = "global" } = {}) {
  const ja = new Set([...lerDescobertas(), ...lerPendentes()].map((d) => d.chave));
  const pend = lerPendentes();
  const novas = [], recusadas = [];
  for (const t of textos.slice(0, 2)) {
    const texto = limparTexto(t), k = chave(texto);
    if (texto.length < 15 || !k || ja.has(k)) continue;
    if (pareceSegredo(texto)) { recusadas.push("parece segredo"); continue; }
    ja.add(k);
    novas.push({ chave: k, texto, area: AREA_OK.test(area(areaTarefa)) ? area(areaTarefa) : "global", tarefa, quando: Date.now() });
  }
  if (novas.length) gravarAtomico(ARQ_PENDENTES, JSON.stringify([...pend, ...novas].slice(-MAX_PENDENTES), null, 2));
  novas.recusadas = recusadas;
  return novas;
}

/** Linhas "APRENDIZADO: ..." da resposta do Claude. */
export function extrairAprendizados(saida) {
  return [...String(saida || "").matchAll(/^\s*[-*]?\s*(?:APRENDIZADO|LEARNED):\s*(.+)$/gim)].map((m) => m[1]);
}

/** Você aprova (com o texto editado, se quiser). */
export function aprovar(k, textoEditado, areaEscolhida) {
  const pend = lerPendentes();
  const p = pend.find((x) => x.chave === k);
  if (!p) throw new Error("essa proposta não existe mais (recarregue a página)");
  const atuais = lerDescobertas();
  if (atuais.length >= TETO) throw new Error(`a memória está cheia (${TETO}); remova uma lição antes de aprovar outra`);
  const texto = limparTexto(textoEditado || p.texto);
  if (texto.length < 15) throw new Error("lição: escreva pelo menos 15 caracteres");
  if (pareceSegredo(texto)) throw new Error("o texto tem cara de senha, token ou chave; não guardo isso na memória");
  const a = area(areaEscolhida || p.area);
  if (!AREA_OK.test(a)) throw new Error("área: use global ou letras minúsculas, números, - ou _");
  const nova = chave(texto);
  if (atuais.some((d) => d.chave === nova)) throw new Error("essa lição já está na memória");
  const data = new Date().toLocaleDateString("pt-BR");
  gravarDescobertas([...atuais, { area: a, texto, origem: [p.tarefa, data].filter(Boolean).join(", ") }]);
  gravarAtomico(ARQ_PENDENTES, JSON.stringify(pend.filter((x) => x.chave !== k), null, 2));
  return texto;
}

export function descartar(k) {
  const pend = lerPendentes();
  if (!pend.some((x) => x.chave === k)) throw new Error("essa proposta não existe mais (recarregue a página)");
  gravarAtomico(ARQ_PENDENTES, JSON.stringify(pend.filter((x) => x.chave !== k), null, 2));
}

export function remover(k) {
  const atuais = lerDescobertas();
  if (!atuais.some((d) => d.chave === k)) throw new Error("essa lição não está na memória");
  gravarDescobertas(atuais.filter((d) => d.chave !== k));
}

/** Você escreve uma lição direto (entra sem passar por proposta). */
export function adicionar(texto, areaEscolhida = "global") {
  const atuais = lerDescobertas();
  if (atuais.length >= TETO) throw new Error(`a memória está cheia (${TETO}); remova uma lição antes`);
  const t = limparTexto(texto);
  if (t.length < 15) throw new Error("lição: escreva pelo menos 15 caracteres");
  if (pareceSegredo(t)) throw new Error("o texto tem cara de senha, token ou chave; não guardo isso na memória");
  const a = area(areaEscolhida);
  if (!AREA_OK.test(a)) throw new Error("área: use global ou letras minúsculas, números, - ou _");
  if (atuais.some((d) => d.chave === chave(t))) throw new Error("essa lição já está na memória");
  gravarDescobertas([...atuais, { area: a, texto: t, origem: `você, ${new Date().toLocaleDateString("pt-BR")}` }]);
}

/** Bloco que entra no prompt: só as lições "global" e as da área da tarefa (as da área primeiro). */
export function blocoMemoria(areaTarefa) {
  const a = area(areaTarefa);
  const l = lerDescobertas().filter((d) => d.area === "global" || d.area === a).sort((x, y) => (y.area === a) - (x.area === a));
  if (!l.length) return "";
  return `\nMEMÓRIA DO PROJETO (lições aprovadas pelo responsável; use para não redescobrir o projeto):\n${
    l.map((d) => `- [${d.area}] ${d.texto}`).join("\n")}\n`;
}
