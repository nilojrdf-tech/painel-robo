// Hook PreToolUse: bloqueia ações perigosas ANTES de acontecerem.
//  - Comandos de terminal destrutivos (sempre).
//  - No piloto automático (AUTOPILOTO=1): git push, merge de PR e qualquer edição em docs/
//    (o painel de implantação mora lá), salvo o arquivo que a tarefa permite (ROBO_PERMITE).
//  - No piloto automático com "Escopo:" na tarefa (ROBO_ESCOPO): edição fora do escopo.
// Mais robusto que a lista "deny", que compara só o começo do comando.
// Comandos passam por duas camadas: a leitura em palavras (programa e opções, mesmo com "git -C x", caminho,
// aspas ou .exe) e a lista de textos proibidos. Mensagem de commit entre aspas é texto, não comando.
import fs from "node:fs";
import { dentroDoEscopo, relativoNaRaiz, relativoReal } from "./escopo.mjs";

let entrada = {};
try { entrada = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch { process.exit(0); }

const ferramenta = String(entrada.tool_name ?? "");
const autopiloto = process.env.AUTOPILOTO === "1";

function bloquear(nome) {
  console.error(`[GUARDA] Bloqueado (${nome}). Não tente contornar; siga sem isso ou registre a necessidade para o usuário decidir.`);
  process.exit(2); // exit 2 = bloqueia a ferramenta e devolve a mensagem ao Claude
}

// ---------- edição de arquivos ----------
if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(ferramenta)) {
  if (!autopiloto) process.exit(0);
  const alvo = String(entrada.tool_input?.file_path ?? entrada.tool_input?.notebook_path ?? "");
  const raiz = process.env.CLAUDE_PROJECT_DIR || entrada.cwd || process.cwd();
  const aparente = relativoNaRaiz(raiz, alvo); // "/" sempre, letra do drive normalizada, "../" se fora
  // Fora da pasta de trabalho nunca, com ou sem "Escopo:" (e nem o "Permite:" libera): a tarefa é feita NESTA
  // pasta. Sem isto, tarefa sem Escopo podia editar a fila, a memória ou o checkout principal do projeto.
  if (aparente === ".." || aparente.startsWith("../") || aparente.startsWith("/") || /^[a-z]:/i.test(aparente))
    bloquear(`edição em ${alvo}: fora da pasta de trabalho desta tarefa`);
  // Caminho REAL: pasta intermediária que é link/junção para fora, link solto, "docs." (o Windows tira o ponto),
  // nome 8.3 e fluxo do NTFS ("a.txt:x") não passam. Daqui em diante vale o nome real.
  const real = relativoReal(raiz, alvo);
  if (!real.dentro) bloquear(`edição em ${alvo}: fora da pasta de trabalho desta tarefa (${real.motivo})`);
  const rel = real.rel;
  const permitidos = String(process.env.ROBO_PERMITE || "")
    .split(/[,;]/).map((s) => s.trim().split(/\s/)[0].replace(/\\/g, "/")).filter(Boolean);
  if (permitidos.some((p) => rel.toLowerCase() === p.toLowerCase())) process.exit(0);
  if (/^docs\//i.test(rel)) bloquear(`edição em ${rel}: docs e painel ficam fora das tarefas do robô, salvo "Permite:" na fila`);
  const escopo = String(process.env.ROBO_ESCOPO || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (escopo.length && !dentroDoEscopo(rel, escopo))
    bloquear(`edição em ${rel}: fora do escopo desta tarefa (${escopo.join(", ")}). Se precisar mesmo, termine com RESULTADO: BLOQUEADO e diga o arquivo`);
  process.exit(0);
}

// ---------- comandos de terminal ----------
const comando = String(entrada.tool_input?.command ?? "");
const PROIBIDOS = [
  [/\bgit\s+push\b[^\n]*(--force\b|--force-with-lease\b|\s-f\b|\s\+\S)/i, "git push forçado"],
  [/\bgit\s+reset\s+--hard\b/i, "git reset --hard"],
  [/\bgit\s+clean\s+-\w*f/i, "git clean -f"],
  [/\bgit\s+branch\s+-D\b/, "git branch -D"],
  [/\brm\s+(-\w*\s+)*-\w*[rR]/, "rm recursivo"],
  [/\bRemove-Item\b[^\n]*-Recurse\b/i, "Remove-Item -Recurse"],
  [/\b(rd|rmdir)\s+\/s\b/i, "rmdir /s"],
  [/\bDROP\s+(TABLE|DATABASE|SCHEMA)\b/i, "DROP TABLE/DATABASE"],
  [/\bTRUNCATE\s+TABLE\b/i, "TRUNCATE TABLE"],
];
if (autopiloto) {
  PROIBIDOS.push([/\bgit\s+push\b/i, "git push (proibido no piloto automático)"]);
  PROIBIDOS.push([/\bgh\s+pr\s+merge\b/i, "gh pr merge (proibido no piloto automático)"]);
}

// 1ª camada: lê o comando em palavras, como o shell faz (aspas, separadores), e olha o programa e as opções.
// Pega o que a lista acima, que compara o texto, deixa passar: "git -C x push", "git.exe push", "git" entre
// aspas ou com caminho, "gh -R dono/repo pr merge", "gh api .../merge", "git send-pack", "git reset -q --hard",
// "git clean -d --force", "rm pasta -rf", "rm --recursive"...
const HEREDOC_DE_COMMIT = /^"\$\(cat <<-?[ \t]*'(\w+)'[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\1[ \t]*\r?\n\s*\)"/; // -m "$(cat <<'EOF' ... EOF )"

/** Comandos simples do texto; cada um é uma lista de palavras { v, ini, fim, trechos, solto, tipo, expande }. */
function lerComandos(texto) {
  const comandos = [[]], heredocs = [];
  let p = null, i = 0, ambiguo = false; // ambiguo = bash e PowerShell podem ler as aspas de jeitos diferentes
  const palavra = () => (p ??= { v: "", ini: i, fim: i, trechos: 0, solto: false, tipo: null, expande: false });
  const fechar = () => { if (p) { p.fim = i; comandos.at(-1).push(p); p = null; } };
  const quebra = (k) => (texto[k] === "\n" ? 1 : texto.startsWith("\r\n", k) ? 2 : 0);
  while (i < texto.length) {
    const c = texto[i];
    if (c === "'") { // aspas simples: tudo literal
      let f = texto.indexOf("'", i + 1); if (f < 0) f = texto.length;
      palavra(); p.v += texto.slice(i + 1, f); p.trechos++; p.tipo = "'"; i = f + 1; continue;
    }
    if (c === '"') {
      const h = HEREDOC_DE_COMMIT.exec(texto.slice(i));
      // Só vale se o corpo não tem outra linha com o delimitador (senão o resto seria comando, não texto).
      if (h && !new RegExp("(^|\\n)[ \\t]*" + h[1] + "[ \\t]*\\r?(\\n|$)").test(h[2])) {
        palavra(); p.v += h[2]; p.trechos++; p.tipo = "heredoc"; heredocs.push([i, i + h[0].length]); i += h[0].length; continue;
      }
      let f = i + 1, v = "";
      while (f < texto.length && texto[f] !== '"') { if (texto[f] === "\\" && f + 1 < texto.length && '"\\$`'.includes(texto[f + 1])) f++; v += texto[f]; f++; }
      palavra(); p.v += v; p.trechos++; p.tipo = '"'; i = f + 1;
      if (/[$`]/.test(v)) p.expande = true; // $(...) e crase rodam comando dentro de aspas duplas
      if (/`|<</.test(v)) ambiguo = true;
      continue;
    }
    if ((c === "\\" || c === "`") && quebra(i + 1)) { if (c === "`") ambiguo = true; fechar(); i += 1 + quebra(i + 1); continue; } // linha que continua na de baixo
    if (c === "\\" && (texto[i + 1] === '"' || texto[i + 1] === "'")) { palavra(); p.v += texto[i + 1]; p.solto = true; i += 2; continue; }
    if (c === " " || c === "\t") { fechar(); i++; continue; }
    if (";|&\n\r()`".includes(c)) { fechar(); if (comandos.at(-1).length) comandos.push([]); if (c === "`") ambiguo = true; i++; continue; }
    if ((c === "#" && !p) || (c === "<" && texto[i + 1] === "<")) ambiguo = true; // comentário ou heredoc fora do formato conhecido
    palavra(); p.v += c; p.solto = true; if (c === "$") p.expande = true; i++;
  }
  fechar();
  let resto = texto; for (const [a, b] of [...heredocs].reverse()) resto = resto.slice(0, a) + resto.slice(b);
  if (/[$@\\]['"]/.test(resto)) ambiguo = true; // $'...', @'...'@ (PowerShell) e \" mudam onde a aspa fecha
  return { comandos, ambiguo };
}

const nomeDoPrograma = (w) => w.replace(/^[{(]+/, "").split(/[\\/]/).pop().replace(/\.(exe|cmd|bat)$/i, "").toLowerCase();
const ehPrograma = (w, nome) => nomeDoPrograma(w) === nome || nomeDoPrograma(w.replace(/\\/g, "")) === nome;
const GIT_OPCAO_COM_VALOR = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env"]);
const GH_OPCAO_COM_VALOR = new Set(["-R", "--repo", "--hostname"]);
const NA_FRENTE_DO_GIT = new Set(["rtk", "proxy", "sudo", "env", "command", "time", "nohup", "winpty"]);

function regraGit(args) {
  let k = 0;
  while (k < args.length && args[k].startsWith("-")) k += GIT_OPCAO_COM_VALOR.has(args[k]) ? 2 : 1; // opções antes do subcomando
  const sub = (args[k] || "").toLowerCase(), depois = args.slice(k + 1);
  const fim = depois.indexOf("--"), opcoes = fim < 0 ? depois : depois.slice(0, fim);
  const longa = (...nomes) => opcoes.some((a) => nomes.some((n) => a === n || a.startsWith(n + "=")));
  const curta = (letra) => opcoes.some((a) => /^-[a-zA-Z]+$/.test(a) && a.includes(letra));
  if (sub === "push") {
    if (autopiloto) return "git push (proibido no piloto automático)";
    if (longa("--force", "--force-with-lease") || curta("f") || depois.some((a) => /^\+\S/.test(a))) return "git push forçado";
  }
  if (sub === "send-pack" && autopiloto) return "git send-pack (proibido no piloto automático)";
  if (sub === "reset" && longa("--hard")) return "git reset --hard";
  if (sub === "clean" && (longa("--force") || curta("f"))) return "git clean -f";
  if (sub === "branch" && (curta("D") || ((longa("--delete") || curta("d")) && (longa("--force") || curta("f"))))) return "git branch -D";
  return null;
}

function regraGh(args) {
  if (!autopiloto) return null;
  const nomes = []; // o que não é opção nem valor de opção: "pr", "merge", "3"...
  for (let k = 0; k < args.length; k++) { if (GH_OPCAO_COM_VALOR.has(args[k])) k++; else if (!args[k].startsWith("-")) nomes.push(args[k].toLowerCase()); }
  if (nomes[0] === "pr" && nomes[1] === "merge") return "gh pr merge (proibido no piloto automático)";
  if (nomes[0] === "api" && args.some((a) => /\/merges?(?:[/?#]|$)|mergePullRequest|enablePullRequestAutoMerge/i.test(a))) return "gh api de merge (proibido no piloto automático)";
  return null;
}

function regraRm(args) {
  const fim = args.indexOf("--"), opcoes = fim < 0 ? args : args.slice(0, fim);
  return opcoes.some((a) => a === "--recursive" || /^-[a-zA-Z]*[rR][a-zA-Z]*$/.test(a)) ? "rm recursivo" : null;
}

/** Barra o que for proibido e devolve os trechos [ini, fim) que são só TEXTO de mensagem de commit. */
function analisar(texto, nivel = 0) {
  const { comandos, ambiguo } = lerComandos(texto);
  const mensagens = [];
  for (const palavras of comandos) {
    const v = palavras.map((x) => x.v);
    const iGit = v.findIndex((w) => ehPrograma(w, "git"));
    const gitNaFrente = iGit >= 0 && v.slice(0, iGit).every((w) => NA_FRENTE_DO_GIT.has(w.toLowerCase()) || /^\w+=/.test(w));
    palavras.forEach((x, k) => {
      // Mensagem de commit (git ... -m "texto"): é texto, não comando. Só quando não há dúvida de como o shell
      // lê: o git é o programa, a mensagem é UM trecho entre aspas e nada nela roda ($(...), crase).
      x.mensagem = !ambiguo && gitNaFrente && k > iGit + 1 && !palavras[k - 1].trechos && /^(-[a-zA-Z]*m|--message)$/.test(v[k - 1])
        && x.trechos === 1 && !x.solto && (x.tipo === "'" || x.tipo === "heredoc" || (x.tipo === '"' && !x.expande));
      if (x.mensagem) mensagens.push([x.ini, x.fim]);
      else if (x.trechos && /\s/.test(x.v) && nivel < 3) analisar(x.v, nivel + 1); // bash -c "...", powershell -Command "..."
    });
    v.forEach((w, k) => {
      if (palavras[k].mensagem) return;
      const args = v.filter((_, j) => j > k && !palavras[j].mensagem);
      const motivo = ehPrograma(w, "git") ? regraGit(args) : ehPrograma(w, "gh") ? regraGh(args) : ehPrograma(w, "rm") ? regraRm(args) : null;
      if (motivo) bloquear(motivo);
    });
  }
  return mensagens;
}

// 2ª camada: a lista de sempre, sobre o texto do comando sem as mensagens de commit (um commit que só
// CITA "git push" ou "DROP TABLE" na mensagem não é barrado).
let textoDasRegras = comando;
for (const [ini, fim] of analisar(comando).reverse()) textoDasRegras = textoDasRegras.slice(0, ini) + "''" + textoDasRegras.slice(fim);
for (const [regex, nome] of PROIBIDOS) if (regex.test(textoDasRegras)) bloquear(nome);
process.exit(0);
