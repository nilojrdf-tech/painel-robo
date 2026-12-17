// Onde fica o local/ deste projeto: o da pasta principal, mesmo rodando numa pasta de trabalho
// (.trabalho/<tarefa>, uma git worktree que não tem local/ própria).
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Pasta principal do projeto: a dona do .git (vale para a principal e para as worktrees). */
export function raizPrincipal(raiz = RAIZ) {
  const r = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: raiz, encoding: "utf8" });
  const comum = (r.stdout || "").trim();
  return r.status === 0 && comum && path.basename(comum) === ".git" ? path.dirname(path.resolve(comum)) : raiz;
}

export const pastaLocal = (raiz = RAIZ) => path.join(raizPrincipal(raiz), "local");
