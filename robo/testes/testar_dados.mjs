// Código e dados separados: com ROBO_DADOS apontando para outra pasta, tudo de quem usa fica lá.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { portaLivre } from "./porta_livre.mjs";
const PORTA = await portaLivre();
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const S = path.dirname(fileURLToPath(import.meta.url));
const conf = (n, ok, x = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${n}${ok ? "" : "  " + String(x).slice(0, 300)}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dados-"));
const codigo = path.join(tmp, "codigo com espaço e acentuação"); fs.mkdirSync(codigo);
for (const f of fs.readdirSync(R).filter((f) => f.endsWith(".mjs"))) fs.copyFileSync(path.join(R, f), path.join(codigo, f));
const antes = fs.readdirSync(codigo).sort().join();
const dados = path.join(tmp, "meus dados"); fs.mkdirSync(dados);
process.env.ROBO_DADOS = dados;
fs.writeFileSync(path.join(dados, "config.json"), JSON.stringify({ pastaBase: "projetos", porta: PORTA, intervaloSegundos: 3600, maxCiclos: 1 }));
fs.writeFileSync(path.join(dados, "robo_settings.json"), JSON.stringify({ permissions: { allow: ["Bash(echo *)"] } }));
fs.mkdirSync(path.join(dados, "projetos"));
fs.writeFileSync(path.join(dados, "FILA_ATUAL.md"), "- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: NaoExiste | tarefa de teste\n");
fs.writeFileSync(path.join(dados, "PAUSAR"), "");

const esc = await import(pathToFileURL(path.join(codigo, "escalonador.mjs")).href);
conf("config.json é lido da pasta de dados", esc.CONFIG.porta === PORTA);
conf("pastaBase relativa vale a partir da pasta de dados", esc.CONFIG.pastaBase === path.join(dados, "projetos"), esc.CONFIG.pastaBase);
conf("fila, estado, diário e PAUSAR ficam na pasta de dados",
  [esc.FILA_PADRAO, esc.PASTA_ESTADO, esc.PASTA_DIARIO, esc.ARQ_PAUSAR].every((p) => path.dirname(p) === dados));
conf("a fila de dados é a que o robô lê", esc.lerFila().tarefas[0]?.id === "T1");
const M = await import(pathToFileURL(path.join(codigo, "memoria.mjs")).href);
conf("lições (DESCOBERTAS.md) ficam na pasta de dados", path.dirname(M.ARQ_DESCOBERTAS) === dados);

// Rodada do robô com um Claude falso: settings efetivo = permissões de quem usa + ganchos deste código.
const r = spawnSync(process.execPath, [path.join(codigo, "empurrar_claude.mjs")], {
  cwd: codigo, encoding: "utf8", timeout: 60000,
  env: { ...process.env, CLAUDE_CMD: `node "${path.join(S, "claude_falso.mjs")}"` },
});
const ef = path.join(dados, "estado", "settings_efetivo.json");
const s = fs.existsSync(ef) ? JSON.parse(fs.readFileSync(ef, "utf8")) : {};
const ganchos = JSON.stringify(s.hooks || {});
conf("settings efetivo guarda as permissões de quem usa", s.permissions?.allow?.[0] === "Bash(echo *)", JSON.stringify(s));
conf("ganchos apontam para o código (com espaço e acento no caminho)",
  ganchos.includes(path.join(codigo, "guarda_comandos.mjs").replace(/\\/g, "/")) && ganchos.includes("vigia_stop.mjs"), ganchos);
conf("nada foi escrito na pasta do código", fs.readdirSync(codigo).sort().join() === antes, fs.readdirSync(codigo).join());

// A tela percebe o PAUSAR sumir da pasta de dados (o fs.watch olha lá, não no código).
const app = spawn(process.execPath, [path.join(codigo, "robo_app.mjs")], { cwd: codigo, stdio: "ignore", env: process.env });
try {
  await new Promise((ok) => setTimeout(ok, 2500));
  const pag1 = await (await fetch(`http://127.0.0.1:${PORTA}/`)).text();
  conf("tela mostra PAUSADO com o PAUSAR na pasta de dados", /PAUSADO/.test(pag1));
  fs.rmSync(path.join(dados, "PAUSAR"));
  await new Promise((ok) => setTimeout(ok, 5000));
  const auto = JSON.parse(fs.readFileSync(path.join(dados, "estado", "automatico.json"), "utf8"));
  conf("tirar o PAUSAR da pasta de dados acorda o modo automático", auto.origemChecagem === "ativar/pausar", JSON.stringify(auto));
} finally { app.kill(); }
conf("nada foi escrito na pasta do código (depois da tela)", fs.readdirSync(codigo).sort().join() === antes, fs.readdirSync(codigo).join());
