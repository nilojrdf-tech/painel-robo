// Auditoria do guarda (gancho PreToolUse): o que ele deixava passar e o que barrava sem precisar.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const conf = (n, ok, x = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${n}${ok ? "" : "  " + String(x).slice(0, 400)}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "auditoria-guarda-"));
const proj = path.join(tmp, "projeto", ".trabalho", "tarefa"); fs.mkdirSync(proj, { recursive: true });
const GUARDA = path.join(R, "guarda_comandos.mjs");
const chamar = (entrada, env) => spawnSync(process.execPath, [GUARDA], { encoding: "utf8", input: JSON.stringify({ cwd: proj, ...entrada }),
  env: { ...process.env, CLAUDE_PROJECT_DIR: proj, AUTOPILOTO: "1", ROBO_ESCOPO: "", ROBO_PERMITE: "", ...env } }).status;

// F. Edição que sai da pasta de trabalho é barrada mesmo em tarefa SEM Escopo.
const editar = (arquivo, env) => chamar({ tool_name: "Edit", tool_input: { file_path: arquivo } }, env);
conf("F. sem Escopo: arquivo do checkout principal (fora da pasta) é barrado", editar(path.join(tmp, "projeto", "README.md")) === 2);
conf("F. sem Escopo: caminho relativo com ../ é barrado", editar("../../local/robo/FILA_ATUAL.md") === 2);
conf("F. sem Escopo: Write fora também", chamar({ tool_name: "Write", tool_input: { file_path: path.join(tmp, "outro.txt") } }) === 2);
conf("F. nem o Permite libera o que está fora da pasta", editar("../fora.md", { ROBO_PERMITE: "../fora.md" }) === 2);
conf("F. dentro da pasta continua passando (absoluto e relativo)", editar(path.join(proj, "src", "a.txt")) === 0 && editar("src/a.txt") === 0);
conf("F. fora do piloto automático nada muda", editar(path.join(tmp, "outro.txt"), { AUTOPILOTO: "" }) === 0);

fs.rmSync(tmp, { recursive: true, force: true });
