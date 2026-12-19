// Auditoria da fila de tarefas: defeitos que só aparecem com git de verdade e com uma rodada do robô
// (Claude falso). Cada bloco é um achado, com o teste que falhava antes da correção.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const S = path.dirname(fileURLToPath(import.meta.url)); // pasta dos testes (Claude falso)
const FALSO = path.join(S, "claude_falso.mjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "auditoria-git-"));
const robo = path.join(tmp, "robo"); fs.mkdirSync(robo);
process.env.ROBO_DADOS = robo; // dados do teste ficam na pasta temporária
for (const f of fs.readdirSync(R).filter((f) => f.endsWith(".mjs"))) fs.copyFileSync(path.join(R, f), path.join(robo, f));
fs.writeFileSync(path.join(robo, "robo_settings.json"), "{}");
fs.writeFileSync(path.join(robo, "config.json"), JSON.stringify({ pastaBase: "..", maxCiclos: 2, detectarMergeMinutos: 0 }));
const g = (cwd, ...a) => { const r = spawnSync("git", a, { cwd, encoding: "utf8" }); return (r.stdout || "").trim(); };
const conf = (nome, ok, extra = "") => { console.log(`${ok ? "OK    " : "FALHOU"} ${nome}${ok ? "" : "  " + String(extra).slice(0, 600)}`); };

// remoto + clones (um "de fora", que mexe na main, e as pastas de trabalho)
const remoto = path.join(tmp, "remoto.git"); spawnSync("git", ["init", "-q", "--bare", "-b", "main", remoto]);
const clonar = (nome) => { const d = path.join(tmp, nome); spawnSync("git", ["clone", "-q", remoto, d]); g(d, "config", "user.name", "t"); g(d, "config", "user.email", "t@t"); return d; };
const outro = clonar("Outro");
fs.mkdirSync(path.join(outro, "src")); fs.writeFileSync(path.join(outro, "src", "a.txt"), "base\n");
g(outro, "add", "-A"); g(outro, "commit", "-qm", "base"); g(outro, "push", "-q", "-u", "origin", "HEAD:main");
const proj = clonar("Proj"); g(proj, "switch", "-q", "-c", "feature");

const FILA = path.join(robo, "FILA_ATUAL.md");
function rodar(fila, modo, extraEnv = {}) {
  fs.writeFileSync(FILA, `# fila\n${fila}\n`);
  const r = spawnSync(process.execPath, [path.join(robo, "empurrar_claude.mjs")], { cwd: robo, encoding: "utf8", timeout: 120000,
    env: { ...process.env, FILA, CLAUDE_CMD: `node "${FALSO}"`, FAKE_MODO: modo, ...extraEnv } });
  const diarios = fs.existsSync(path.join(robo, "diario")) ? fs.readdirSync(path.join(robo, "diario")).sort() : [];
  const d = diarios.length ? JSON.parse(fs.readFileSync(path.join(robo, "diario", diarios.at(-1)), "utf8")) : null;
  fs.rmSync(path.join(robo, "diario"), { recursive: true, force: true });
  return { fila: fs.readFileSync(FILA, "utf8"), saida: r.stdout + r.stderr, d, status: r.status };
}

// B. Cota do plano esgotada é problema de ambiente: encerra a rodada e NÃO marca [!] em cascata.
const duas = "- [ ] T1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Primeira tarefa da fila\n- [ ] T2 | ALTA | Area: b | Depende: nenhuma | Pasta: Proj | Segunda tarefa, de outra área";
for (const [modo, texto] of [["limite", "hit your session limit"], ["limite_semana", "Weekly limit"], ["limite_json", "hit your limit"]]) {
  const r = rodar(duas, modo);
  conf(`B. limite do plano (${modo}) para a rodada sem marcar [!]`, r.status === 1 && /- \[ \] T1/.test(r.fila) && /- \[ \] T2/.test(r.fila) && !/MOTIVO/.test(r.fila) && r.saida.includes(`problema de ambiente (${texto}`), r.fila + r.saida.slice(-300));
}

// C. Main com merges de PR: o desconto do "Merge: main" tem de usar o merge da tarefa, não um merge de PR antigo.
const gd = (cwd, data, ...a) => spawnSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: data, GIT_COMMITTER_DATE: data } });
function prNaMain(nome, arquivos, data) { // branch + commit + merge --no-ff, como o botão "Merge pull request"
  gd(outro, data, "switch", "-q", "-c", nome);
  for (const f of arquivos) fs.writeFileSync(path.join(outro, f), nome + "\n");
  gd(outro, data, "add", "-A"); gd(outro, data, "commit", "-qm", `trabalho do ${nome}`);
  gd(outro, data, "switch", "-q", "main"); gd(outro, data, "merge", "-q", "--no-ff", "-m", `Merge pull request ${nome}`, nome);
}
g(outro, "branch", "-M", "main");
prNaMain("pr1", ["pr1.txt"], "2020-01-01T12:00:00");
prNaMain("pr2", Array.from({ length: 8 }, (_, i) => `pr2_${i}.txt`), "2020-02-01T12:00:00");
g(outro, "push", "-q", "origin", "main");
fs.writeFileSync(path.join(proj, "src", "b.txt"), "feature\n"); g(proj, "add", "-A"); g(proj, "commit", "-qm", "trabalho da feature"); g(proj, "fetch", "-q");
let r = rodar("- [ ] T4 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Escopo: src/** | MaxArquivos: 3 | Merge: main | Trazer a main e ajustar", "merge");
conf("C. main com 2 merges de PR: o merge da tarefa desconta a main inteira", /- \[~\] T4/.test(r.fila) && r.d && !r.d.excecao && r.d.descontouMerge && r.d.arquivosTarefa.join() === "src/a.txt",
  JSON.stringify({ fila: r.fila, d: r.d && { ex: r.d.excecao, arq: r.d.arquivosTarefa, desc: r.d.descontouMerge } }));

