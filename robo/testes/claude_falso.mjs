// Claude falso para testes do robô. Modo em FAKE_MODO. Grava os argumentos em FAKE_ARGS.
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
if (process.argv.includes("--version")) { console.log("9.9.9 (falso)"); process.exit(0); }
if (process.env.FAKE_ARGS) fs.writeFileSync(process.env.FAKE_ARGS, process.argv.slice(2).join(" ") + "\n--ESCOPO=" + (process.env.ROBO_ESCOPO || "") + "\n--VIGIA=" + (process.env.VIGIA_MAX_RODADAS || ""));
const prompt = fs.readFileSync(0, "utf8");
if (process.env.FAKE_PROMPT) fs.writeFileSync(process.env.FAKE_PROMPT, prompt);
const g = (...a) => spawnSync("git", a, { encoding: "utf8" });
const escrever = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const modo = process.env.FAKE_MODO;
// Cota do plano esgotada: o Claude sai com erro e uma frase de limite (texto puro ou dentro do JSON).
if (modo === "limite") { console.log("You've hit your session limit · resets 3pm"); process.exit(1); }
if (modo === "limite_semana") { console.error("Weekly limit reached ∙ resets Mon 9am"); process.exit(1); }
if (modo === "limite_json") { console.log(JSON.stringify({ type: "result", is_error: true, result: "You've hit your limit · resets 5pm", total_cost_usd: 0 })); process.exit(1); }
if (modo === "ok" || modo === "ok_devagar") {
  if (modo === "ok_devagar") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_MS) || 3000); // segura a trava de execução um tempo
  escrever("src/a.txt", "feito " + Date.now() + "\n"); g("add", "-A"); g("commit", "-qm", "tarefa ok"); }
if (modo === "fora") { escrever("src/a.txt", "x" + Date.now()); escrever("outro/x.txt", "fora"); g("add", "-A"); g("commit", "-qm", "fora do escopo"); }
if (modo === "muitos") { for (let i = 0; i < 5; i++) escrever(`src/m${i}.txt`, String(i) + Date.now()); g("add", "-A"); g("commit", "-qm", "muitos"); }
if (modo === "merge") {
  const r = g("merge", "--no-edit", "origin/main"); if (r.status) { console.log(r.stdout + r.stderr); process.exit(1); }
  escrever("src/a.txt", "merge+ajuste " + Date.now()); g("add", "-A"); g("commit", "-qm", "ajuste depois do merge");
}
if (modo === "solto") escrever("src/a.txt", "mexido e largado sem commit " + Date.now() + "\n"); // arquivo rastreado, sem git add
if (modo === "acento") { escrever("src/relatório.txt", "nome com acento " + Date.now() + "\n"); g("add", "-A"); g("commit", "-qm", "arquivo com acento no nome"); }
if (modo === "aprende") { escrever("src/a.txt", "ap " + Date.now()); g("add", "-A"); g("commit", "-qm", "aprende");
  console.log("APRENDIZADO: os testes do backend rodam de dentro de backend/ com o Python da venv");
  // Token FALSO, montado na hora para não parecer um segredo de verdade no código.
  console.log("LEARNED: token=" + "ghp" + "_" + "abcdefghijklmnopqrstuvwxyz0123456789" + " serve para a API");
  console.log("APRENDIZADO: terceira lição que deve ser ignorada por passar do limite"); }
if (modo === "lento") {
  escrever("src/meio.txt", "trabalho pela metade");
  const neto = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
  fs.writeFileSync(process.env.FAKE_NETO, String(neto.pid));
  setInterval(() => {}, 1000); // trava para sempre
} else console.log("RESULTADO: OK");
