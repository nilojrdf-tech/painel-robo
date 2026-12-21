import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import { portaLivre } from "./porta_livre.mjs";
const PORTA = await portaLivre();
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-robo-"));
const robo = path.join(tmp, "robo"); fs.mkdirSync(robo);
process.env.ROBO_DADOS = robo; // dados do teste ficam na pasta temporária
for (const f of ["caminhos.mjs", "escalonador.mjs", "config.mjs", "robo_app.mjs", "modelos.mjs", "travas.mjs", "escopo.mjs", "memoria.mjs", "trava.mjs"]) fs.copyFileSync(path.join(R, f), path.join(robo, f));
fs.writeFileSync(path.join(robo, "config.json"), JSON.stringify({ pastaBase: "..", porta: PORTA, intervaloSegundos: 3600 }));
fs.writeFileSync(path.join(robo, "PAUSAR"), ""); // pausado: nada dispara durante o teste
for (const p of ["Proj", "Proj2"]) { const d = path.join(tmp, p); fs.mkdirSync(d); spawnSync("git", ["init", "-q"], { cwd: d }); }
const FILA = path.join(robo, "FILA_ATUAL.md");
fs.writeFileSync(FILA, "# fila\n\n");
const app = spawn(process.execPath, [path.join(robo, "robo_app.mjs")], { cwd: robo, stdio: "pipe" });
let saida = ""; app.stdout.on("data", (d) => (saida += d)); app.stderr.on("data", (d) => (saida += d));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const conf = (nome, ok, extra = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${nome}${ok ? "" : "  " + extra}`);
const U = `http://127.0.0.1:${PORTA}`;
const fila = () => fs.readFileSync(FILA, "utf8");
let token;
async function post(rota, campos, { semToken = false } = {}) {
  const b = new URLSearchParams(); if (!semToken) b.append("token", token);
  for (const [k, v] of Object.entries(campos)) for (const x of [].concat(v)) b.append(k, x);
  const r = await fetch(U + rota, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: U }, body: b });
  const pag = await (await fetch(U + "/")).text();
  const aviso = pag.match(/<div class="aviso (bom|mau)">([^<]*)<\/div>/);
  token = pag.match(/name="token" value="([0-9a-f]+)"/)[1];
  return { status: r.status, aviso: aviso ? { ok: aviso[1] === "bom", texto: aviso[2] } : null };
}
try {
  await espera(2500);
  const pag = await (await fetch(U + "/")).text();
  token = pag.match(/name="token" value="([0-9a-f]+)"/)[1];
  conf("formulário aparece com as pastas git", pag.includes("Criar tarefa") && pag.includes("<option>Proj</option>") && pag.includes("<option>Proj2</option>"));

  let r = await post("/tarefa/nova", { prioridade: "ALTA", area: "banco", pasta: "Proj", descricao: "Corrigir o teste de migrations e provar com pytest" });
  conf("cria T1 válida", r.aviso?.ok && /- \[ \] T1 \| ALTA \| Area: banco \| Depende: nenhuma \| Pasta: Proj \| Corrigir/.test(fila()), JSON.stringify(r.aviso));
  const antes = fila();
  for (const [nome, campos, msg] of [
    ["recusa '|' na descrição", { prioridade: "ALTA", area: "a", pasta: "Proj", descricao: "texto com | separador falso" }, /\|/],
    ["recusa pasta fora da lista (../x)", { prioridade: "ALTA", area: "a", pasta: "../x", descricao: "descrição suficiente aqui" }, /pasta/],
    ["recusa dependência inexistente", { prioridade: "ALTA", area: "a", pasta: "Proj", descricao: "descrição suficiente aqui", depende: "T9" }, /T9/],
    ["recusa área inválida", { prioridade: "ALTA", area: "Área X", pasta: "Proj", descricao: "descrição suficiente aqui" }, /área/],
    ["recusa prioridade inválida", { prioridade: "URGENTE", area: "a", pasta: "Proj", descricao: "descrição suficiente aqui" }, /prioridade/],
    ["recusa descrição curta", { prioridade: "ALTA", area: "a", pasta: "Proj", descricao: "curta" }, /descrição/],
  ]) { r = await post("/tarefa/nova", campos); conf(nome, r.aviso && !r.aviso.ok && msg.test(r.aviso.texto) && fila() === antes, JSON.stringify(r.aviso)); }

  r = await post("/tarefa/nova", { prioridade: "CRITICA", area: "front", pasta: "Proj2", descricao: "Tela de upload com validação de PDF", depende: ["T1"], permite: "docs/painel.html" });
  conf("cria T2 com dependência e Permite", /T2 \| CRITICA \| Area: front \| Depende: T1 \| Pasta: Proj2 \| Permite: docs\/painel.html \| Tela/.test(fila()));
  r = await post("/tarefa/mover", { id: "T2", direcao: "subir" });
  conf("sobe T2 acima de T1", fila().indexOf("T2 |") < fila().indexOf("T1 |"));
  r = await post("/tarefa/mover", { id: "T2", direcao: "subir" });
  conf("subir no topo não quebra nada", fila().indexOf("T2 |") < fila().indexOf("T1 |") && (fila().match(/- \[/g) || []).length === 2);

  // T1 vira [~] com anotação (como o robô faz) e o bloco deve andar junto ao mover
  const esc = await import(pathToFileURL(path.join(robo, "escalonador.mjs")).href + "?t=" + Date.now());
  const t1 = esc.lerFila(FILA).tarefas.find((t) => t.id === "T1");
  esc.marcar(FILA, t1, "~", "commit abc123 teste");
  r = await post("/tarefa/mover", { id: "T1", direcao: "subir" });
  conf("mover leva a anotação junto", /T1 \|[^\n]*\n  - NOTA: commit abc123/.test(fila()) && fila().indexOf("T1 |") < fila().indexOf("T2 |"));
  r = await post("/tarefa/estado", { id: "T2", acao: "liberar" });
  conf("recusa liberar tarefa que não está [~]", r.aviso && !r.aviso.ok);
  r = await post("/tarefa/estado", { id: "T1", acao: "liberar" });
  conf("Liberar sem enviar é recusado (era a armadilha da T3)", r.aviso && !r.aviso.ok && /não foi enviada/.test(r.aviso.texto) && /- \[~\] T1/.test(fila()), JSON.stringify(r.aviso));
  conf("sem envio, a tela não mostra o botão Liberar", !/acao" value="liberar"/.test(await (await fetch(U + "/")).text()));
  esc.marcar(FILA, esc.lerFila(FILA).tarefas.find((x) => x.id === "T1"), "~", "enviada (push) para origin/x em teste");
  r = await post("/tarefa/estado", { id: "T1", acao: "liberar" });
  conf("libera T1 [~] -> [x] com nota", /- \[x\] T1/.test(fila()) && /liberada na tela/.test(fila()) && r.aviso?.ok);
  let pg = await (await fetch(U + "/")).text();
  conf("T2 deixa de aguardar T1", !/T2<\/b>(?:(?!<\/tr>)[\s\S])*esperando T1/.test(pg));

  // corrida: robô lê a fila, a tela mexe, o robô grava -> tem de marcar a tarefa CERTA
  const velhaT2 = esc.lerFila(FILA).tarefas.find((t) => t.id === "T2");
  await post("/tarefa/mover", { id: "T2", direcao: "subir" });
  await post("/tarefa/nova", { prioridade: "BAIXA", area: "ops", pasta: "Proj", descricao: "Limpar pastas antigas de trabalho" });
  esc.marcar(FILA, velhaT2, "!", "teste de corrida");
  const f = fila();
  conf("robô marca a tarefa certa mesmo com a fila mudada", /- \[!\] T2/.test(f) && /- \[x\] T1/.test(f) && /- \[ \] T3/.test(f), "\n" + f);
  r = await post("/tarefa/estado", { id: "T2", acao: "tentar-de-novo" });
  conf("tentar de novo: [!] -> [ ]", /- \[ \] T2/.test(fila()) && r.aviso?.ok);

  const semToken = await post("/tarefa/nova", { prioridade: "ALTA", area: "a", pasta: "Proj", descricao: "não deve entrar de jeito nenhum" }, { semToken: true });
  conf("sem token: 403 e nada criado", semToken.status === 403 && !fila().includes("não deve entrar"));
  const outraOrigem = await fetch(U + "/tarefa/nova", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://evil.example" }, body: "token=" + token + "&prioridade=ALTA&area=a&pasta=Proj&descricao=ataque+de+outro+site" });
  conf("outro site: 403 e nada criado", outraOrigem.status === 403 && !fila().includes("ataque"));
  conf("app continuou pausado (nada disparou)", !fs.existsSync(path.join(robo, "estado", "robo.log")));
  console.log("--- fila final:\n" + fila());
} finally { app.kill(); if (/Error|erro/i.test(saida)) console.log("--- saída do app:\n" + saida); }
