import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { portaLivre } from "./porta_livre.mjs";
const PORTA = await portaLivre();
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rev-robo-"));
const robo = path.join(tmp, "robo"); fs.mkdirSync(robo);
process.env.ROBO_DADOS = robo; // dados do teste ficam na pasta temporária
for (const f of ["caminhos.mjs", "escalonador.mjs", "config.mjs", "robo_app.mjs", "modelos.mjs", "travas.mjs", "escopo.mjs", "memoria.mjs", "trava.mjs"]) fs.copyFileSync(path.join(R, f), path.join(robo, f));
fs.writeFileSync(path.join(robo, "config.json"), JSON.stringify({ pastaBase: "..", porta: PORTA, intervaloSegundos: 3600 }));
fs.writeFileSync(path.join(robo, "PAUSAR"), "");
const g = (cwd, ...a) => { const r = spawnSync("git", a, { cwd, encoding: "utf8" }); return (r.stdout || "").trim(); };
// remoto bare + clone com branch de trabalho já publicada
// Igual à nuvem: o Claude Code liga safe.bareRepository=explicit, e aí o git não entra num repositório "bare"
// só pela pasta. Os testes ligam o mesmo aqui e leem o remoto com --git-dir.
{ const n = Number(process.env.GIT_CONFIG_COUNT) || 0; process.env[`GIT_CONFIG_KEY_${n}`] = "safe.bareRepository"; process.env[`GIT_CONFIG_VALUE_${n}`] = "explicit"; process.env.GIT_CONFIG_COUNT = String(n + 1); }
const remoto = path.join(tmp, "remoto.git"); spawnSync("git", ["init", "-q", "--bare", "-b", "main", remoto]);
const proj = path.join(tmp, "Proj");
spawnSync("git", ["clone", "-q", remoto, proj]);
for (const [k, v] of [["user.name", "t"], ["user.email", "t@t"]]) g(proj, "config", k, v);
fs.writeFileSync(path.join(proj, "a.txt"), "linha 1\nlinha 2\n"); g(proj, "add", "."); g(proj, "commit", "-qm", "base"); g(proj, "push", "-q", "-u", "origin", "HEAD:main");
g(proj, "switch", "-q", "-c", "feature"); g(proj, "push", "-q", "-u", "origin", "feature");
const antes = g(proj, "rev-parse", "HEAD");
fs.writeFileSync(path.join(proj, "a.txt"), "linha 1\nlinha 2 corrigida\nlinha 3\n"); g(proj, "commit", "-qam", "corrige a linha 2");
const depois = g(proj, "rev-parse", "HEAD");
// segunda pasta: branch nova sem upstream
const proj2 = path.join(tmp, "Proj2"); spawnSync("git", ["clone", "-q", remoto, proj2]);
for (const [k, v] of [["user.name", "t"], ["user.email", "t@t"]]) g(proj2, "config", k, v);
g(proj2, "switch", "-q", "-c", "nova"); fs.writeFileSync(path.join(proj2, "b.txt"), "x\n"); g(proj2, "add", "."); g(proj2, "commit", "-qm", "novo arquivo");
// terceira: na main
const proj3 = path.join(tmp, "Proj3"); spawnSync("git", ["clone", "-q", remoto, proj3]);