// E. "Pasta:" que não é a raiz de um checkout (pasta comum dentro do repositório do projeto, como a sobra de uma
//    worktree removida) é impedimento: ali o git responderia pelo repositório de cima.
const pai = clonar("Pai"); g(pai, "switch", "-q", "-c", "branch-do-dono");
fs.writeFileSync(path.join(pai, ".gitignore"), ".trabalho/\n"); g(pai, "add", "-A"); g(pai, "commit", "-qm", "ignora .trabalho");
fs.mkdirSync(path.join(pai, ".trabalho", "solta"), { recursive: true }); // pasta sem .git
g(pai, "worktree", "add", "-q", "-b", "tarefa-boa", path.join(pai, ".trabalho", "boa"));
const robo2 = path.join(tmp, "robo2"); fs.mkdirSync(robo2); // segunda cópia do código, com "projetos" na config
for (const f of fs.readdirSync(R).filter((f) => f.endsWith(".mjs"))) fs.copyFileSync(path.join(R, f), path.join(robo2, f));
fs.writeFileSync(path.join(robo2, "config.json"), JSON.stringify({ projetos: { p: { trabalho: path.join(pai, ".trabalho") } } }));
process.env.ROBO_DADOS = robo2;
const esc2 = await import(pathToFileURL(path.join(robo2, "escalonador.mjs")).href);
process.env.ROBO_DADOS = robo;
const FILA2 = path.join(robo2, "FILA_ATUAL.md");
fs.writeFileSync(FILA2, "- [ ] E1 | ALTA | Area: a | Depende: nenhuma | Projeto: p | Pasta: solta | tarefa numa pasta que não é checkout\n- [ ] E2 | ALTA | Area: b | Depende: nenhuma | Projeto: p | Pasta: boa | tarefa numa worktree de verdade\n");
const [e1, e2] = esc2.lerFila(FILA2).tarefas;
conf("E. pasta comum dentro do repositório do projeto é impedimento", /não é a raiz de um checkout/.test(esc2.impedimentoDaPasta(e1) || ""), String(esc2.impedimentoDaPasta(e1)));
conf("E. worktree de verdade continua pronta", esc2.impedimentoDaPasta(e2) === null, String(esc2.impedimentoDaPasta(e2)));

// G. Lista de arquivos da tarefa: a 1ª letra do primeiro caminho do "git status" não some, nome com acento
//    não vem escapado, e "git status" que falha é impedimento (não "pasta limpa").
r = rodar("- [ ] G1 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Escopo: src/** | Mexer num arquivo e esquecer o commit", "solto");
conf("G. arquivo solto (' M src/a.txt') é lido inteiro: sem falsa exceção de escopo", r.d && !r.d.excecao && r.d.arquivosTarefa.join() === "src/a.txt" && /- \[!\] G1/.test(r.fila) && /MOTIVO: sem commit novo/.test(r.fila),
  JSON.stringify({ fila: r.fila, ex: r.d?.excecao, arq: r.d?.arquivosTarefa }));
g(proj, "checkout", "-q", "--", ".");
r = rodar("- [ ] G2 | ALTA | Area: a | Depende: nenhuma | Pasta: Proj | Escopo: src/** | Criar um arquivo com acento no nome", "acento");
conf("G. arquivo com acento no nome fica dentro do Escopo", /- \[~\] G2/.test(r.fila) && r.d && !r.d.excecao && r.d.arquivosTarefa.join() === "src/relatório.txt", JSON.stringify({ fila: r.fila, ex: r.d?.excecao, arq: r.d?.arquivosTarefa }));
const esc = await import(pathToFileURL(path.join(robo, "escalonador.mjs")).href);
const ruim = clonar("Ruim"); g(ruim, "switch", "-q", "-c", "tarefa");
fs.writeFileSync(FILA, "- [ ] G3 | ALTA | Area: a | Depende: nenhuma | Pasta: Ruim | tarefa numa pasta em que o git status falha\n");
const g3 = esc.lerFila(FILA).tarefas[0];
conf("G. pasta sadia e limpa continua pronta", esc.impedimentoDaPasta(g3) === null, String(esc.impedimentoDaPasta(g3)));
fs.writeFileSync(path.join(ruim, ".git", "index"), "isto não é um índice do git"); // o git status passa a falhar
conf("G. git status que falha é impedimento (falha fechada)", /git status falhou/.test(esc.impedimentoDaPasta(g3) || ""), String(esc.impedimentoDaPasta(g3)));

