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
// Windows e macOS (padrão) não diferenciam maiúsculas no nome do arquivo; Linux diferencia.
export const SEM_CAIXA = process.platform === "win32" || process.platform === "darwin";
const NO_WINDOWS = process.platform === "win32";

/** Lê o texto do campo Escopo e devolve a lista de padrões. Lança erro se algum for inválido. */
export function lerEscopo(texto) {
  const padroes = String(texto || "").split(/[,;]/).map((s) => s.trim().replace(/\\/g, "/").replace(/^\.\//, "")).filter(Boolean);
  if (padroes.length > 12) throw new Error("Escopo: no máximo 12 padrões");
  for (const p of padroes) {
    if (!RE_PADRAO.test(p) || p.startsWith("/") || p.split("/").includes("..")) throw new Error(`Escopo: padrão inválido "${p}"`);
  }
  return padroes;
}

/** Converte um padrão em expressão regular (sem diferenciar maiúsculas onde o sistema também não diferencia). */
function paraRegex(padrao, semCaixa = SEM_CAIXA) {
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
  return new RegExp(`^${re}$`, semCaixa ? "i" : "");
}

/** O caminho (relativo, com "/") está dentro de algum padrão? Escopo vazio = sem restrição. */
export function dentroDoEscopo(rel, padroes, { semCaixa = SEM_CAIXA } = {}) {
  if (!padroes?.length) return true;
  const r = String(rel).replace(/\\/g, "/").replace(/^\.\//, "");
  if (!r || r.split("/").includes("..") || /^[a-z]:/i.test(r) || r.startsWith("/") || r.includes(":")) return false;
  return padroes.some((p) => paraRegex(p, semCaixa).test(r));
}

/**
 * Caminhos do escopo (sem * ou ?, e que não terminam em "/") que não existem na pasta de trabalho.
 * Padrões com curinga e pastas ("x/") ficam de fora: podem servir para criar arquivo novo.
 */
export function escopoInexistente(padroes, pastaTrabalho) {
  // Existe E o caminho real fica dentro da pasta: link (ou junção) que aponta para fora conta como inexistente.
  return (padroes || []).filter((p) => !/[*?]/.test(p) && !p.endsWith("/") &&
    (!fs.existsSync(path.join(pastaTrabalho, p)) || !relativoReal(pastaTrabalho, path.join(pastaTrabalho, p)).dentro));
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

// ---------- caminho REAL (links, junções, 8.3, caixa) ----------
// Um caminho "dentro" da pasta pode terminar fora dela: pasta intermediária que é link simbólico ou junção
// (Windows), link solto (aponta para um arquivo que ainda não existe), nome curto 8.3, ponto/espaço no fim
// (o Windows tira: "docs." vira "docs"), prefixo \\?\ e fluxo alternativo do NTFS ("a.txt:fluxo").
// Regra: resolve o ancestral existente mais profundo com fs.realpathSync.native e compara com o real da raiz.

/** Tira o prefixo de caminho longo do Windows: \\?\C:\x -> C:\x; \\?\UNC\srv\x -> \\srv\x. */
function semPrefixoLongo(p) {
  const s = String(p);
  if (/^[\\/]{2}[?.][\\/]UNC[\\/]/i.test(s)) return "\\\\" + s.slice(8);
  if (/^[\\/]{2}[?.][\\/]/.test(s)) return s.slice(4);
  return s;
}

/** Nome como o sistema grava: no Windows somem o ponto e o espaço do fim ("a.txt." = "a.txt"). */
const nomeFinal = (n) => (NO_WINDOWS ? n.replace(/[. ]+$/, "") || n : n);

/**
 * Caminho real de um alvo que pode ainda não existir: o maior pedaço que existe passa por realpath
 * (links, junções, nomes 8.3 e caixa resolvidos) e o resto é anexado. Link solto (destino ainda não existe)
 * é seguido até o destino. Devolve null quando não dá para saber (sem permissão, ciclo de links).
 */
export function caminhoReal(alvo) {
  let p = path.resolve(semPrefixoLongo(alvo));
  for (let saltos = 0; saltos < 40; saltos++) {
    const resto = [];
    let atual = p, proximo = null;
    for (;;) {
      try { return path.join(fs.realpathSync.native(atual), ...resto.map(nomeFinal)); }
      catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTDIR") return null; }
      let st = null;
      try { st = fs.lstatSync(atual); } catch { /* não existe: sobe um nível */ }
      if (st?.isSymbolicLink()) { // link solto: o arquivo seria criado no destino dele
        try { proximo = path.resolve(fs.realpathSync.native(path.dirname(atual)), fs.readlinkSync(atual), ...resto); } catch { return null; }
        break;
      }
      const pai = path.dirname(atual);
      if (pai === atual) return path.join(atual, ...resto.map(nomeFinal));
      resto.unshift(path.basename(atual));
      atual = pai;
    }
    p = proximo;
  }
  return null;
}

/**
 * Onde o alvo cai DE VERDADE em relação à raiz: { dentro, rel, motivo }. rel vem com "/" e com os nomes reais.
 * Recusa ".." no caminho pedido (num link, o sistema sobe a partir do DESTINO, não da pasta aparente),
 * fluxo alternativo do NTFS (":" depois da letra do drive, no Windows) e o que não dá para resolver.
 */
export function relativoReal(raiz, alvo) {
  const bruto = semPrefixoLongo(alvo);
  if (bruto.split(/[\\/]/).includes("..")) return { dentro: false, rel: null, motivo: 'caminho com ".."' };
  if (NO_WINDOWS && bruto.replace(/^[a-z]:/i, "").includes(":")) return { dentro: false, rel: null, motivo: 'fluxo alternativo do NTFS (":" no nome)' };
  const absoluto = path.isAbsolute(bruto) ? bruto : path.join(String(raiz), bruto);
  const r = caminhoReal(raiz), a = caminhoReal(absoluto);
  if (!r || !a) return { dentro: false, rel: null, motivo: "não consegui resolver o caminho real" };
  const cx = (s) => (SEM_CAIXA ? s.toLowerCase() : s);
  const raizN = r.length > path.parse(r).root.length ? r.replace(/[\\/]+$/, "") : r;
  const prefixo = raizN.endsWith(path.sep) ? raizN : raizN + path.sep;
  const dentro = cx(a) === cx(raizN) || cx(a).startsWith(cx(prefixo));
  if (!dentro) return { dentro: false, rel: null, motivo: `o caminho real (${a}) fica fora da pasta (${raizN})` };
  return { dentro: true, rel: a.slice(prefixo.length).split(path.sep).join("/"), motivo: null };
}

/**
 * Arquivos tocados (nomes relativos, como o git dá) que saem da pasta pelo caminho real, ou que estão fora do
 * escopo pelo nome do git OU pelo nome real. Devolve [{ arquivo, motivo: "fora da pasta" | "fora do escopo" }].
 */
export function foraDoEscopoReal(raiz, arquivos, padroes) {
  const fora = [];
  for (const f of arquivos || []) {
    const r = relativoReal(raiz, path.join(String(raiz), String(f)));
    if (!r.dentro) fora.push({ arquivo: f, motivo: "fora da pasta" });
    else if (padroes?.length && (!dentroDoEscopo(f, padroes) || !dentroDoEscopo(r.rel, padroes))) fora.push({ arquivo: f, motivo: "fora do escopo" });
  }
  return fora;
}
