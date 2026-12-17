// Liga o painel e o robô juntos (Windows, Mac e Linux): node iniciar.mjs
// Portas: PAINEL_PORTA (padrão 8765) e ROBO_PORTA (padrão: "porta" do local/robo/config.json, senão 8770).
// Cada um sai sozinho se a porta já estiver ocupada (já está ligado). Ctrl+C desliga os dois.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.dirname(fileURLToPath(import.meta.url));
const filhos = [
  ["painel", path.join(raiz, "painel", "painel-servidor.mjs")],
  ["robô", path.join(raiz, "robo", "robo_app.mjs")],
].map(([nome, arq]) => {
  const f = spawn(process.execPath, [arq], { cwd: raiz, stdio: ["ignore", "pipe", "pipe"], env: process.env });
  const eco = (s) => String(s).split(/\r?\n/).filter(Boolean).forEach((l) => console.log(`[${nome}] ${l}`));
  f.stdout.on("data", eco); f.stderr.on("data", eco);
  f.on("exit", (c) => console.log(`[${nome}] saiu (código ${c})`));
  return f;
});
const parar = () => { for (const f of filhos) f.kill(); process.exit(0); };
process.on("SIGINT", parar); process.on("SIGTERM", parar);
