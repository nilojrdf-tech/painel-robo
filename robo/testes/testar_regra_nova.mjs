import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import { portaLivre } from "./porta_livre.mjs";
const PORTA = await portaLivre();
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "regra-"));
const robo = path.join(tmp, "robo"); fs.mkdirSync(robo);
process.env.ROBO_DADOS = robo; // dados do teste ficam na pasta temporária
for (const f of fs.readdirSync(R).filter((f) => f.endsWith(".mjs"))) fs.copyFileSync(path.join(R, f), path.join(robo, f));
fs.writeFileSync(path.join(robo, "config.json"), JSON.stringify({ pastaBase: "..", porta: PORTA, intervaloSegundos: 3600, permitirEnvio: false, detectarMergeMinutos: 0.0001 }));
const g = (cwd, ...a) => (spawnSync("git", a, { cwd, encoding: "utf8" }).stdout || "").trim();
const conf = (n, ok, x = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${n}${ok ? "" : "  " + String(x).slice(0, 400)}`);
// Igual à nuvem: o Claude Code liga safe.bareRepository=explicit, e aí o git não entra num repositório "bare"
// só pela pasta. Os testes ligam o mesmo aqui e leem o remoto com --git-dir.
{ const n = Number(process.env.GIT_CONFIG_COUNT) || 0; process.env[`GIT_CONFIG_KEY_${n}`] = "safe.bareRepository"; process.env[`GIT_CONFIG_VALUE_${n}`] = "explicit"; process.env.GIT_CONFIG_COUNT = String(n + 1); }
const remoto = path.join(tmp, "remoto.git"); spawnSync("git", ["init", "-q", "--bare", "-b", "main", remoto]);
const proj = path.join(tmp, "Proj"); spawnSync("git", ["clone", "-q", remoto, proj]);
g(proj, "config", "user.name", "t"); g(proj, "config", "user.email", "t@t");
fs.writeFileSync(path.join(proj, "a.txt"), "a"); g(proj, "add", "."); g(proj, "commit", "-qm", "base"); g(proj, "push", "-q", "origin", "HEAD:main");
g(proj, "switch", "-q", "-c", "feat"); fs.writeFileSync(path.join(proj, "a.txt"), "b"); g(proj, "commit", "-qam", "trabalho");
const hash = g(proj, "rev-parse", "--short", "HEAD");
const FILA = path.join(robo, "FILA_ATUAL.md");
fs.writeFileSync(FILA, `- [~] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | tarefa pronta\n  - NOTA: commit ${hash} trabalho\n- [ ] T2 | ALTA | Area: b | Depende: T1 | Pasta: Proj | depende da T1\n`);
fs.writeFileSync(path.join(robo, "PAUSAR"), "");
const app = spawn(process.execPath, [path.join(robo, "robo_app.mjs")], { cwd: robo, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const U = `http://127.0.0.1:${PORTA}`;
let pag = await (await fetch(U + "/")).text(); const token = pag.match(/name="token" value="([0-9a-f]+)"/)[1];
try {
  conf("rótulo 'esperando revisão' e sem botão de envio", /esperando revisão/.test(pag) && !/Aprovar e enviar/.test(pag) && /O envio pela tela está desligado/.test(pag));
  conf("sem botão Liberar antes do merge", !/acao" value="liberar"/.test(pag));
  const r = await fetch(U + "/tarefa/enviar", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: U }, body: new URLSearchParams({ token, id: "T1", conferi: "1" }) });
  pag = await (await fetch(U + "/")).text();
  conf("envio forçado pela rota é recusado e nada sobe", /envio pela tela está desligado/.test(pag) && !g(tmp, "--git-dir=" + remoto, "branch", "--list", "feat"));
  const esc = await import(pathToFileURL(path.join(robo, "escalonador.mjs")).href);
  conf("antes do merge: detector não marca nada", esc.detectarMerges(FILA).length === 0 && /- \[~\] T1/.test(fs.readFileSync(FILA, "utf8")));
  // a "revisão" junta por fora
  g(proj, "push", "-q", "origin", "feat:main");
  const lib = esc.detectarMerges(FILA);
  const f = fs.readFileSync(FILA, "utf8");
  conf("depois do merge por fora: T1 vira [x] sozinha (com fetch)", lib.join() === "T1" && /- \[x\] T1[^\n]*\n  - NOTA: merge detectado/.test(f), f);
  const av = esc.avaliar(esc.lerFila(FILA).tarefas, { checarPastas: false });
  conf("quem dependia da T1 fica pronta", av.avaliadas.find((x) => x.id === "T2").situacao === "pronta");
  // escopo: arquivo inexistente é recusado; arquivo existente, pasta e curinga passam
  const { escopoInexistente } = await import(pathToFileURL(path.join(robo, "escopo.mjs")).href);
  conf("escopo com arquivo inexistente é recusado", escopoInexistente(["a.txt", "nao/existe.py"], proj).join() === "nao/existe.py");
  conf("escopo com arquivo existente, pasta ou curinga é aceito", escopoInexistente(["a.txt", "novo/", "novo/**", "test_*.py", "x?.md"], proj).length === 0);
} finally { app.kill(); }
