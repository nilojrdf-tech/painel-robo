import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const S = path.dirname(fileURLToPath(import.meta.url)); // pasta dos testes (Claude falso)
const FALSO = path.join(S, "claude_falso.mjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bloco1-"));
const robo = path.join(tmp, "robo"); fs.mkdirSync(robo);
process.env.ROBO_DADOS = robo; // dados do teste ficam na pasta temporária
for (const f of fs.readdirSync(R).filter((f) => f.endsWith(".mjs"))) fs.copyFileSync(path.join(R, f), path.join(robo, f));
fs.writeFileSync(path.join(robo, "robo_settings.json"), "{}");
fs.writeFileSync(path.join(robo, "config.json"), JSON.stringify({ pastaBase: "..", maxCiclos: 1, tolerancias: { BAIXA: { minutos: 0.1 } } }));
const g = (cwd, ...a) => { const r = spawnSync("git", a, { cwd, encoding: "utf8" }); return (r.stdout || "").trim(); };
const conf = (nome, ok, extra = "") => { console.log(`${ok ? "OK    " : "FALHOU"} ${nome}${ok ? "" : "  " + String(extra).slice(0, 600)}`); };
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// remoto + clone de trabalho na branch feature
const remoto = path.join(tmp, "remoto.git"); spawnSync("git", ["init", "-q", "--bare", "-b", "main", remoto]);
const clonar = (nome) => { const d = path.join(tmp, nome); spawnSync("git", ["clone", "-q", remoto, d]); g(d, "config", "user.name", "t"); g(d, "config", "user.email", "t@t"); return d; };
const outro = clonar("Outro");
fs.mkdirSync(path.join(outro, "src")); fs.writeFileSync(path.join(outro, "src", "a.txt"), "base\n"); fs.writeFileSync(path.join(outro, "src", "c.txt"), "linha\n");
g(outro, "add", "-A"); g(outro, "commit", "-qm", "base"); g(outro, "push", "-q", "-u", "origin", "HEAD:main");
const proj = clonar("Proj"); g(proj, "switch", "-q", "-c", "feature"); g(proj, "push", "-q", "-u", "origin", "feature");

const FILA = path.join(robo, "FILA_ATUAL.md");
const ARGS = path.join(tmp, "args.txt"), PROMPT = path.join(tmp, "prompt.txt"), NETO = path.join(tmp, "neto.txt");
function rodar(linha, modo, extraEnv = {}) {
  fs.writeFileSync(FILA, `# fila\n${linha}\n`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(robo, "empurrar_claude.mjs")], { cwd: robo, encoding: "utf8", timeout: 120000,
    env: { ...process.env, FILA, CLAUDE_CMD: `node "${FALSO}"`, FAKE_MODO: modo, FAKE_ARGS: ARGS, FAKE_PROMPT: PROMPT, FAKE_NETO: NETO, ...extraEnv } });
  const diarios = fs.existsSync(path.join(robo, "diario")) ? fs.readdirSync(path.join(robo, "diario")).sort() : [];
  const d = diarios.length ? JSON.parse(fs.readFileSync(path.join(robo, "diario", diarios.at(-1)), "utf8")) : null;
  fs.rmSync(path.join(robo, "diario"), { recursive: true, force: true });
  return { fila: fs.readFileSync(FILA, "utf8"), saida: r.stdout + r.stderr, d, seg: (Date.now() - t0) / 1000 };
}

// A. dentro do escopo: [~], sem exceção, turnos e vigia da prioridade ALTA, escopo no ambiente e no prompt
let r = rodar("- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Escopo: src/** | Fazer a tarefa dentro do escopo", "ok");
conf("A. dentro do escopo vira [~] sem exceção", /- \[~\] T1/.test(r.fila) && r.d && !r.d.excecao, r.saida);
const args = fs.readFileSync(ARGS, "utf8");
conf("A. ALTA usa --max-turns 40, vigia 5 e ROBO_ESCOPO", /--max-turns 40/.test(args) && /--VIGIA=5/.test(args) && /--ESCOPO=src\/\*\*/.test(args), args);
conf("A. o prompt avisa o escopo", /ESCOPO desta tarefa: só altere arquivos em src\/\*\*/.test(fs.readFileSync(PROMPT, "utf8")));

// B. fora do escopo (mudado por fora do guarda): [!] com exceção de escopo
r = rodar("- [ ] T2 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Escopo: src/** | Tarefa que sai do escopo", "fora");
conf("B. fora do escopo vira [!] com EXCEÇÃO de escopo", /- \[!\] T2[^\n]*\n  - MOTIVO: EXCEÇÃO de escopo[^\n]*outro\/x\.txt/.test(r.fila) && r.d?.excecao?.tolerancia === "escopo", r.fila);

