// Hook Stop: não deixa o Claude encerrar o turno com testes vermelhos.
// Exit 2 + mensagem no stderr => o Claude lê a mensagem e volta a trabalhar.
// Cada atuação vira uma linha em <dados>/estado/vigia.jsonl (o robô e o painel leem).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PASTA_DADOS } from "./caminhos.mjs";

const RAIZ = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const NOME_PASTA = path.basename(RAIZ);
const ESTADO = path.join(PASTA_DADOS, "estado");
const SEGURO = NOME_PASTA.replace(/[^\w.-]/g, "_");
const ARQUIVO_CONTADOR = path.join(ESTADO, `vigia_rodadas_${SEGURO}`);
const TRAVA = path.join(ESTADO, `vigia_rodando_${SEGURO}`);
const REGISTRO = path.join(ESTADO, "vigia.jsonl");
const MAX_RODADAS = Number(process.env.VIGIA_MAX_RODADAS) || 5;

// Consome o JSON que o Claude Code manda no stdin (não usado, mas evita pipe pendurado).
try { fs.readFileSync(0, "utf8"); } catch {}
fs.mkdirSync(ESTADO, { recursive: true });

const zerar = () => fs.rmSync(ARQUIVO_CONTADOR, { force: true });
const rodadasAtuais = () => Number(fs.existsSync(ARQUIVO_CONTADOR) && fs.readFileSync(ARQUIVO_CONTADOR, "utf8")) || 0;
function registrar(resultado, extra = {}) {
  try {
    fs.appendFileSync(REGISTRO, JSON.stringify({ quando: Date.now(), pasta: NOME_PASTA, resultado, robo: process.env.AUTOPILOTO === "1", ...extra }) + "\n");
  } catch {}
}

// Pasta onde a suíte roda: backend/ se existir backend/tests, senão a raiz.
const PASTA_TESTES = fs.existsSync(path.join(RAIZ, "backend", "tests")) ? path.join(RAIZ, "backend") : RAIZ;

// Raiz do checkout principal (numa worktree, a .venv costuma ficar só lá).
function raizCheckoutPrincipal() {
  const r = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: RAIZ, encoding: "utf8" });
  return r.status === 0 ? path.dirname(r.stdout.trim()) : null;
}

// Procura o Python da venv: primeiro nesta pasta, depois no checkout principal.
function acharPythonDaVenv() {
  const binario = process.platform === "win32" ? path.join("Scripts", "python.exe") : path.join("bin", "python");
  for (const base of [...new Set([RAIZ, raizCheckoutPrincipal()].filter(Boolean))]) {
    for (const venv of [".venv", "venv", "backend/.venv", "backend/venv"]) {
      const candidato = path.join(base, venv, binario);
      if (fs.existsSync(candidato)) return candidato;
    }
  }
  return null;
}

// Por padrão roda SÓ os testes que falharam na última execução (--lf), e nada se não houver
// falha registrada (--lfnf=none -> exit 5). A suíte inteira leva mais de 1h nesta máquina.
// VIGIA_COMPLETO=1 força a suíte toda.
let COMANDO_TESTE = process.env.VIGIA_TESTE;
if (!COMANDO_TESTE) {
  const escopo = process.env.VIGIA_COMPLETO === "1" ? "-x" : "--lf --lfnf=none";
  COMANDO_TESTE = `"${acharPythonDaVenv() || "python"}" -m pytest -q ${escopo} -p no:warnings`;
}

if (rodadasAtuais() >= MAX_RODADAS) {
  zerar();
  registrar("liberou_no_teto", { rodada: MAX_RODADAS });
  process.exit(0); // atingiu o teto: deixa parar e devolve para você
}

// Trava: dois pytest ao mesmo tempo colidem no mesmo arquivo .db de teste.
try {
  if (Date.now() - fs.statSync(TRAVA).mtimeMs < 15 * 60 * 1000) { registrar("pulou_outro_rodando"); process.exit(0); }
} catch {}
fs.writeFileSync(TRAVA, String(process.pid));
process.on("exit", () => fs.rmSync(TRAVA, { force: true }));

const r = spawnSync(COMANDO_TESTE, { cwd: PASTA_TESTES, shell: true, encoding: "utf8", timeout: 9 * 60 * 1000, killSignal: "SIGKILL" });

// Estourou o tempo: não bloqueia (senão vira loop caro).
if (r.status === null) {
  registrar("liberou_timeout");
  console.log(`[VIGIA] ${COMANDO_TESTE} passou de 9 min e foi interrompido; parada liberada.`);
  process.exit(0);
}
// 0 = verde; 5 = nenhum teste a rodar; 9009/127 = comando não encontrado.
if ([0, 5, 127, 9009].includes(r.status)) {
  zerar();
  registrar("liberou", { codigo: r.status });
  process.exit(0);
}

const rodadas = rodadasAtuais() + 1;
fs.writeFileSync(ARQUIVO_CONTADOR, String(rodadas));
const saida = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim().split("\n").slice(-40).join("\n");
registrar("barrou", { rodada: rodadas, codigo: r.status, ultimas: saida.split("\n").slice(-5) });
console.error(
  `[VIGIA ${rodadas}/${MAX_RODADAS}] ${COMANDO_TESTE} (em ${PASTA_TESTES}) ainda está falhando ` +
    `(código ${r.status}). Corrija e rode os testes de novo antes de parar.\n` +
    `Últimas linhas da saída:\n${saida}`
);
process.exit(2);
