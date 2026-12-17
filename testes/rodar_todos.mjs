// Roda todas as suítes (testes/testar_*.mjs), cada uma num processo, e resume. Sai com 1 se algo falhar.
// Uso: node testes/rodar_todos.mjs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const aqui = path.dirname(fileURLToPath(import.meta.url));
let ok = 0, falhas = 0;
for (const f of fs.readdirSync(aqui).filter((x) => /^testar_.*\.mjs$/.test(x)).sort()) {
  const r = spawnSync(process.execPath, [path.join(aqui, f)], { encoding: "utf8", timeout: 600000 });
  const linhas = (r.stdout || "").split(/\r?\n/);
  const o = linhas.filter((l) => l.startsWith("OK")).length, x = linhas.filter((l) => l.startsWith("FALHOU")).length;
  const quebrou = r.status !== 0 && x === 0;
  ok += o; falhas += x + (quebrou ? 1 : 0);
  console.log(`${f}: ${o} ok, ${x} falhas${quebrou ? ` (saiu com ${r.status}: ${(r.stderr || "").trim().split("\n").slice(-2).join(" ")})` : ""}`);
  for (const l of linhas.filter((l) => l.startsWith("FALHOU"))) console.log("  " + l);
}
console.log(`\nTotal: ${ok} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
