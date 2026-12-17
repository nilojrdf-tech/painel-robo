// Robô dentro dos projetos: com "projetos" no config.json, a tarefa só roda em <projeto>/.trabalho/<Pasta>,
// qualquer pasta fora disso é recusada e o progresso vai para a pasta de progresso DO PROJETO.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const S = path.dirname(fileURLToPath(import.meta.url));
const conf = (n, ok, x = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${n}${ok ? "" : "  " + String(x).slice(0, 300)}`);
const g = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8" });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "projetos-robo-"));
const codigo = path.join(tmp, "codigo"); fs.mkdirSync(codigo);
for (const f of fs.readdirSync(R).filter((f) => f.endsWith(".mjs"))) fs.copyFileSync(path.join(R, f), path.join(codigo, f));
const dados = path.join(tmp, "dados"); fs.mkdirSync(dados);
process.env.ROBO_DADOS = dados;

// Projeto de exemplo: <exemplo>/.trabalho/carrinho é um checkout git numa branch de trabalho.
const exemplo = path.join(tmp, "projetos", "exemplo");
const trabalho = path.join(exemplo, ".trabalho");
const progresso = path.join(exemplo, "local", "progresso");
const carrinho = path.join(trabalho, "carrinho"); fs.mkdirSync(carrinho, { recursive: true });
g(carrinho, "init", "-q", "-b", "main");
for (const [k, v] of [["user.name", "t"], ["user.email", "t@t"]]) g(carrinho, "config", k, v);
fs.writeFileSync(path.join(carrinho, "a.txt"), "base\n"); g(carrinho, "add", "."); g(carrinho, "commit", "-qm", "base");
g(carrinho, "switch", "-q", "-c", "tarefa-carrinho");
// Pasta git FORA do .trabalho (na pasta do projeto e ao lado dele): nunca pode receber tarefa.
const fora = path.join(tmp, "projetos", "fora"); fs.mkdirSync(fora, { recursive: true });
g(fora, "init", "-q", "-b", "main"); g(fora, "switch", "-q", "-c", "x");
// Atalho dentro do .trabalho que aponta para fora (junção no Windows, link no Linux).
let comAtalho = true;
try { fs.symlinkSync(fora, path.join(trabalho, "atalho"), "junction"); } catch { comAtalho = false; }

fs.writeFileSync(path.join(dados, "config.json"), JSON.stringify({
  pastaBase: path.join(tmp, "projetos"), porta: 1, intervaloSegundos: 3600, maxCiclos: 1,
  projetos: { exemplo: { trabalho: trabalho, progresso: progresso }, "nome inválido/x": { trabalho: fora } },
}));
fs.writeFileSync(path.join(dados, "robo_settings.json"), JSON.stringify({ permissions: { allow: [] } }));
fs.writeFileSync(path.join(dados, "FILA_ATUAL.md"), [
  "- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Projeto: exemplo | Pasta: carrinho | tarefa no .trabalho do projeto de exemplo",
  "- [ ] T2 | ALTA | Area: b | Depende: nenhuma | Pasta: fora | tarefa sem projeto, numa pasta da pastaBase",
  "- [ ] T3 | ALTA | Area: c | Depende: nenhuma | Projeto: outro | Pasta: carrinho | projeto que não está no config",
  "- [ ] T4 | ALTA | Area: d | Depende: nenhuma | Projeto: exemplo | Pasta: .. | tenta sair do .trabalho",
  "- [ ] T5 | ALTA | Area: e | Depende: nenhuma | Projeto: exemplo | Pasta: atalho | atalho que aponta para fora",
  "",
].join("\n"));

const esc = await import(pathToFileURL(path.join(codigo, "escalonador.mjs")).href);
conf("projetos do config.json são lidos (o de nome inválido fica de fora)",
  Object.keys(esc.CONFIG.projetos).join() === "exemplo" && esc.CONFIG.projetos.exemplo.trabalho === trabalho, JSON.stringify(esc.CONFIG.projetos));
const [t1, t2, t3, t4, t5] = esc.lerFila().tarefas;
conf("a fila lê o campo Projeto", t1.projeto === "exemplo" && t2.projeto === "", JSON.stringify([t1.projeto, t2.projeto]));
conf("tarefa do projeto trabalha em <projeto>/.trabalho/<Pasta>", esc.pastaDaTarefa(t1).dir === carrinho, JSON.stringify(esc.pastaDaTarefa(t1)));
conf("tarefa sem Projeto é recusada quando há projetos", /falta "Projeto:"/.test(esc.pastaDaTarefa(t2).erro || ""), JSON.stringify(esc.pastaDaTarefa(t2)));
conf("projeto fora do config é recusado", /não está em "projetos"/.test(esc.pastaDaTarefa(t3).erro || ""), JSON.stringify(esc.pastaDaTarefa(t3)));
conf("Pasta com .. é recusada", /inválido/.test(esc.pastaDaTarefa(t4).erro || ""), JSON.stringify(esc.pastaDaTarefa(t4)));
if (comAtalho) conf("atalho do .trabalho que aponta para fora é recusado", /fora do .trabalho/.test(esc.pastaDaTarefa(t5).erro || ""), JSON.stringify(esc.pastaDaTarefa(t5)));
else console.log("OK     (sem permissão para criar atalho aqui: teste do atalho pulado)");
conf("caminhoPasta de tarefa recusada é null (nada roda fora)", esc.caminhoPasta(t2) === null && esc.caminhoPasta(t4) === null);
conf("impedimento da tarefa sem projeto vem da recusa", /falta "Projeto:"/.test(esc.impedimentoDaPasta(t2) || ""), esc.impedimentoDaPasta(t2));
conf("a tarefa do projeto está pronta para rodar", esc.impedimentoDaPasta(t1) === null, esc.impedimentoDaPasta(t1));
const disp = esc.pastasDisponiveis();
conf("a tela oferece só projeto/pasta do .trabalho", disp.join() === "exemplo/carrinho", disp.join());
conf("pastaProgressoDe usa a pasta do projeto", esc.pastaProgressoDe(t1) === progresso && esc.pastaProgressoDe(t2) === null);

// Adicionar pela tela: "exemplo/carrinho" vira "Projeto: exemplo | Pasta: carrinho".
const filaNova = path.join(dados, "fila_nova.md"); fs.writeFileSync(filaNova, "");
esc.adicionarTarefa(filaNova, { prioridade: "MEDIA", area: "z", pasta: "exemplo/carrinho", descricao: "tarefa nova vinda da tela" });
conf("tarefa nova da tela grava Projeto e Pasta", /\| Projeto: exemplo \| Pasta: carrinho \|/.test(fs.readFileSync(filaNova, "utf8")), fs.readFileSync(filaNova, "utf8"));
let recusou = false;
try { esc.adicionarTarefa(filaNova, { prioridade: "MEDIA", area: "z", pasta: "fora", descricao: "pasta fora do trabalho" }); } catch { recusou = true; }
conf("a tela recusa pasta fora do .trabalho", recusou);

// Rodada de verdade com o Claude falso: commit na pasta do projeto e progresso na pasta do projeto.
fs.writeFileSync(path.join(dados, "FILA_ATUAL.md"), "- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Projeto: exemplo | Pasta: carrinho | tarefa no .trabalho do projeto de exemplo\n");
const antes = g(carrinho, "rev-parse", "HEAD").stdout.trim();
const r = spawnSync(process.execPath, [path.join(codigo, "empurrar_claude.mjs")], {
  cwd: codigo, encoding: "utf8", timeout: 120000,
  env: { ...process.env, CLAUDE_CMD: `node "${path.join(S, "claude_falso.mjs")}"`, FAKE_MODO: "ok" },
});
const depois = g(carrinho, "rev-parse", "HEAD").stdout.trim();
conf("o robô fez o commit na pasta do .trabalho do projeto", depois && depois !== antes, (r.stdout + r.stderr).slice(-300));
const fila = fs.readFileSync(path.join(dados, "FILA_ATUAL.md"), "utf8");
conf("a tarefa foi marcada como feita na fila", /- \[[~x]\] T1/.test(fila), fila.slice(0, 300));
const arq = path.join(progresso, "carrinho.txt");
const linha = fs.existsSync(arq) ? fs.readFileSync(arq, "utf8").split(/\r?\n/)[0] : "";
conf("o progresso foi gravado em <projeto>/local/progresso/<Pasta>.txt", !!linha, fs.existsSync(progresso) ? fs.readdirSync(progresso).join() : "pasta não existe");
// Mesmo formato que o painel lê (painel/gerar_painel.mjs, lerProgresso).
conf("a linha de progresso está no formato que o painel mostra", /^\s*etapa\s+(\d{1,2})\s+de\s+(\d{1,2})\s*\|\s*(.{1,200}?)\s*$/i.test(linha), linha);
conf("nada foi gravado na pasta fora do .trabalho", g(fora, "log", "--oneline").stdout.trim() === "");

fs.rmSync(tmp, { recursive: true, force: true });
