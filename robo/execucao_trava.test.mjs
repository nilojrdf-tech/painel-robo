// Regressão: trava de execução do robô (uma instância por vez) e --simular sem efeitos.
// Dados temporários, projeto de teste com git init e Claude falso: nenhuma tarefa real é tocada.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ROBO = path.join(AQUI, "empurrar_claude.mjs");
const FALSO = path.join(AQUI, "testes", "claude_falso.mjs");
const FILA_TXT = "# fila\n- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Tarefa de teste da trava\n";

function git(cwd, ...a) { return spawnSync("git", a, { cwd, encoding: "utf8" }); }

/** Pasta temporária: dados/ (ROBO_DADOS) e Proj/ (repositório git de teste). */
function montar() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "exec-trava-"));
  const dados = path.join(tmp, "dados"); fs.mkdirSync(dados);
  const proj = path.join(tmp, "Proj"); fs.mkdirSync(path.join(proj, "src"), { recursive: true });
  git(proj, "init", "-q", "-b", "main"); git(proj, "config", "user.name", "t"); git(proj, "config", "user.email", "t@t");
  fs.writeFileSync(path.join(proj, "src", "a.txt"), "base\n");
  git(proj, "add", "-A"); git(proj, "commit", "-qm", "base"); git(proj, "switch", "-q", "-c", "feature");
  fs.writeFileSync(path.join(dados, "robo_settings.json"), "{}");
  fs.writeFileSync(path.join(dados, "config.json"), JSON.stringify({ pastaBase: "..", maxCiclos: 1, detectarMergeMinutos: 0 }));
  fs.writeFileSync(path.join(dados, "FILA_ATUAL.md"), FILA_TXT);
  return { tmp, dados, proj, lock: path.join(dados, "estado", "robo_executando.lock") };
}
const envDe = (m, extra = {}) => ({ ...process.env, ROBO_DADOS: m.dados, CLAUDE_CMD: `node "${FALSO}"`, FAKE_MODO: "ok", ...extra });
const rodarSync = (m, args = [], extra = {}) => spawnSync(process.execPath, [ROBO, ...args], { cwd: m.tmp, encoding: "utf8", timeout: 120000, env: envDe(m, extra) });
function rodarAsync(m, args = [], extra = {}) {
  const f = spawn(process.execPath, [ROBO, ...args], { cwd: m.tmp, env: envDe(m, extra), stdio: ["ignore", "pipe", "pipe"] });
  const r = { out: "", fim: new Promise((ok) => f.on("close", (code) => ok({ code, out: r.out }))), filho: f };
  f.stdout.on("data", (d) => (r.out += d)); f.stderr.on("data", (d) => (r.out += d));
  return r;
}
const esperar = async (cond, ms = 30000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error("tempo esgotado"); await new Promise((r) => setTimeout(r, 50)); } };
const pidMorto = () => 2147480000; // pid que não existe
const escreverTrava = (m, pid, quando = Date.now()) => { fs.mkdirSync(path.dirname(m.lock), { recursive: true }); fs.writeFileSync(m.lock, `${pid} ${quando} sinalfalso\n`); };
function foto(dir) { // lista de arquivos/pastas e conteúdo
  const o = {};
  (function andar(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name), rel = path.relative(dir, p);
    if (e.isDirectory()) { o[rel + "/"] = ""; andar(p); } else o[rel] = fs.readFileSync(p, "utf8");
  } })(dir);
  return o;
}
const statusDaFila = (m) => fs.readFileSync(path.join(m.dados, "FILA_ATUAL.md"), "utf8");

test("duas instâncias disputando: só uma executa a tarefa", async () => {
  const m = montar();
  const a = rodarAsync(m, [], { FAKE_MODO: "ok_devagar", FAKE_MS: "4000" });
  await esperar(() => fs.existsSync(m.lock));
  const b = rodarAsync(m, []);
  const rb = await b.fim;
  assert.equal(rb.code, 0);
  assert.match(rb.out, /já há um robô executando \(pid \d+\); saindo/);
  assert.doesNotMatch(rb.out, /Escolhida/);
  const ra = await a.fim;
  assert.equal(ra.code, 0);
  assert.match(ra.out, /Escolhida: T1/);
  assert.match(statusDaFila(m), /- \[~\] T1/);
  assert.equal(git(m.proj, "rev-list", "--count", "main..HEAD").stdout.trim(), "1", "um único commit de tarefa");
  assert.ok(!fs.existsSync(m.lock), "trava solta ao terminar");
});

