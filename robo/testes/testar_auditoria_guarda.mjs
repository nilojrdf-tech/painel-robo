// Auditoria do guarda (gancho PreToolUse): o que ele deixava passar e o que barrava sem precisar.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const conf = (n, ok, x = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${n}${ok ? "" : "  " + String(x).slice(0, 400)}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "auditoria-guarda-"));
const proj = path.join(tmp, "projeto", ".trabalho", "tarefa"); fs.mkdirSync(proj, { recursive: true });
const GUARDA = path.join(R, "guarda_comandos.mjs");
const chamar = (entrada, env) => spawnSync(process.execPath, [GUARDA], { encoding: "utf8", input: JSON.stringify({ cwd: proj, ...entrada }),
  env: { ...process.env, CLAUDE_PROJECT_DIR: proj, AUTOPILOTO: "1", ROBO_ESCOPO: "", ROBO_PERMITE: "", ...env } }).status;

// F. Edição que sai da pasta de trabalho é barrada mesmo em tarefa SEM Escopo.
const editar = (arquivo, env) => chamar({ tool_name: "Edit", tool_input: { file_path: arquivo } }, env);
conf("F. sem Escopo: arquivo do checkout principal (fora da pasta) é barrado", editar(path.join(tmp, "projeto", "README.md")) === 2);
conf("F. sem Escopo: caminho relativo com ../ é barrado", editar("../../local/robo/FILA_ATUAL.md") === 2);
conf("F. sem Escopo: Write fora também", chamar({ tool_name: "Write", tool_input: { file_path: path.join(tmp, "outro.txt") } }) === 2);
conf("F. nem o Permite libera o que está fora da pasta", editar("../fora.md", { ROBO_PERMITE: "../fora.md" }) === 2);
conf("F. dentro da pasta continua passando (absoluto e relativo)", editar(path.join(proj, "src", "a.txt")) === 0 && editar("src/a.txt") === 0);
conf("F. fora do piloto automático nada muda", editar(path.join(tmp, "outro.txt"), { AUTOPILOTO: "" }) === 0);

// K. Comandos: o guarda lê o comando em palavras (programa e opções), não só o texto.
const cmd = (command, env) => chamar({ tool_name: "Bash", tool_input: { command } }, env);
const cada = (titulo, esperado, lista, env) => { for (const c of lista) { const s = cmd(c, env); conf(`K. ${titulo}: ${c.split("\n")[0].slice(0, 70)}`, s === esperado, `saiu ${s}`); } };
const HEREDOC = (corpo, depois = "") => `git commit -m "$(cat <<'EOF'\n${corpo}\nEOF\n)"${depois}`;
cada("barrado no piloto automático (git com opções, caminho, aspas, .exe)", 2, [
  "git -C . push", "git -c user.name=x push origin HEAD", "git --no-pager push", "git --git-dir=.git push",
  "git --git-dir .git --work-tree . push", "git.exe push", '"git" push', '& "C:\\Program Files\\Git\\cmd\\git.exe" push',
  "/usr/bin/git push", "rtk git -C . push", "git send-pack origin HEAD", 'bash -c "git -C . push"',
  'git commit -m "ok" && git -C . push',
]);
cada("barrado no piloto automático (merge de PR por outro caminho)", 2, [
  "gh -R dono/repo pr merge 3", "gh pr -R dono/repo merge 3 --squash", "gh --repo dono/repo pr merge 3",
  "gh api -X PUT repos/dono/repo/pulls/3/merge", "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
]);
cada("barrado sempre (opções em outra ordem ou na forma longa)", 2, [
  "git reset HEAD~1 --hard", "git reset -q --hard", "git -C x reset --hard", "git clean -d -f", "git clean --force -d",
  "git branch --delete --force velha", "git branch -d -f velha", "rm --recursive --force pasta", "rm pasta -rf",
  "git rm --cached -r pasta", "git -C . push --force", "git -C . push origin +main",
], { AUTOPILOTO: "" });
cada("mensagem de commit é texto, não comando", 0, [
  'git commit -m "nao faz git push"', 'git commit -m "remove DROP TABLE antigo"', "git commit -m 'troca rm -rf por lixeira'",
  'git commit -am "cita git reset --hard e gh pr merge"', 'git -C . commit -m "fala de git push"', 'rtk git commit -m "fala de git push"',
  HEREDOC("Guarda: para de barrar `git push` citado\n\nNão é \"git reset --hard\" de verdade, é só texto.\n\nCo-Authored-By: Alguém"),
]);
cada("mensagem que roda comando continua barrada", 2, [
  'git commit -m "$(git -C . push)"', 'git commit -m "x $(git push)"', "eval git commit -m '; git push'",
  'git commit -m "texto" ; git push', HEREDOC("texto comum", " && git push"),
  `git commit -m "$(cat <<'EOF'\ntexto\nEOF\ngit push\ncat <<'EOF'\nmais texto\nEOF\n)"`,
]);
cada("o que já era barrado continua", 2, [
  "git push", "rtk git push", "gh pr merge 3", "git clean -xdf", "rm -fr pasta", "rmdir /S pasta", "git rm -r docs/velho",
  "git push origin :branch", "git reset --hard", "git branch -D velha", "Remove-Item pasta -Recurse", 'psql -c "DROP TABLE clientes"',
]);
cada("o que é inofensivo continua passando", 0, [
  "git -C . status", "git --no-pager log --oneline -5", 'git stash push -m "guarda o que estava solto"', "gh pr view 3 --json mergeable",
  'gh pr create --title "Corrige a fila" --body "Ver a descrição"', "rm arquivo.txt -f", "git reset --soft HEAD~1", "git clean -n -d",
  "git branch -d velha", "docker run --rm -it imagem", "git add -A && git commit -m \"wip\"", "git reset HEAD@{1}",
]);
cada("fora do piloto automático o push comum continua liberado", 0, ["git push", "git -C . push origin HEAD", "gh -R dono/repo pr merge 3"], { AUTOPILOTO: "" });

fs.rmSync(tmp, { recursive: true, force: true });