// C. arquivos demais (MaxArquivos da fila)
r = rodar("- [ ] T3 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | MaxArquivos: 3 | Tarefa que mexe em arquivos demais", "muitos");
conf("C. 5 arquivos com MaxArquivos 3 vira [!] (exceção de arquivos)", /- \[!\] T3[^\n]*\n  - MOTIVO: EXCEÇÃO de arquivos: 5 \(tolerância 3\)/.test(r.fila), r.fila);
conf("C. sem Escopo: comportamento antigo (sem checar escopo)", r.d?.excecao?.tolerancia === "arquivos");

// D. merge da main: 8 arquivos novos na main; tarefa com escopo src/** e MaxArquivos 3 não pode estourar
for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(outro, `main_${i}.txt`), String(i));
g(outro, "add", "-A"); g(outro, "commit", "-qm", "main andou"); g(outro, "push", "-q", "origin", "HEAD:main"); g(proj, "fetch", "-q");
const esc = await import(pathToFileURL(path.join(robo, "escalonador.mjs")).href);
let t = esc.lerFila(FILA).tarefas[0];
fs.writeFileSync(FILA, "- [ ] T4 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Escopo: src/** | MaxArquivos: 3 | Merge: main | Trazer a main e ajustar\n");
t = esc.lerFila(FILA).tarefas[0];
let pr = esc.prontidao(t);
conf("D. atrás da main sem conflito é só aviso", !pr.some((i) => i.bloqueia) && pr.some((i) => /em dia com origin\/main/.test(i.item) && !i.ok), JSON.stringify(pr));
r = rodar("- [ ] T4 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Escopo: src/** | MaxArquivos: 3 | Merge: main | Trazer a main e ajustar", "merge");
conf("D. merge da main não estoura escopo nem arquivos (desconta a main)", /- \[~\] T4/.test(r.fila) && r.d && !r.d.excecao && r.d.descontouMerge && r.d.arquivosTarefa.join() === "src/a.txt", JSON.stringify({ fila: r.fila, d: r.d && { ex: r.d.excecao, arq: r.d.arquivosTarefa, desc: r.d.descontouMerge } }));
g(proj, "push", "-q");

// E. tempo estourado: derruba a árvore (neto morto), [!], pasta preservada
r = rodar("- [ ] T5 | BAIXA | Area: a | Depende: nenhuma | Pasta: Proj | Tarefa que trava", "lento");
const neto = Number(fs.readFileSync(NETO, "utf8"));
await new Promise((ok) => setTimeout(ok, 1500));
conf("E. estouro de tempo vira [!] com EXCEÇÃO de tempo", /- \[!\] T5[^\n]*\n  - MOTIVO: EXCEÇÃO de tempo/.test(r.fila) && r.seg < 60, `${r.seg}s ${r.fila}`);
conf("E. o processo neto foi encerrado (taskkill /T)", neto > 0 && !vivo(neto), `neto ${neto} vivo=${vivo(neto)}`);
conf("E. sem reset: o trabalho pela metade ficou na pasta", fs.existsSync(path.join(proj, "src", "meio.txt")) && g(proj, "status", "--porcelain").includes("meio.txt"));
conf("E. BAIXA usa --max-turns 25 e vigia 3", /--max-turns 25/.test(fs.readFileSync(ARGS, "utf8")) && /--VIGIA=3/.test(fs.readFileSync(ARGS, "utf8")));
conf("E2. fila usa o nível padrão: --model sonnet --effort medium e --output-format json", /--output-format json --model sonnet --effort medium/.test(fs.readFileSync(ARGS, "utf8")));
fs.rmSync(path.join(proj, "src", "meio.txt"));

// F. conflito real previsto bloqueia; com "Merge: main" vira aviso
fs.writeFileSync(path.join(outro, "src", "c.txt"), "linha da main\n"); g(outro, "commit", "-qam", "main mexe em c"); g(outro, "push", "-q", "origin", "HEAD:main");
fs.writeFileSync(path.join(proj, "src", "c.txt"), "linha da feature\n"); g(proj, "commit", "-qam", "feature mexe em c"); g(proj, "fetch", "-q");
fs.writeFileSync(FILA, "- [ ] T6 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Tarefa comum\n- [ ] T7 | ALTA | Area: b | Depende: nenhuma | Pasta: Proj | Merge: main | Resolver o conflito com a main\n");
let av = esc.avaliar(esc.lerFila(FILA).tarefas);
const [t6, t7] = av.avaliadas;
conf("F. conflito previsto bloqueia tarefa comum", t6.situacao === "pasta" && /conflito em src\/c\.txt/.test(t6.motivo), JSON.stringify(t6.motivo));
conf("F. com Merge: main o conflito é só aviso (tarefa pronta)", t7.situacao === "pronta" && esc.prontidao(t7).some((i) => /conflito previsto/.test(i.item) && !i.bloqueia), t7.motivo);

