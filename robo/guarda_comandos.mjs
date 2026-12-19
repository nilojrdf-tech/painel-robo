// Hook PreToolUse: bloqueia ações perigosas ANTES de acontecerem.
//  - Comandos de terminal destrutivos (sempre).
//  - No piloto automático (AUTOPILOTO=1): git push, merge de PR e qualquer edição em docs/
//    (o painel de implantação mora lá), salvo o arquivo que a tarefa permite (ROBO_PERMITE).
//  - No piloto automático com "Escopo:" na tarefa (ROBO_ESCOPO): edição fora do escopo.
// Mais robusto que a lista "deny", que compara só o começo do comando.
import fs from "node:fs";
import { dentroDoEscopo, relativoNaRaiz } from "./escopo.mjs";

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
  const rel = relativoNaRaiz(raiz, alvo); // "/" sempre, letra do drive normalizada, "../" se fora
  // Fora da pasta de trabalho nunca, com ou sem "Escopo:" (e nem o "Permite:" libera): a tarefa é feita NESTA
  // pasta. Sem isto, tarefa sem Escopo podia editar a fila, a memória ou o checkout principal do projeto.
  if (rel === ".." || rel.startsWith("../") || rel.startsWith("/") || /^[a-z]:/i.test(rel))
    bloquear(`edição em ${alvo}: fora da pasta de trabalho desta tarefa`);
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
for (const [regex, nome] of PROIBIDOS) if (regex.test(comando)) bloquear(nome);
process.exit(0);