// J. PR juntado por "squash": o commit da tarefa nunca vira ancestral da main. A tarefa [~] vira [x] quando
//    TODOS os arquivos que o commit dela mudou estão idênticos na origin/main, e só nesse caso.
const sq = clonar("Squash"); g(sq, "switch", "-q", "-c", "tarefa-squash");
fs.writeFileSync(path.join(sq, "src", "j1.txt"), "linha da tarefa\n"); fs.writeFileSync(path.join(sq, "src", "j2 com espaço.txt"), "outra linha\n");
g(sq, "add", "-A"); g(sq, "commit", "-qm", "tarefa J1"); g(sq, "push", "-q", "origin", "tarefa-squash");
const hashJ = g(sq, "rev-parse", "--short", "HEAD");
const filaJ = (extra = "") => fs.writeFileSync(FILA, `- [~] J1 | ALTA | Area: a | Depende: nenhuma | Pasta: Squash | tarefa que vai entrar por squash\n  - NOTA: commit ${hashJ} tarefa J1\n${extra}`);
const naMain = (f) => { g(outro, "switch", "-q", "main"); g(outro, "pull", "-q", "origin", "main"); f(); g(outro, "push", "-q", "origin", "main"); };
filaJ();
conf("J. antes de entrar na main: nada é marcado", esc.detectarMerges(FILA).length === 0 && /- \[~\] J1/.test(fs.readFileSync(FILA, "utf8")));
// NEGATIVO: a main mexe nos mesmos arquivos, mas com outro conteúdo (ex.: o revisor mudou o PR antes de juntar)
naMain(() => { fs.writeFileSync(path.join(outro, "src", "j1.txt"), "linha da tarefa\n"); fs.writeFileSync(path.join(outro, "src", "j2 com espaço.txt"), "conteúdo diferente\n"); g(outro, "add", "-A"); g(outro, "commit", "-qm", "parecido, mas não igual"); });
conf("J. main com conteúdo diferente num dos arquivos NÃO marca", esc.detectarMerges(FILA).length === 0 && /- \[~\] J1/.test(fs.readFileSync(FILA, "utf8")), fs.readFileSync(FILA, "utf8"));
// POSITIVO: squash de verdade (git merge --squash) da branch da tarefa na main
naMain(() => { g(outro, "rm", "-q", "src/j1.txt", "src/j2 com espaço.txt"); g(outro, "commit", "-qm", "desfaz o parecido"); g(outro, "fetch", "-q", "origin"); g(outro, "merge", "--squash", "-q", "origin/tarefa-squash"); g(outro, "commit", "-qm", "tarefa J1 (#1)"); });
conf("J. o commit da tarefa continua fora da história da main (é squash mesmo)", spawnSync("git", ["merge-base", "--is-ancestor", hashJ, "origin/main"], { cwd: outro }).status === 1 && g(outro, "rev-list", "--merges", "-1", "HEAD~1..HEAD") === ""
  && g(outro, "log", "-1", "--format=%s") === "tarefa J1 (#1)" && fs.readFileSync(path.join(outro, "src", "j2 com espaço.txt"), "utf8").trim() === "outra linha");
// Uma tarefa que só trouxe a main para a branch (sem entrar na main) não pode parecer "entrou"
const tr = clonar("Trouxe"); g(tr, "switch", "-q", "-c", "so-trouxe", "HEAD~1"); fs.writeFileSync(path.join(tr, "src", "local.txt"), "trabalho que ainda não entrou\n");
g(tr, "add", "-A"); g(tr, "commit", "-qm", "trabalho local"); g(tr, "merge", "-q", "--no-edit", "origin/main");
filaJ(`- [~] J2 | ALTA | Area: b | Depende: nenhuma | Pasta: Trouxe | tarefa que só trouxe a main para a branch\n  - NOTA: commit ${g(tr, "rev-parse", "--short", "HEAD")} merge da main\n`);
const libJ = esc.detectarMerges(FILA), fJ = fs.readFileSync(FILA, "utf8");
conf("J. squash de verdade: a tarefa vira [x] sozinha", libJ.join() === "J1" && /- \[x\] J1[^\n]*\n  - NOTA: merge detectado \(squash\)/.test(fJ), fJ);
conf("J. quem só trouxe a main para a branch continua em [~]", /- \[~\] J2/.test(fJ), fJ);

fs.rmSync(tmp, { recursive: true, force: true });