// G. WIP: 3 [~]; tarefa nova barrada, devolvida passa
fs.writeFileSync(FILA, `- [~] W1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | um
- [~] W2 | ALTA | Area: b | Depende: nenhuma | Pasta: Proj | dois
- [~] W3 | ALTA | Area: c | Depende: nenhuma | Pasta: Proj | tres
- [ ] W4 | CRITICA | Area: d | Depende: nenhuma | Pasta: Proj | nova frente
- [ ] W5 | BAIXA | Area: e | Depende: nenhuma | Pasta: Proj | devolvida antes
  - AJUSTE: faltou um teste (devolvida em hoje)
`);
av = esc.avaliar(esc.lerFila(FILA).tarefas, { checarPastas: false });
const sit = Object.fromEntries(av.avaliadas.map((x) => [x.id, x.situacao]));
conf("G. WIP no teto: tarefa nova fica em 'wip'", sit.W4 === "wip" && /limite de WIP: 3/.test(av.avaliadas[3].motivo), JSON.stringify(sit));
conf("G. devolvida roda mesmo no teto (é a escolhida)", sit.W5 === "pronta" && av.escolhida?.id === "W5");
av = esc.avaliar(esc.lerFila(FILA).tarefas, { checarPastas: false, maxAguardando: 0 });
conf("G. maxAguardandoHumano 0 = sem limite", av.escolhida?.id === "W4");

// H. exigência ausente bloqueia
esc.CONFIG.exigencias = ["nao_existe/python.exe"];
fs.writeFileSync(FILA, "- [ ] H1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Merge: main | x\n");
pr = esc.prontidao(esc.lerFila(FILA).tarefas[0]);
conf("H. exigência ausente (.venv) bloqueia", pr.some((i) => i.bloqueia && /nao_existe\/python\.exe/.test(i.item)));
esc.CONFIG.exigencias = [];
conf("H. Escopo inválido na fila bloqueia", esc.prontidao(esc.lerFila((fs.writeFileSync(FILA, "- [ ] H2 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Escopo: ../fora | x\n"), FILA)).tarefas[0]).some((i) => i.bloqueia && /Escopo/.test(i.item)));

// I. CLI do Claude não responde: para sem tocar na fila
fs.writeFileSync(FILA, "- [ ] I1 | ALTA | Area: z | Depende: nenhuma | Pasta: Proj | Merge: main | x\n");
const antes = fs.readFileSync(FILA, "utf8");
const ri = spawnSync(process.execPath, [path.join(robo, "empurrar_claude.mjs")], { cwd: robo, encoding: "utf8", env: { ...process.env, FILA, CLAUDE_CMD: `node "${path.join(S, "claude_quebrado.mjs")}"` } });
conf("I. claude --version falhando: para e não mexe na fila", /não respondeu a --version/.test(ri.stdout + ri.stderr) && fs.readFileSync(FILA, "utf8") === antes, ri.stdout + ri.stderr);

// J. guarda: escopo com caminhos do Windows
const guarda = (ferramenta, arquivo, env) => spawnSync(process.execPath, [path.join(robo, "guarda_comandos.mjs")], { encoding: "utf8",
  input: JSON.stringify({ tool_name: ferramenta, tool_input: { file_path: arquivo }, cwd: proj }), env: { ...process.env, CLAUDE_PROJECT_DIR: proj, AUTOPILOTO: "1", ROBO_ESCOPO: "src/**", ROBO_PERMITE: "docs/painel.html", ...env } }).status;
const minusc = proj.replace(/^([A-Z]):/, (m, d) => d.toLowerCase() + ":");
if (process.platform === "win32") conf("J. Edit dentro do escopo (\\, drive minúsculo) passa", guarda("Edit", minusc + "\\src\\b.txt") === 0);  // só faz sentido com caminho do Windows
conf("J. Edit relativo dentro do escopo passa", guarda("Write", "src/novo.txt") === 0);
conf("J. Edit fora do escopo é barrado", guarda("Edit", proj + "\\outro\\x.txt") === 2);
conf("J. MultiEdit fora do escopo é barrado", guarda("MultiEdit", "backend/app.py") === 2);
conf("J. arquivo fora da worktree é barrado", guarda("Write", path.join(tmp, "Outro", "src", "a.txt")) === 2);
conf("J. Permite libera o arquivo de docs mesmo fora do escopo", guarda("Edit", proj + "/docs/painel.html") === 0);
conf("J. docs sem Permite continua barrado", guarda("Edit", "docs/outro.md") === 2);
conf("J. sem Escopo: só docs é barrado", guarda("Edit", "backend/app.py", { ROBO_ESCOPO: "" }) === 0);
conf("J. fora do piloto automático nada é barrado", guarda("Edit", "outro/x.txt", { AUTOPILOTO: "" }) === 0);