// quarta: upstream aponta para origin/main e push.default=upstream (um "git push" simples iria para a main)
const proj4 = path.join(tmp, "Proj4"); spawnSync("git", ["clone", "-q", remoto, proj4]);
for (const [k, v] of [["user.name", "t"], ["user.email", "t@t"], ["push.default", "upstream"]]) g(proj4, "config", k, v);
g(proj4, "switch", "-q", "-c", "fase"); g(proj4, "branch", "--set-upstream-to=origin/main");
fs.writeFileSync(path.join(proj4, "f.txt"), "fase\n"); g(proj4, "add", "."); g(proj4, "commit", "-qm", "trabalho da fase");
const FILA = path.join(robo, "FILA_ATUAL.md");
fs.writeFileSync(FILA, `# fila
- [~] T1 | ALTA | Area: banco | Depende: nenhuma | Pasta: Proj | Corrigir a linha dois do arquivo
  - NOTA: commit ${depois.slice(0, 7)} corrige a linha 2
- [~] T2 | ALTA | Area: front | Depende: nenhuma | Pasta: Proj2 | Criar arquivo b
  - NOTA: commit abc1234 x
- [~] T3 | BAIXA | Area: ops | Depende: nenhuma | Pasta: Proj3 | Tarefa na main
  - NOTA: commit abc1234 x
- [~] T5 | ALTA | Area: fase | Depende: nenhuma | Pasta: Proj4 | Tarefa com upstream na main
  - NOTA: commit abc1234 x
- [ ] T4 | BAIXA | Area: banco | Depende: T1 | Pasta: Proj | Depois da T1
`);
fs.mkdirSync(path.join(robo, "diario"));
fs.writeFileSync(path.join(robo, "diario", "T1_2026-12-17.json"), JSON.stringify({ tarefa: "T1", pasta: "Proj", resultado: "ok", minutos: 3.2, fim: Date.now(), vigiaBarrou: 1, commit: depois.slice(0, 7) + " corrige", headAntes: antes, headDepois: depois, respostaFinal: ["feito", "RESULTADO: OK"] }));

