// Confere se a entrega (PR) só mexeu em arquivos dentro do "Escopo:" combinado na issue.
// Uso no GitHub: .github/workflows/escopo.yml. Só leitura; nunca altera nada.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { lerEscopo, dentroDoEscopo, foraDoEscopoReal } from "../robo/escopo.mjs";

/** Número da issue: pela branch "painelrobo/issue-N" ou por "Fecha/Fixes/Closes #N" no corpo do PR. */
export function numeroDaIssue({ branch = "", corpoPR = "" } = {}) {
  const b = /^painelrobo\/issue-(\d+)$/.exec(String(branch).trim());
  if (b) return Number(b[1]);
  const c = /\b(?:fecha|fechar|fixes|fix|closes|close|resolves)\s*:?\s+#(\d+)/i.exec(String(corpoPR));
  return c ? Number(c[1]) : null;
}

/** Texto da primeira linha "Escopo: ..." do corpo da issue ("" se não houver). */
export function escopoDaIssue(corpoIssue = "") {
  const m = /^[ \t>*_-]*escopo\s*:\**[ \t]*(.*)$/im.exec(String(corpoIssue));
  return m ? m[1].replace(/`/g, "").trim() : "";
}

/**
 * Confere os arquivos mudados contra o texto do escopo. Com { raiz } (a pasta do checkout), confere também o
 * caminho REAL: arquivo que é link para fora da pasta, ou que passa por um, fica fora.
 */
export function conferir(arquivosMudados, textoEscopo, { raiz = null } = {}) {
  let padroes;
  try { padroes = lerEscopo(textoEscopo); } catch (e) { return { ok: false, fora: [], padroes: [], motivo: e.message }; }
  if (!padroes.length) return { ok: true, fora: [], padroes };
  const lista = (arquivosMudados || []).filter(Boolean);
  const fora = raiz ? foraDoEscopoReal(raiz, lista, padroes).map((x) => x.arquivo) : lista.filter((a) => !dentroDoEscopo(a, padroes));
  return { ok: fora.length === 0, fora, padroes };
}

async function principal() {
  const env = process.env;
  const numero = numeroDaIssue({ branch: env.PR_BRANCH, corpoPR: env.PR_CORPO });
  if (!numero) { console.log("Nada a conferir: a entrega não está ligada a uma issue."); return 0; }
  const resp = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/issues/${numero}`, {
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (!resp.ok) { console.log(`Não consegui ler a issue #${numero} (erro ${resp.status}).`); return 1; }
  const issue = await resp.json();
  const texto = escopoDaIssue(issue.body || "");
  if (!texto) { console.log(`Nada a conferir: a issue #${numero} não tem a linha "Escopo:".`); return 0; }
  const base = String(env.BASE_SHA || "");
  if (!/^[0-9a-f]{7,64}$/i.test(base)) { console.log("BASE_SHA inválido."); return 1; }
  const arquivos = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  const r = conferir(arquivos, texto, { raiz: process.cwd() });
  if (r.motivo) { console.log(`O escopo da issue #${numero} está inválido: ${r.motivo}`); return 1; }
  if (r.ok) { console.log(`Escopo ok: ${arquivos.length} arquivo(s), todos dentro de ${r.padroes.join(", ")}.`); return 0; }
  console.log(`Recusado: ${r.fora.length} arquivo(s) fora do escopo da issue #${numero} (${r.padroes.join(", ")}):`);
  for (const f of r.fora) console.log(`  - ${f}`);
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().then((c) => process.exit(c), (e) => { console.log(`Erro: ${e.message}`); process.exit(1); });
}
