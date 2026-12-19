// Verificador de dados pessoais: roda antes de cada commit (.githooks/pre-commit) e no CI.
//
//   node ferramentas/verificar.mjs --staged         só o que vai entrar no commit (pre-commit)
//   node ferramentas/verificar.mjs --tudo           todos os arquivos do repositório E o histórico (CI)
//   opções: --sem-gitleaks (o gitleaks roda à parte, como no CI)
//
// Barra o commit (sai com 1) e diz o porquê quando acha:
//   1. arquivo que nunca deve entrar: qualquer coisa em local/, fila, lições, eventos, projetos.json de verdade...;
//   2. padrão genérico: pasta de usuário do Windows, CNPJ, CPF, e-mail (fora os anônimos e os de exemplo);
//   3. TERMO PROIBIDO seu (nome de cliente, de projeto, caminho da sua máquina...). Os termos NÃO ficam no
//      repositório (ele é público): vêm de local/termos-proibidos.txt (um por linha; # comenta; "=Termo" = só com as mesmas maiúsculas) e da variável
//      TERMOS_PROIBIDOS (uma linha ou vírgula por termo; no CI, um segredo do GitHub). Maiúsculas e acentos
//      não importam;
//   4. segredo, pelo gitleaks. Ordem: o baixado no projeto (local/ferramentas/gitleaks, por
//      "npm run baixar-gitleaks"), o "gitleaks" do PATH e, por último, a imagem Docker zricethezav/gitleaks.
//      Sem nenhum dos três (por exemplo, Docker desligado), avisa "gitleaks indisponível" em vez de
//      acusar segredo.
// Numa pasta do .trabalho (git worktree), os termos e o gitleaks vêm do local/ da pasta principal.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXE_GITLEAKS } from "./baixar-gitleaks.mjs";
import { pastaLocal } from "./pasta-local.mjs";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const MODO = args.has("--tudo") ? "tudo" : "staged";

const git = (a, opc = {}) => spawnSync("git", a, { cwd: RAIZ, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...opc });
// Comando do git que o verificador PRECISA: se falhar, o verificador para e barra (nunca trata como "nada a conferir").
class GitFalhou extends Error {}
function gitOuFalha(a, opc = {}) {
  const r = git(a, opc);
  if (r.error || r.status !== 0) {
    const motivo = r.error ? r.error.message : String(r.stderr || "").trim().split("\n").slice(-2).join(" ") || `saiu com ${r.status}`;
    throw new GitFalhou(`o comando "git ${a.slice(0, 2).join(" ")}" falhou: ${String(motivo).slice(0, 300)}`);
  }
  return r.stdout;
}
const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// 1. Arquivos que nunca entram (o .gitignore já os deixa de fora; isto pega o "git add -f").
export const PROIBIDOS = [
  /^local\//, /(^|\/)dados\//, /\.jsonl$/i, /(^|\/)eventos[^/]*\.json$/i, /(^|\/)projetos\.json$/,
  /(^|\/)FILA_ATUAL\.md$/, /(^|\/)DESCOBERTAS\.md$/, /(^|\/)CONTROLE\.md$/, /(^|\/)PASSAGEM\.md$/,
  /(^|\/)config\.json$/, /(^|\/)robo_settings\.json$/, /(^|\/)termos-proibidos\.txt$/, /\.env(\..*)?$/,
];

