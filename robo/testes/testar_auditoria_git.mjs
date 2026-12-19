// Auditoria da fila de tarefas: defeitos que só aparecem com git de verdade e com uma rodada do robô
// (Claude falso). Cada bloco é um achado, com o teste que falhava antes da correção.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const S = path.dirname(fileURLToPath(import.meta.url)); // pasta dos testes (Claude falso)
const FALSO = path.join(S, "claude_falso.mjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "auditoria-git-"));
const robo = path.join(tmp, "robo"); fs.mkdirSync(robo);
process.env.ROBO_DADOS = robo; // dados do teste ficam na pasta temporária
for (const f of fs.readdirSync(R).filter((f) => f.endsWith(".mjs"))) fs.copyFileSync(path.join(R, f), path.join(robo, f));
fs.writeFileSync(path.join(robo, "robo_settings.json"), "{}");
fs.writeFileSync(path.join(robo, "config.json"), JSON.stringify({ pastaBase: "..", maxCiclos: 2, detectarMergeMinutos: 0 }));
const g = (cwd, ...a) => { const r = spawnSync("git", a, { cwd, encoding: "utf8" }); return (r.stdout || "").trim(); };
const conf = (nome, ok, extra = "") => { console.log(`${ok ? "OK    " : "FALHOU"} ${nome}${ok ? "" : "  " + String(extra).slice(0, 600)}`); };

// remoto + clones (um "de fora", que mexe na main, e as pastas de trabalho)
const remoto = path.join(tmp, "remoto.git"); spawnSync("git", ["init", "-q", "--bare", "-b", "main", remoto]);
const clonar = (nome) => { const d = path.join(tmp, nome); spawnSync("git", ["clone", "-q", remoto, d]); g(d, "config", "user.name", "t"); g(d, "config", "user.email", "t@t"); return d; };
const outro = clonar("Outro");
fs.mkdirSync(path.join(outro, "src")); fs.writeFileSync(path.join(outro, "src", "a.txt"), "base\n");
g(outro, "add", "-A"); g(outro, "commit", "-qm", "base"); g(outro, "push", "-q", "-u", "origin", "HEAD:main");
const proj = clonar("Proj"); g(proj, "switch", "-q", "-c", "feature");

const FILA = path.join(robo, "FILA_ATUAL.md");
function rodar(fila, modo, extraEnv = {}) {
  fs.writeFileSync(FILA, `# fila\n${fila}\n`);
  const r = spawnSync(process.execPath, [path.join(robo, "empurrar_claude.mjs")], { cwd: robo, encoding: "utf8", timeout: 120000,
    env: { ...process.env, FILA, CLAUDE_CMD: `node "${FALSO}"`, FAKE_MODO: modo, ...extraEnv } });
  const diarios = fs.existsSync(path.join(robo, "diario")) ? fs.readdirSync(path.join(robo, "diario")).sort() : [];
  const d = diarios.length ? JSON.parse(fs.readFileSync(path.join(robo, "diario", diarios.at(-1)), "utf8")) : null;
  fs.rmSync(path.join(robo, "diario"), { recursive: true, force: true });
  return { fila: fs.readFileSync(FILA, "utf8"), saida: r.stdout + r.stderr, d, status: r.status };
}

// B. Cota do plano esgotada é problema de ambiente: encerra a rodada e NÃO marca [!] em cascata.
const duas = "- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Primeira tarefa da fila\n- [ ] T2 | ALTA | Area: b | Depende: nenhuma | Pasta: Proj | Segunda tarefa, de outra área";
for (const [modo, texto] of [["limite", "hit your session limit"], ["limite_semana", "Weekly limit"], ["limite_json", "hit your limit"]]) {
  const r = rodar(duas, modo);
  conf(`B. limite do plano (${modo}) para a rodada sem marcar [!]`, r.status === 1 && /- \[ \] T1/.test(r.fila) && /- \[ \] T2/.test(r.fila) && !/MOTIVO/.test(r.fila) && r.saida.includes(`problema de ambiente (${texto}`), r.fila + r.saida.slice(-300));
}

fs.rmSync(tmp, { recursive: true, force: true });
