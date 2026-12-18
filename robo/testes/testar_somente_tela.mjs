// "somenteTela": a tela mostra a fila, mas nada é executado: não dispara o Claude, não faz git fetch,
// recusa os comandos da tela, e o empurrar_claude sai sem tocar na fila (mesmo sem PAUSAR).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { portaLivre } from "./porta_livre.mjs";
const PORTA = await portaLivre();
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const S = path.dirname(fileURLToPath(import.meta.url));
const conf = (n, ok, x = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${n}${ok ? "" : "  " + String(x).slice(0, 300)}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "somente-"));
const dados = path.join(tmp, "dados"); fs.mkdirSync(dados);
fs.mkdirSync(path.join(tmp, "Proj"));
fs.writeFileSync(path.join(dados, "config.json"), JSON.stringify({ pastaBase: "..", porta: PORTA, intervaloSegundos: 1, detectarMergeMinutos: 0.0001, somenteTela: true }));
const FILA = path.join(dados, "FILA_ATUAL.md");
const filaTxt = "- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | tarefa liberada que NÃO pode rodar\n";
fs.writeFileSync(FILA, filaTxt); // sem PAUSAR: o robô estaria ativo
const env = { ...process.env, ROBO_DADOS: dados, CLAUDE_CMD: `node "${path.join(S, "claude_falso.mjs")}"` };

const r = spawnSync(process.execPath, [path.join(R, "empurrar_claude.mjs")], { cwd: R, encoding: "utf8", timeout: 60000, env });
conf("empurrar_claude sai sem executar", r.status === 0 && /somenteTela/.test(r.stdout) && fs.readFileSync(FILA, "utf8") === filaTxt, r.stdout + r.stderr);

const app = spawn(process.execPath, [path.join(R, "robo_app.mjs")], { cwd: R, stdio: "ignore", env });
const U = `http://127.0.0.1:${PORTA}`;
try {
  await new Promise((ok) => setTimeout(ok, 4000));
  let pag = await (await fetch(U + "/")).text();
  conf("tela mostra SOMENTE TELA e não tem botão Ativar/Pausar", /SOMENTE TELA/.test(pag) && !/action="\/(ativar|pausar)"/.test(pag));
  conf("tela mostra a fila", /T1/.test(pag));
  conf("tela tem o botão Voltar ao painel (com link do painel)", /<a class="btn( voltar)?" id="voltar" href="http:\/\/127\.0\.0\.1:\d+\/"[^>]*>← Voltar ao painel<\/a>/.test(pag));
  conf("estado em texto simples (sem 'Parado agora')", !/Parado agora/.test(pag));
  const auto = JSON.parse(fs.readFileSync(path.join(dados, "estado", "automatico.json"), "utf8"));
  conf("modo automático não dispara", auto.disparos === 0 && /somente tela/.test(auto.ultimaDecisao), JSON.stringify(auto));
  const token = (pag.match(/name="token" value="([0-9a-f]+)"/) || [])[1] || "";
  const post = await fetch(U + "/ativar", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: U }, body: new URLSearchParams({ token }) });
  pag = await (await fetch(U + "/")).text();
  conf("comando da tela é recusado", post.status === 303 && /modo somente tela/.test(pag), pag.slice(0, 200));
  conf("a fila continua igual", fs.readFileSync(FILA, "utf8") === filaTxt);
  conf("nada de status de robô rodando", !fs.existsSync(path.join(dados, "estado", "robo_status.json")));
} finally { app.kill(); }
