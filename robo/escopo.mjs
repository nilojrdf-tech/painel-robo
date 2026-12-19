// Escopo de uma tarefa: onde o robô pode mexer (campo "Escopo:" da fila).
// Padrões no estilo glob, relativos à raiz da pasta de trabalho, separados por vírgula:
//   backend/app/migrations/**   tudo abaixo dessa pasta
//   backend/tests/test_*.py     arquivos que casam com * (não atravessa "/")
//   frontend/                   terminar com "/" = a pasta inteira (igual a "frontend/**")
// Usado em duas camadas: o guarda barra Edit/Write fora do escopo na hora, e o robô confere
// os arquivos do commit ao terminar (pega o que um comando de terminal tenha mudado por fora).
import fs from "node:fs";
import path from "node:path";

const RE_PADRAO = /^[\w.*?\/-]+$/;

/** Lê o texto do campo Escopo e devolve a lista de padrões. Lança erro se algum for inválido. */
export function lerEscopo(texto) {
  const padroes = String(texto || "").split(/[,;]/).map((s) => s.trim().replace(/\\/g, "/").replace(/^\.\//, "")).filter(Boolean);
  if (padroes.length > 12) throw new Error("Escopo: no máximo 12 padrões");
  for (const p of padroes) {
    if (!RE_PADRAO.test(p) || p.startsWith("/") || p.split("/").includes("..")) throw new Error(`Escopo: padrão inválido "${p}"`);
  }
  return padroes;
}

/** Converte um padrão em expressão regular (sem diferenciar maiúsculas, como no Windows). */
function paraRegex(padrao) {
  const p = padrao.endsWith("/") ? padrao + "**" : padrao;
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*" && p[i + 1] === "*") {
      // "**/" casa zero ou mais pastas; "**" no fim casa qualquer coisa
      if (p[i + 2] === "/") { re += "(?:.*/)?"; i += 2; } else { re += ".*"; i += 1; }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\-]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

/** O caminho (relativo, com "/") está dentro de algum padrão? Escopo vazio = sem restrição. */
export function dentroDoEscopo(rel, padroes) {
  if (!padroes?.length) return true;
  const r = String(rel).replace(/\\/g, "/").replace(/^\.\//, "");
  if (!r || r === ".." || r.startsWith("../") || /^[a-z]:/i.test(r) || r.startsWith("/")) return false;
  return padroes.some((p) => paraRegex(p).test(r));
}

/**
 * Caminhos do escopo (sem * ou ?, e que não terminam em "/") que não existem na pasta de trabalho.
 * Padrões com curinga e pastas ("x/") ficam de fora: podem servir para criar arquivo novo.
 */
export function escopoInexistente(padroes, pastaTrabalho) {
  return (padroes || []).filter((p) => !/[*?]/.test(p) && !p.endsWith("/") && !fs.existsSync(path.join(pastaTrabalho, p)));
}

/**
 * Caminho de um arquivo relativo à raiz da worktree, com "/" e sem depender de maiúsculas na letra
 * do drive (C:\ e c:\). Devolve algo começando com "../" quando o arquivo está fora da raiz.
 */
export function relativoNaRaiz(raiz, alvo) {
  const norm = (p) => path.resolve(String(p).replace(/\//g, path.sep)).replace(/^([a-z]):/, (m, d) => d.toUpperCase() + ":");
  const r = norm(raiz);
  const a = norm(path.isAbsolute(String(alvo)) ? alvo : path.join(r, String(alvo)));
  return path.relative(r, a).split(path.sep).join("/");
}
