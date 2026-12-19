// Auditoria da fila de tarefas: defeitos achados na leitura do código, cada um com o teste que falhava antes.
// Aqui ficam os que só precisam da fila e da configuração (sem rodar o Claude falso).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const conf = (n, ok, x = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${n}${ok ? "" : "  " + String(x).slice(0, 400)}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "auditoria-fila-"));
const dados = path.join(tmp, "dados"); fs.mkdirSync(dados);
process.env.ROBO_DADOS = dados; // dados do teste ficam na pasta temporária
fs.writeFileSync(path.join(dados, "config.json"), JSON.stringify({ pastaBase: "..", intervaloSegundos: 3600 }));
const proj = path.join(tmp, "Proj"); fs.mkdirSync(proj); spawnSync("git", ["init", "-q", "-b", "trabalho"], { cwd: proj });
const FILA = path.join(dados, "FILA_ATUAL.md");
const esc = await import(pathToFileURL(path.join(R, "escalonador.mjs")).href);
const ler = (linha) => { fs.writeFileSync(FILA, linha + "\n"); return esc.lerFila(FILA).tarefas[0]; };
const recusa = (f) => { try { f(); return ""; } catch (e) { return e.message; } };

// A. Só os nomes conhecidos são campos; "Palavra: ..." desconhecida é descrição (a T9 de verdade chegou vazia ao Claude).
let t = ler('- [ ] T9 | BAIXA | Area: plano | Depende: nenhuma | Pasta: Proj | Escopo: PLANO.md | Plano: marcar as Fases 7 e 8 como "esperando"');
conf("A. descrição que começa com 'Palavra:' não some", t.descricao === 'Plano: marcar as Fases 7 e 8 como "esperando"' && t.escopo.join() === "PLANO.md" && t.pasta === "Proj", JSON.stringify(t));
t = ler("- [ ] T1 | ALTA | Area: banco | Depende: nenhuma | Pasta: Proj | Area: de membros precisa pedir login");
conf("A. nome de campo repetido é descrição (vale o primeiro)", t.area === "banco" && t.descricao === "Area: de membros precisa pedir login", JSON.stringify(t));
t = ler("- [ ] T2 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Bug: tela trava | Fix: ver o log");
conf("A. pedaços desconhecidos ficam todos na descrição", t.descricao === "Bug: tela trava | Fix: ver o log", t.descricao);
t = ler("- [ ] T3 | ALTA | Area: a | Depende: T1, T2 | Projeto: p | Pasta: Proj | Permite: docs/x.html | Escopo: src/** | MaxArquivos: 3 | Merge: main | Entrega: direto | texto comum");
conf("A. os campos conhecidos continuam lidos", t.depende.join() === "T1,T2" && t.projeto === "p" && t.permite === "docs/x.html" && t.escopo.join() === "src/**" && t.maxArquivos === 3 && t.merge === "main" && t.entregaDireta && t.descricao === "texto comum", JSON.stringify(t));
fs.writeFileSync(FILA, "# fila\n");
const nova = (descricao) => esc.adicionarTarefa(FILA, { prioridade: "ALTA", area: "a", pasta: "Proj", descricao });
conf("A. a tela recusa descrição que começa com nome de campo", /nome de campo/.test(recusa(() => nova("Merge: main na branch e resolver os conflitos"))) && /nome de campo/.test(recusa(() => nova("escopo: revisar os arquivos do módulo"))) && !/- \[ \]/.test(fs.readFileSync(FILA, "utf8")));
const idNova = nova("Plano: revisar as fases sete e oito");
conf("A. descrição com outra 'Palavra:' entra e é lida inteira", esc.lerFila(FILA).tarefas.find((x) => x.id === idNova)?.descricao === "Plano: revisar as fases sete e oito");

fs.rmSync(tmp, { recursive: true, force: true });
