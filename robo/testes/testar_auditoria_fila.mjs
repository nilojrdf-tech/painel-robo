// Auditoria da fila de tarefas: defeitos achados na leitura do código, cada um com o teste que falhava antes.
// Aqui ficam os que só precisam da fila e da configuração (sem rodar o Claude falso).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { portaLivre } from "./porta_livre.mjs";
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

// H. ID da tarefa vira nome de arquivo (diário, progresso): ID esquisito é impedimento. E nome de projeto
//    é procurado só entre os projetos da config (Object.hasOwn), nunca entre as propriedades herdadas.
t = ler("- [ ] ../../fora | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | tarefa com ID que sairia da pasta do diário");
conf("H. ID com barra ou '..' é impedimento", /ID de tarefa inválido/.test(esc.impedimentoDaPasta(t) || ""), String(esc.impedimentoDaPasta(t)));
t = ler(`- [ ] ${"T".repeat(41)} | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | tarefa com ID comprido demais`);
conf("H. ID com mais de 40 caracteres é impedimento", /ID de tarefa inválido/.test(esc.impedimentoDaPasta(t) || ""), String(esc.impedimentoDaPasta(t)));
t = ler("- [ ] T-1.a_b | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | tarefa com ID comum, pasta limpa numa branch");
conf("H. ID comum continua valendo", t.erroId === null && esc.impedimentoDaPasta(t) === null, String(esc.impedimentoDaPasta(t)));
for (const nome of ["constructor", "toString", "__proto__"]) {
  t = ler(`- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Projeto: ${nome} | Pasta: Proj | tarefa com nome de projeto herdado`);
  let dir; try { dir = esc.pastaDaTarefa(t); } catch (e) { dir = { estourou: e.message }; }
  let pasta; try { pasta = esc.caminhoDaPasta(`${nome}/Proj`); } catch (e) { pasta = "estourou: " + e.message; }
  conf(`H. projeto "${nome}" não existe (não vale propriedade herdada)`, /não está em "projetos"/.test(dir.erro || "") && pasta === null && esc.pastaProgressoDe(t) === null, JSON.stringify({ dir, pasta }));
}

// I. Gravação atômica: a fila e os JSON de estado são trocados de uma vez (temporário + rename), nunca
//    reescritos por cima. Trocar o arquivo muda o número dele no disco (ino); reescrever por cima não muda.
const ino = (arq) => fs.statSync(arq, { bigint: true }).ino;
const sobras = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".tmp"));
const trocou = (f) => { const antes = ino(FILA); f(); return ino(FILA) !== antes; };
fs.writeFileSync(FILA, "# fila\n- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | primeira tarefa da fila de teste\n- [ ] T2 | ALTA | Area: b | Depende: nenhuma | Pasta: Proj | segunda tarefa da fila de teste\n");
let ok = trocou(() => esc.marcar(FILA, esc.lerFila(FILA).tarefas[0], "~", "commit abc1234 feito"));
conf("I. marcar troca a fila de uma vez", ok && /- \[~\] T1[^\n]*\n  - NOTA: commit abc1234 feito\n- \[ \] T2/.test(fs.readFileSync(FILA, "utf8")) && !sobras(dados).length, fs.readFileSync(FILA, "utf8"));
ok = trocou(() => esc.devolverTarefa(FILA, "T1", "faltou tratar o caso vazio"));
conf("I. devolver troca a fila de uma vez", ok && /- \[ \] T1/.test(fs.readFileSync(FILA, "utf8")) && /AJUSTE: faltou tratar o caso vazio/.test(fs.readFileSync(FILA, "utf8")));
ok = trocou(() => esc.moverTarefa(FILA, "T2", "subir"));
conf("I. mover troca a fila de uma vez", ok && esc.lerFila(FILA).tarefas.map((x) => x.id).join() === "T2,T1");
ok = trocou(() => nova("mais uma tarefa para a fila de teste"));
conf("I. nova tarefa troca a fila de uma vez, sem sobra de temporário", ok && esc.lerFila(FILA).tarefas.length === 3 && !sobras(dados).length, sobras(dados).join());
{
  const arq = path.join(tmp, "pasta-nova", "estado.json");
  let r = ""; try { esc.gravarAtomico(arq, "{\"a\":1}"); esc.gravarAtomico(arq, "{\"a\":2}"); r = fs.readFileSync(arq, "utf8"); } catch (e) { r = e.message; }
  conf("I. gravarAtomico cria a pasta, substitui o conteúdo e não deixa temporário", r === "{\"a\":2}" && !sobras(path.dirname(arq)).length, r);
  // rodada de verdade (nada para fazer): o robo_status.json que já existia é trocado, não reescrito por cima
  const d = fs.mkdtempSync(path.join(tmp, "estado-")); fs.mkdirSync(path.join(d, "estado"));
  fs.writeFileSync(path.join(d, "config.json"), JSON.stringify({ pastaBase: ".." }));
  fs.writeFileSync(path.join(d, "FILA_ATUAL.md"), "# fila sem tarefa\n");
  const st = path.join(d, "estado", "robo_status.json"); fs.writeFileSync(st, "{}");
  void ino(st);
  spawnSync(process.execPath, [path.join(R, "empurrar_claude.mjs")], { cwd: R, encoding: "utf8", timeout: 60000, env: { ...process.env, ROBO_DADOS: d, CLAUDE_CMD: `node "${path.join(R, "testes", "claude_falso.mjs")}"` } });
  let lido = {}; try { lido = JSON.parse(fs.readFileSync(st, "utf8")); } catch {}
  // (o número do arquivo pode ser reaproveitado pelo Linux entre as duas trocas da rodada: só conferimos o resultado e que não sobrou temporário)
  conf("I. robo_status.json é trocado de uma vez pela rodada", lido.estado === "parado" && !sobras(path.dirname(st)).length, JSON.stringify(lido));
}