test("várias instâncias ao mesmo tempo: no máximo uma escolhe a tarefa", async () => {
  const m = montar();
  const rs = await Promise.all([1, 2, 3, 4].map(() => rodarAsync(m, [], { FAKE_MODO: "ok_devagar", FAKE_MS: "2500" }).fim));
  assert.equal(rs.filter((r) => /Escolhida: T1/.test(r.out)).length, 1);
  assert.equal(rs.filter((r) => /já há um robô executando/.test(r.out)).length, 3);
  assert.ok(!fs.existsSync(m.lock));
});

test("trava de processo morto é recuperada", () => {
  const m = montar();
  escreverTrava(m, pidMorto());
  const r = rodarSync(m);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Escolhida: T1/);
  assert.ok(!fs.existsSync(m.lock));
});

test("trava de processo vivo não é tomada (mesmo velha) e a fila fica intacta", () => {
  const m = montar();
  escreverTrava(m, process.pid, Date.now() - 6 * 3600_000); // este teste está vivo
  const r = rodarSync(m);
  assert.equal(r.status, 0);
  assert.match(r.stdout, new RegExp(`já há um robô executando \\(pid ${process.pid}\\); saindo`));
  assert.equal(statusDaFila(m), FILA_TXT);
  assert.ok(fs.existsSync(m.lock), "a trava do outro continua lá");
  assert.ok(!fs.existsSync(path.join(m.dados, "estado", "robo_status.json")), "não mexeu no status do outro");
  assert.ok(!fs.existsSync(path.join(m.dados, "estado", "settings_efetivo.json")));
});

test("trava de processo vivo sem batimento há muito tempo não é tomada", () => {
  const m = montar();
  escreverTrava(m, process.pid);
  const velho = new Date(Date.now() - 3 * 3600_000); fs.utimesSync(m.lock, velho, velho);
  const r = rodarSync(m);
  assert.match(r.stdout, /já há um robô executando/);
  assert.equal(statusDaFila(m), FILA_TXT);
  assert.ok(fs.existsSync(m.lock));
});

test("trava solta após erro do Claude e após término normal", () => {
  const m = montar();
  const quebrado = path.join(m.tmp, "quebrado.mjs"); fs.writeFileSync(quebrado, "process.exit(3);\n");
  const ruim = rodarSync(m, [], { CLAUDE_CMD: `node "${quebrado}"` });
  assert.equal(ruim.status, 1); // CLI não respondeu
  assert.ok(!fs.existsSync(m.lock), "solta depois do erro");
  const ok = rodarSync(m);
  assert.equal(ok.status, 0);
  assert.ok(!fs.existsSync(m.lock), "solta depois do término");
});

test("robô morto à força deixa trava que a próxima instância recupera", async () => {
  const m = montar();
  const a = rodarAsync(m, [], { FAKE_MODO: "ok_devagar", FAKE_MS: "20000" });
  await esperar(() => fs.existsSync(m.lock));
  const pid = Number(fs.readFileSync(m.lock, "utf8").split(" ")[0]);
  assert.equal(pid, a.filho.pid);
  spawnSync(process.platform === "win32" ? "taskkill" : "kill", process.platform === "win32" ? ["/T", "/F", "/PID", String(pid)] : ["-9", String(pid)]);
  await a.fim;
  assert.ok(fs.existsSync(m.lock), "kill -9 não deixa soltar");
  const r = rodarSync(m, [], { FAKE_MODO: "ok" });
  assert.match(r.stdout, /Escolhida: T1/);
  assert.ok(!fs.existsSync(m.lock));
});

test("--simular não cria nem altera arquivo, com ou sem outra instância (trava presente)", () => {
  const m = montar();
  fs.rmSync(path.join(m.dados, "robo_settings.json")); // sem nada além de config e fila
  const antes = foto(m.tmp);
  const r1 = rodarSync(m, ["--simular"]);
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  assert.match(r1.stdout, /Escolhida: T1/);
  assert.deepEqual(foto(m.tmp), antes, "sem trava: nada muda");
  // outra instância "viva": trava e status dela
  escreverTrava(m, process.pid);
  fs.mkdirSync(path.join(m.dados, "estado"), { recursive: true });
  fs.writeFileSync(path.join(m.dados, "estado", "robo_status.json"), JSON.stringify({ estado: "rodando", pid: process.pid }));
  const meio = foto(m.tmp);
  const r2 = rodarSync(m, ["--simular"]);
  assert.equal(r2.status, 0);
  assert.match(r2.stdout, /Escolhida: T1/);
  assert.deepEqual(foto(m.tmp), meio, "com outra instância: nada muda e a trava dela fica");
});