// 2. Padrões genéricos. Os "permitidos" são exemplos e endereços anônimos.
export const PADROES = [
  { nome: "pasta de usuário do Windows", re: /\b[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2}(?![.<]|(exemplo|usuario|voce|nome|x)\b)[^\\/\s"'`]+/gi },
  // A mesma pasta escrita do jeito do Git Bash (letra do disco como pasta) e do WSL (/mnt/letra/...).
  { nome: "pasta de usuário do Windows (Git Bash/WSL)", re: /(?<![\w.])\/(?:mnt\/)?[a-z]\/Users\/(?![.<]|(exemplo|usuario|voce|nome|x)\b)[^\/\s"'`]+/gi },
  { nome: "pasta de usuário do Mac/Linux", re: /(?<![\w.])\/(Users|home)\/(?![.<]|(exemplo|usuario|voce|nome|runner|x)\b)[a-z0-9._-]+/gi },
  { nome: "CNPJ", re: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g },
  { nome: "CPF", re: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g },
  { nome: "e-mail", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g,
    permitido: (m) => /@(users\.noreply\.github\.com|github\.com|anthropic\.com|example\.(com|org)|exemplo\.(com|com\.br))$/i.test(m) },
];

// 3. Termos proibidos (fora do repositório).
export function lerTermos(raiz = RAIZ, env = process.env) {
  const termos = [];
  const arq = path.join(pastaLocal(raiz), "termos-proibidos.txt");
  // O arquivo pode ter sido salvo em UTF-16 (o ">" do PowerShell antigo grava assim): decodifica antes de ler os termos.
  if (fs.existsSync(arq)) for (const l of decodificar(fs.readFileSync(arq), true).split(/\r?\n/)) { const t = l.trim(); if (t && !t.startsWith("#")) termos.push(t); }
  for (const t of String(env.TERMOS_PROIBIDOS || "").split(/[\n,]/)) if (t.trim()) termos.push(t.trim());
  return [...new Set(termos)].filter((t) => t.length >= 3);
}

export function achados(texto, termos, onde) {
  const r = [];
  for (const p of PADROES)
    for (const m of texto.matchAll(p.re)) if (!p.permitido?.(m[0])) r.push(`${onde}: ${p.nome} (${resumo(m[0])})`);
  const plano = semAcento(texto);
  for (const t of termos) {
    // Palavra inteira: "lua" não barra "luar". Termo começando com "=" vale só com as mesmas
    // maiúsculas e acentos ("=Lua" barra "Lua", mas não "lua").
    if (t.startsWith("=")) {
      const exato = t.slice(1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (exato && new RegExp(`(?<![\\p{L}\\p{N}])${exato}(?![\\p{L}\\p{N}])`, "u").test(texto)) r.push(`${onde}: termo proibido "${resumo(t.slice(1))}"`);
      continue;
    }
    const re = new RegExp(`(?<![a-z0-9])${semAcento(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`);
    if (re.test(plano)) r.push(`${onde}: termo proibido "${resumo(t)}"`);
  }
  return r;
}
// Mostra só o começo: a mensagem de erro não deve espalhar o dado de novo.
const resumo = (s) => (s.length <= 6 ? s[0] + "…" : s.slice(0, 4) + "…");

/**
 * Texto de um arquivo. UTF-16 (com marca no começo, ou com um byte zero a cada dois, como o ">" do PowerShell antigo
 * grava) é decodificado e conferido como qualquer outro. Arquivo com byte zero que não é UTF-16 é binário:
 * comoTexto=false devolve "" (imagem, ícone...), comoTexto=true lê assim mesmo.
 */
export function decodificar(b, comoTexto = false) {
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString("utf16le");
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2)).swap16().toString("utf16le");
  if (!b.includes(0)) return b.toString("utf8");
  const n = Math.min(b.length - (b.length % 2), 4096);
  let par = 0, impar = 0;
  for (let i = 0; i < n; i += 2) { if (b[i] === 0) par++; if (b[i + 1] === 0) impar++; }
  const metade = n / 2;
  if (metade >= 4 && impar >= metade * 0.6 && par <= metade * 0.1) return b.subarray(0, b.length - (b.length % 2)).toString("utf16le");
  if (metade >= 4 && par >= metade * 0.6 && impar <= metade * 0.1) return Buffer.from(b.subarray(0, b.length - (b.length % 2))).swap16().toString("utf16le");
  return comoTexto ? b.toString("utf8") : "";
}

function arquivosParaOlhar() {
  if (MODO === "tudo") return gitOuFalha(["ls-files", "-z"]).split("\0").filter(Boolean).map((f) => ({ f, texto: () => lerSeguro(path.join(RAIZ, f)) }));
  return gitOuFalha(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"]).split("\0").filter(Boolean)
    .map((f) => ({ f, texto: () => decodificar(gitOuFalha(["show", `:${f}`], { encoding: "buffer" }), true) }));
}
// Arquivo listado pelo git que não está na pasta (apagado sem commit): não há o que conferir nele.
function lerSeguro(abs) { let b; try { b = fs.readFileSync(abs); } catch { return ""; } return decodificar(b); }

function gitleaks() {
  const alvo = MODO === "tudo" ? ["git", "--no-banner", "--redact"] : ["git", "--pre-commit", "--staged", "--no-banner", "--redact"];
  // 1º o baixado no projeto; 2º o do PATH; 3º o Docker.
  let r = { error: true };
  if (fs.existsSync(EXE_GITLEAKS)) r = spawnSync(EXE_GITLEAKS, [...alvo, RAIZ], { encoding: "utf8" });
  if (r.error) r = spawnSync("gitleaks", [...alvo, RAIZ], { encoding: "utf8" });
  if (r.error) {
    // Sem o programa: tenta a imagem Docker oficial (só leitura).
    r = spawnSync("docker", ["run", "--rm", "-v", `${RAIZ}:/repo:ro`, "zricethezav/gitleaks:latest", ...alvo, "/repo"], { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
    // Docker fora do ar ou sem a imagem: o "docker run" sai com 125 (o gitleaks, quando acha segredo, sai com 1).
    // Isso é "gitleaks indisponível", nunca "segredo encontrado".
    if (r.error || r.status === 125 || /docker API|daemon|Cannot connect|error during connect|not found/i.test(r.stderr || ""))
      return { ok: null, msg: "gitleaks indisponível: rode \"npm run baixar-gitleaks\" (fica em local/, fora do git) ou ligue o Docker" };
  }
  return { ok: r.status === 0, msg: ((r.stdout || "") + (r.stderr || "")).trim().split("\n").slice(-6).join("\n") };
}

export function main() {
  const termos = lerTermos();
  const problemas = [];
  try {
    for (const { f, texto } of arquivosParaOlhar()) {
      const norm = f.replace(/\\/g, "/");
      if (PROIBIDOS.some((re) => re.test(norm)) && !/\.exemplo\./.test(norm)) { problemas.push(`${norm}: este arquivo é local e nunca vai para o repositório`); continue; }
      problemas.push(...achados(norm + "\n" + texto(), termos, norm));
    }
    if (MODO === "tudo") {
      const hist = gitOuFalha(["log", "--all", "-p", "--format=%an%n%ae%n%cn%n%ce%n%B"]);
      for (const a of achados(hist, termos, "histórico do git")) problemas.push(a);
    }
  } catch (e) {
    if (!(e instanceof GitFalhou)) throw e;
    // Sem o git não dá para saber o que vai entrar: barra, em vez de dizer "ok" sem ter conferido nada.
    console.error(`\nVERIFICADOR: não consegui conferir (${e.message}).\nNada foi conferido, então o commit fica barrado. Resolva o erro do git e tente de novo.`);
    return 1;
  }
  if (!args.has("--sem-gitleaks")) {
    const g = gitleaks();
    if (g.ok === false) problemas.push(`gitleaks achou possível segredo:\n${g.msg}`);
    if (g.ok === null) {
      if (process.env.VERIFICAR_SEM_GITLEAKS === "1") console.error(`aviso: ${g.msg}; seguindo sem ele (VERIFICAR_SEM_GITLEAKS=1).`);
      else problemas.push(`${g.msg}. Para seguir assim mesmo: VERIFICAR_SEM_GITLEAKS=1`);
    }
  }
  if (!termos.length) console.error("aviso: nenhum termo proibido configurado (local/termos-proibidos.txt ou TERMOS_PROIBIDOS).");
  if (problemas.length) {
    console.error(`\nVERIFICADOR: commit barrado (${problemas.length} problema(s)):`);
    for (const p of [...new Set(problemas)].slice(0, 50)) console.error("  - " + p);
    console.error("\nTire o dado do arquivo (ou o arquivo do commit) e tente de novo.");
    return 1;
  }
  console.log(`VERIFICADOR: ok (${MODO === "tudo" ? "repositório e histórico" : "arquivos do commit"}, ${termos.length} termo(s) proibido(s) conferido(s)).`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