// D. config.json: BOM é lido; arquivo que não dá para ler NÃO cai nos padrões (mais permissivos): vira
//    "somente tela" com o erro à vista; e o envio pela tela só liga com true de verdade.
const URL_CONFIG = pathToFileURL(path.join(R, "config.mjs")).href;
function pastaComConfig(conteudo) { const d = fs.mkdtempSync(path.join(tmp, "cfg-")); if (conteudo !== null) fs.writeFileSync(path.join(d, "config.json"), conteudo); return d; }
function configDe(conteudo) { // a config é lida uma vez, na importação: cada caso roda num processo à parte
  const r = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { CONFIG as c } from ${JSON.stringify(URL_CONFIG)}; console.log(JSON.stringify({ porta: c.porta, somenteTela: c.somenteTela, permitirEnvio: c.permitirEnvio, erro: c.erroConfig || null, projetos: Object.keys(c.projetos) }))`],
    { encoding: "utf8", env: { ...process.env, ROBO_DADOS: pastaComConfig(conteudo) } });
  try { return JSON.parse(r.stdout); } catch { return { falhou: r.stderr }; }
}
let c = configDe("\uFEFF" + JSON.stringify({ porta: 8123, permitirEnvio: false, projetos: { p: { trabalho: "x" } } }));
conf("D. config.json com BOM é lido (não cai nos padrões)", c.porta === 8123 && c.permitirEnvio === false && c.projetos.join() === "p" && !c.erro && c.somenteTela === false, JSON.stringify(c));
const quebrado = '{ "permitirEnvio": false, "projetos": { "p": { "trabalho": "x" } }, }';
c = configDe(quebrado);
conf("D. config.json quebrado: somente tela, envio desligado e erro guardado", c.somenteTela === true && c.permitirEnvio === false && /config\.json/.test(c.erro || ""), JSON.stringify(c));
conf("D. permitirEnvio só vale com true de verdade", configDe('{ "permitirEnvio": "false" }').permitirEnvio === false && configDe('{ "permitirEnvio": 0 }').permitirEnvio === false && configDe('{ "permitirEnvio": true }').permitirEnvio === true);
c = configDe(null);
conf("D. sem config.json continuam os padrões (sem erro)", c.permitirEnvio === true && c.somenteTela === false && !c.erro, JSON.stringify(c));
{
  const d = pastaComConfig(quebrado);
  const filaTxt = "- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | tarefa que não pode rodar com a config quebrada\n";
  fs.writeFileSync(path.join(d, "FILA_ATUAL.md"), filaTxt);
  const arqAuto = path.join(d, "estado", "automatico.json"); fs.mkdirSync(path.dirname(arqAuto)); fs.writeFileSync(arqAuto, "{}");
  const inoAuto = ino(arqAuto);
  const env = { ...process.env, ROBO_DADOS: d, ROBO_PORTA: String(await portaLivre()), CLAUDE_CMD: `node "${path.join(R, "testes", "claude_falso.mjs")}"` };
  const r = spawnSync(process.execPath, [path.join(R, "empurrar_claude.mjs")], { cwd: R, encoding: "utf8", timeout: 60000, env });
  conf("D. config quebrada: a rodada sai com erro e não toca na fila", r.status === 1 && /Configuração com erro/.test(r.stderr) && fs.readFileSync(path.join(d, "FILA_ATUAL.md"), "utf8") === filaTxt, r.stdout + r.stderr);
  const app = spawn(process.execPath, [path.join(R, "robo_app.mjs")], { cwd: R, stdio: "ignore", env });
  try {
    await new Promise((ok) => setTimeout(ok, 3000));
    const pag = await (await fetch(`http://127.0.0.1:${env.ROBO_PORTA}/`)).text();
    conf("D. a tela mostra SOMENTE TELA e o erro da configuração", /SOMENTE TELA/.test(pag) && /Configuração com erro/.test(pag) && !/action="\/(ativar|pausar)"/.test(pag), pag.slice(0, 300));
    conf("I. automatico.json é trocado de uma vez pela tela", ino(arqAuto) !== inoAuto && JSON.parse(fs.readFileSync(arqAuto, "utf8")).pid === app.pid);
  } finally { app.kill(); }
}

fs.rmSync(tmp, { recursive: true, force: true });