const app = spawn(process.execPath, [path.join(robo, "robo_app.mjs")], { cwd: robo, stdio: "pipe" });
let saida = ""; app.stdout.on("data", (d) => (saida += d)); app.stderr.on("data", (d) => (saida += d));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const conf = (nome, ok, extra = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${nome}${ok ? "" : "  " + extra}`);
const U = `http://127.0.0.1:${PORTA}`;
const fila = () => fs.readFileSync(FILA, "utf8");
let token, pag;
async function pagina() { pag = await (await fetch(U + "/")).text(); token = pag.match(/name="token" value="([0-9a-f]+)"/)[1]; return pag; }
async function post(rota, campos) {
  const b = new URLSearchParams({ token, ...campos });
  const r = await fetch(U + rota, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: U }, body: b });
  await pagina();
  const av = pag.match(/<div class="aviso (bom|mau)">([^<]*)<\/div>/);
  return { status: r.status, aviso: av ? { ok: av[1] === "bom", texto: av[2] } : null };
}
try {
  await espera(2500); await pagina();
  const bloco = pag.slice(pag.indexOf("Revisar T1"), pag.indexOf("Revisar T2"));
  conf("T1 mostra revisão com 1 commit a enviar", /1 commit a enviar/.test(bloco) && bloco.includes("origin/feature"), bloco.slice(0, 400));
  conf("diff colorido com + e -", /<span class="dadd">\+linha 2 corrigida<\/span>/.test(bloco) && /<span class="ddel">-linha 2<\/span>/.test(bloco));
  conf("diário aparece (vigia barrou 1x, resposta final)", /vigia barrou 1x/.test(bloco) && bloco.includes("RESULTADO: OK"));
  conf("botão de enviar presente na T1", bloco.includes("Aprovar e enviar"));
  const b2 = pag.slice(pag.indexOf("Revisar T2"), pag.indexOf("Revisar T3"));
  conf("T2 sem upstream: avisa que o envio cria a branch", /ainda não existe no remoto/.test(b2) && b2.includes("Aprovar e enviar"));
  const b3 = pag.slice(pag.indexOf("Revisar T3"));
  conf("T3 na main: sem botão de enviar", !b3.slice(0, b3.indexOf("</tr>")).includes("Aprovar e enviar"));

  let r = await post("/tarefa/enviar", { id: "T1" });
  conf("enviar sem 'Revisei o diff' é recusado", r.aviso && !r.aviso.ok && g(tmp, "--git-dir=" + remoto, "rev-parse", "feature") === antes);
  r = await post("/tarefa/enviar", { id: "T3", conferi: "1" });
  conf("enviar da main é recusado", r.aviso && !r.aviso.ok && /main/.test(r.aviso.texto), JSON.stringify(r.aviso));
  fs.writeFileSync(path.join(proj, "sujo.txt"), "x");
  r = await post("/tarefa/enviar", { id: "T1", conferi: "1" });
  conf("enviar com pasta suja é recusado", r.aviso && !r.aviso.ok && /sem commit/.test(r.aviso.texto) && g(tmp, "--git-dir=" + remoto, "rev-parse", "feature") === antes);
  fs.unlinkSync(path.join(proj, "sujo.txt"));
  r = await post("/tarefa/enviar", { id: "T1", conferi: "1" });
  conf("enviar T1: push feito no remoto", r.aviso?.ok && g(tmp, "--git-dir=" + remoto, "rev-parse", "feature") === depois, JSON.stringify(r.aviso));
  conf("fila anota 'enviada' e T1 segue [~]", /- \[~\] T1[^\n]*\n  - NOTA: enviada \(push\) para origin\/feature/.test(fila()));
  conf("motivo vira 'falta o merge'", /falta o merge do PR/.test(pag));
  r = await post("/tarefa/enviar", { id: "T1", conferi: "1" });
  conf("enviar de novo: 'nada a enviar'", r.aviso && !r.aviso.ok && /nada a enviar/.test(r.aviso.texto));
  r = await post("/tarefa/enviar", { id: "T2", conferi: "1" });
  conf("T2 sem upstream: push -u cria a branch no remoto", r.aviso?.ok && g(tmp, "--git-dir=" + remoto, "rev-parse", "nova") === g(proj2, "rev-parse", "HEAD") && g(proj2, "rev-parse", "--abbrev-ref", "@{u}") === "origin/nova", JSON.stringify(r.aviso));
  conf("nenhum push forçado/main alterada", g(tmp, "--git-dir=" + remoto, "rev-parse", "main") === g(proj3, "rev-parse", "HEAD"));

  const mainAntes = g(tmp, "--git-dir=" + remoto, "rev-parse", "main");
  const b5 = pag.slice(pag.indexOf("Revisar T5"));
  conf("T5 (upstream na main): revisão não usa a main como referência", /ainda não existe no remoto/.test(b5.slice(0, 600)), b5.slice(0, 400));
  r = await post("/tarefa/enviar", { id: "T5", conferi: "1" });
  conf("T5: envio vai para origin/fase e a main do remoto NÃO muda", r.aviso?.ok && g(tmp, "--git-dir=" + remoto, "rev-parse", "main") === mainAntes && g(tmp, "--git-dir=" + remoto, "rev-parse", "fase") === g(proj4, "rev-parse", "HEAD"), JSON.stringify(r.aviso));
  r = await post("/tarefa/devolver", { id: "T1", comentario: "ok" });
  conf("devolver com ajuste curto é recusado", r.aviso && !r.aviso.ok && /- \[~\] T1/.test(fila()));
  r = await post("/tarefa/devolver", { id: "T1", comentario: "faltou validar a linha 3;\n cubra com teste" });
  conf("devolver: T1 volta a [ ] com AJUSTE", r.aviso?.ok && /- \[ \] T1[^\n]*\n  - AJUSTE: faltou validar a linha 3; cubra com teste \(devolvida em/.test(fila()), fila());
  r = await post("/tarefa/devolver", { id: "T1", comentario: "de novo não pode" });
  conf("devolver tarefa que não está [~] é recusado", r.aviso && !r.aviso.ok);
  conf("T1 volta a ser a próxima e T4 continua esperando T1", /T1<\/b>[\s\S]*?próxima/.test(pag) && /esperando T1/.test(pag));

  // o prompt do robô leva o ajuste
  const esc = await import("file:///" + path.join(robo, "escalonador.mjs").replace(/\\/g, "/") + "?x=" + Date.now());
  const t1 = esc.lerFila(FILA).tarefas.find((t) => t.id === "T1");
  conf("o parser lê o AJUSTE como anotação", t1.anotacoes[0]?.tipo === "AJUSTE" && t1.anotacoes.length === 3, JSON.stringify(t1.anotacoes));
} finally { app.kill(); if (/Error/i.test(saida)) console.log("--- saída do app:\n" + saida); }
