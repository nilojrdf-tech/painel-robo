// Robô empurrador: toca a fila por precedência e área, uma tarefa por vez, cada uma num Claude novo.
//
// Uso (de qualquer pasta):
//   node <pasta-do-robo>/empurrar_claude.mjs             executa
//   node <pasta-do-robo>/empurrar_claude.mjs --simular   só mostra a ordem (não chama o Claude, não grava nada)
//
// Pausar com segurança: crie o arquivo <pasta-do-robo>/PAUSAR. O robô termina a tarefa atual e
// não abre o próximo ciclo. Apague o arquivo para liberar de novo.
//
// O que ele grava (e o painel lê):
//   estado/robo_status.json        estado ao vivo (rodando/parado/pausado), PID, tarefa, ciclo, etapa
//   <pastaProgresso>/<Pasta>.txt   "etapa N de 3 | robô T2: ..." (só se pastaProgresso estiver no config.json)
//   diario/<ID>_<data>.json        diário de obra de cada tarefa: commit, arquivos, tempo, vigia, erro
//   FILA_ATUAL.md                  o novo estado da tarefa ([~], [!] ou [x]), conferido no git
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  FILA_PADRAO, PASTA_ESTADO, ARQ_STATUS, ARQ_PAUSAR, PASTA_DIARIO, pastaProgressoDe, RAIZ_ROBO, PASTA_DADOS,
  CONFIG, lerFila, marcar, gravarAtomico, avaliar, caminhoPasta, git, statusDaPasta, lerVigia, lerStatusRobo, processoVivo, toleranciaDe,
} from "./escalonador.mjs";
import { foraDoEscopoReal } from "./escopo.mjs";
import { escolherFila, argsClaude, registrarGasto, lerGasto } from "./modelos.mjs";
import { tetoDoDia, escolherNoHorario, falhaDeLogin } from "./travas.mjs";
import { adquirirExecucao } from "./trava_execucao.mjs";
import { blocoMemoria, extrairAprendizados, proporDescobertas } from "./memoria.mjs";

const FILA = process.env.FILA || FILA_PADRAO;
// Settings do Claude: as permissões vêm de <dados>/robo_settings.json (de quem usa: comandos de teste do
// projeto etc.); os ganchos de segurança são sempre os deste código, apontando para onde ele estiver.
// O resultado vai para <dados>/estado/settings_efetivo.json, que é o arquivo passado ao Claude.
function montarSettings() {
  let base = {};
  const arq = path.join(PASTA_DADOS, "robo_settings.json");
  const exemplo = path.join(RAIZ_ROBO, "robo_settings.exemplo.json");
  if (fs.existsSync(arq)) base = JSON.parse(fs.readFileSync(arq, "utf8"));
  else if (fs.existsSync(exemplo)) base = JSON.parse(fs.readFileSync(exemplo, "utf8"));
  const no = (f) => `node "${path.join(RAIZ_ROBO, f).replace(/\\/g, "/")}"`;
  base.hooks = {
    ...(base.hooks || {}),
    PreToolUse: [{ matcher: "Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit", hooks: [{ type: "command", command: no("guarda_comandos.mjs") }] }],
    Stop: [{ hooks: [{ type: "command", command: no("vigia_stop.mjs"), timeout: 600 }] }],
  };
  const saida = path.join(PASTA_ESTADO, "settings_efetivo.json");
  gravarAtomico(saida, JSON.stringify(base, null, 2));
  return saida;
}
let SETTINGS = null; // só montado depois de pegar a trava de execução (e nunca na simulação)
const MAX_CICLOS = Number(process.env.MAX_CICLOS) || CONFIG.maxCiclos;
// MAX_TURNOS no ambiente vale para todas; senão, a tolerância da prioridade (config "tolerancias").
const MAX_TURNOS_FIXO = Number(process.env.MAX_TURNOS) || null;
const CLAUDE_CMD = process.env.CLAUDE_CMD || "claude"; // os testes trocam por um Claude falso
const SIMULAR = process.argv.includes("--simular");
const ETAPAS = 3; // 1 Claude trabalhando · 2 conferindo no git · 3 resultado

// ---------- estado ao vivo ----------
const inicioRodada = Date.now();
let status = { estado: "rodando", pid: process.pid, inicio: inicioRodada, ciclo: 0, maxCiclos: MAX_CICLOS };

function gravarStatus(mudancas = {}) {
  if (SIMULAR) return;
  status = { ...status, ...mudancas, atualizado: Date.now() };
  gravarAtomico(ARQ_STATUS, JSON.stringify(status, null, 2)); // a tela lê este arquivo a toda hora: nunca pela metade
}

// Progresso na pasta de progresso do PROJETO da tarefa (o painel mostra a barra); sem projeto, na geral.
function gravarProgresso(t, etapa, texto) {
  const pasta = pastaProgressoDe(t);
  if (SIMULAR || !pasta || !/^[\w.-]+$/.test(t.pasta)) return;
  fs.mkdirSync(pasta, { recursive: true });
  const linha = `etapa ${etapa} de ${ETAPAS} | robô ${t.id}: ${texto}`.slice(0, 200);
  fs.writeFileSync(path.join(pasta, `${t.pasta}.txt`), linha + "\n");
}

function gravarDiario(t, dados) {
  const carimbo = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16);
  const arq = path.join(PASTA_DIARIO, `${t.id}_${carimbo}.json`);
  gravarAtomico(arq, JSON.stringify({ tarefa: t.id, pasta: t.pasta, ...dados }, null, 2));
  return arq;
}

function encerrar(estado, motivo, codigo = 0) {
  gravarStatus({ estado, motivo, tarefa: null, etapa: null, fim: Date.now() });
  if (motivo) console[codigo ? "error" : "log"](`\n[${estado.toUpperCase()}] ${motivo}`);
  process.exit(codigo);
}

// Ctrl+C: registra que parou, em vez de o painel achar que ainda está rodando.
process.on("SIGINT", () => encerrar("parado", "interrompido com Ctrl+C", 130));

// ---------- prompt ----------
// Ajustes pedidos na revisão (o mais novo fica logo abaixo da tarefa na fila; aqui vão em ordem).
function ajustes(t) {
  const a = t.anotacoes.filter((x) => x.tipo === "AJUSTE").reverse().slice(-3);
  if (!a.length) return "";
  return `
ATENÇÃO: esta tarefa já foi feita antes e o revisor humano DEVOLVEU pedindo ajuste.
O trabalho anterior já está commitado nesta branch: parta dele e faça um commit NOVO com o ajuste.
${a.map((x) => `- Ajuste pedido: ${x.texto}`).join("\n")}
`;
}

function montarPrompt(t) {
  return `
Você está na pasta ${t.pasta}, branch ${git(caminhoPasta(t), "branch", "--show-current").out}.
Tarefa ${t.id} (${t.prioridade}, área ${t.area}):
${t.descricao}
${ajustes(t)}${blocoMemoria(t.area)}
Regras:
1. Faça a tarefa completa NESTA pasta e nesta branch. Não abra worktrees nem mexa em outras pastas.
2. Instruções do projeto:
${CONFIG.instrucoesProjeto.map((l) => `   - ${l}`).join("\n")}
3. ${t.diagnostico
    ? "Esta tarefa é só de diagnóstico: não altere código; registre o que achou na resposta."
    : "Faça UM commit local com todas as mudanças da tarefa (sem push). Não deixe arquivo modificado ou novo fora do commit."}
${t.escopo.length ? `4a. ESCOPO desta tarefa: só altere arquivos em ${t.escopo.join(", ")}. Fora disso é exceção: pare e termine com RESULTADO: BLOQUEADO dizendo o arquivo.\n` : ""}4. Não faça push nem merge de PR. Não mexa em docs ou no painel${t.permite ? `, EXCETO no que esta tarefa permite: ${t.permite}` : ""}.
5. Não edite a fila do robô nem a memória do projeto: quem atualiza as duas é o robô (com o responsável).
6. Se aprendeu algo PERMANENTE sobre o projeto que pouparia tempo das próximas tarefas (como rodar
   um teste, onde fica algo, uma convenção, uma armadilha), escreva até 2 linhas, cada uma assim:
   APRENDIZADO: <a lição em uma frase, sem falar desta tarefa>
   Não repita o que já está na memória. Se não aprendeu nada assim, não escreva nenhuma.
7. Termine a resposta com UMA destas linhas, exatamente:
   RESULTADO: OK
   RESULTADO: BLOQUEADO: <motivo curto>
`.trim();
}

/** Diário mais recente de uma tarefa (para saber se a última tentativa travou). */
function ultimoDiarioDe(id) {
  try {
    const arqs = fs.readdirSync(PASTA_DIARIO).filter((f) => f.startsWith(id + "_") && f.endsWith(".json")).sort();
    return arqs.length ? JSON.parse(fs.readFileSync(path.join(PASTA_DIARIO, arqs.at(-1)), "utf8")) : null;
  } catch { return null; }
}

/** Encerra o processo e TODOS os filhos (pytest, hooks...), para não sobrar nada segurando arquivos. */
function matarArvore(pid) {
  if (!pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)], { windowsHide: true, stdio: "ignore" });
  else { try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch {} } }
}

/** Roda o Claude na pasta da tarefa. Estourou o tempo da tolerância: derruba a árvore e devolve estourou=true. */
function executar(t, tol, sel) {
  const turnos = MAX_TURNOS_FIXO || tol.maxTurnos;
  return new Promise((resolve) => {
    const filho = spawn(`${CLAUDE_CMD} -p --output-format json${argsClaude(sel)} --max-turns ${turnos} --permission-mode acceptEdits --settings "${SETTINGS}"`, {
      cwd: caminhoPasta(t),
      windowsHide: true,
      shell: true,
      detached: process.platform !== "win32", // fora do Windows: grupo próprio, para matar a árvore
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, AUTOPILOTO: "1", ROBO_PERMITE: t.permite || "", ROBO_ESCOPO: t.escopo.join(","),
        VIGIA_MAX_RODADAS: String(tol.rodadasVigia) },
    });
    let stdout = "", stderr = "", estourou = false;
    filho.stdout.setEncoding("utf8").on("data", (d) => { if (stdout.length < 64 * 1024 * 1024) stdout += d; });
    filho.stderr.setEncoding("utf8").on("data", (d) => { if (stderr.length < 8 * 1024 * 1024) stderr += d; });
    const relogio = setTimeout(() => { estourou = true; matarArvore(filho.pid); }, tol.minutos * 60000);
    filho.on("error", (err) => { clearTimeout(relogio); resolve({ status: null, error: err, stdout, stderr, estourou }); });
    filho.on("close", (status) => {
      clearTimeout(relogio);
      // --output-format json: o texto da resposta fica em "result" e o custo em "total_cost_usd". Fora desse formato
      // (Claude falso dos testes, processo morto no meio), vale a saída crua, como antes.
      let custoUSD = null, tokens = null;
      try {
        const j = JSON.parse(stdout.trim());
        if (j && typeof j === "object" && !Array.isArray(j) && ("result" in j || "total_cost_usd" in j)) {
          custoUSD = Number(j.total_cost_usd) || 0;
          const u = j.usage || {};
          tokens = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
          stdout = typeof j.result === "string" ? j.result : "";
        }
      } catch {}
      process.stdout.write(stdout);
      process.stderr.write(stderr);
      resolve({ status, stdout, stderr, estourou, custoUSD, tokens });
    });
    filho.stdin.end(montarPrompt(t));
  });
}

/**
 * Arquivos que a tarefa alterou, de baseCommit até HEAD (mais o que ficou sem commit).
 * Se a tarefa fez merge (ex.: trouxe a main), desconta o que veio do outro lado: compara HEAD com
 * o resultado automático do merge (git merge-tree), então só contam a resolução de conflito e o
 * trabalho da própria tarefa.
 */
function arquivosDaTarefa(dir, base) {
  // --first-parent: só os merges feitos NESTA branch. Sem isso entram os merges de PR que vieram junto com a
  // main, e o "mais antigo" deixa de ser o da tarefa (o desconto fica pequeno e a tarefa estoura sem culpa).
  const merges = git(dir, "rev-list", "--merges", "--first-parent", `${base}..HEAD`).out.split("\n").filter(Boolean);
  let de = base, descontou = null;
  if (merges.length) {
    const outroLado = git(dir, "rev-parse", `${merges[merges.length - 1]}^2`).out; // merge mais antigo da faixa
    const r = spawnSync("git", ["merge-tree", "--write-tree", "--no-messages", base, outroLado], { cwd: dir, encoding: "utf8", windowsHide: true });
    const arvore = (r.stdout || "").trim().split("\n")[0];
    if ((r.status === 0 || r.status === 1) && /^[0-9a-f]{40,64}$/.test(arvore)) { de = arvore; descontou = outroLado.slice(0, 7); }
  }
  // core.quotepath=false: sem isso, nome com acento vinha escapado entre aspas e parecia fora do escopo.
  const comitados = git(dir, "-c", "core.quotepath=false", "diff", "--name-only", de, "HEAD").out.split("\n").filter(Boolean).map((f) => f.replace(/^"|"$/g, ""));
  return { arquivos: [...new Set([...comitados, ...statusDaPasta(dir).arquivos])], descontou };
}

// ---------- loop ----------
// Uma execução por vez. A trava (estado/robo_executando.lock) é pega de forma atômica ANTES de ler a fila, escolher
// ou executar qualquer tarefa, e antes de qualquer gravação (inclusive o status, que é de quem já roda).
// A simulação não pega nem solta a trava e não grava nada: não atrapalha um robô real em andamento.
if (!SIMULAR && CONFIG.erroConfig) { console.error(`Configuração com erro: ${CONFIG.erroConfig}. Nada roda até consertar o config.json. Saindo.`); process.exit(1); }
if (!SIMULAR && CONFIG.somenteTela) { console.log("config \"somenteTela\": este robô não executa tarefas. Saindo."); process.exit(0); }
if (!SIMULAR) {
  const exec = adquirirExecucao(path.join(PASTA_ESTADO, "robo_executando.lock"));
  if (!exec.ok) { console.log(`já há um robô executando (pid ${exec.pid}); saindo`); process.exit(0); }
  process.on("exit", exec.soltar); // saída normal, erro e process.exit(): a trava é solta (e só se ainda for a nossa)
  process.on("SIGTERM", () => encerrar("parado", "encerrado (SIGTERM)", 143));
  process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });
  process.on("unhandledRejection", (e) => { console.error(e); process.exit(1); });
  SETTINGS = montarSettings();
}
if (!fs.existsSync(FILA)) encerrar("parado", `não achei ${FILA}`, 1);
if (!SIMULAR && fs.existsSync(ARQ_PAUSAR)) encerrar("pausado", `existe ${ARQ_PAUSAR}: apague o arquivo para liberar o robô`);

// Lookahead: o CLI do Claude responde? (--version não gasta cota)
if (!SIMULAR) {
  const v = spawnSync(`${CLAUDE_CMD} --version`, { shell: true, encoding: "utf8", timeout: 60000, windowsHide: true });
  if (v.status !== 0) encerrar("parado", `o CLI do Claude não respondeu a --version (${(v.stderr || v.error?.message || "").trim().slice(0, 120)}); nada foi alterado`, 1);
}

const jaTentadas = new Set();
const simulado = {};
gravarStatus();

for (let ciclo = 1; ciclo <= MAX_CICLOS; ciclo++) {
  if (!SIMULAR && fs.existsSync(ARQ_PAUSAR)) encerrar("pausado", "pausa pedida (arquivo PAUSAR); nenhum ciclo novo aberto");

  // Trava 1: teto de custo por dia (0 = sem teto). Parar aqui não gasta nada; o robô volta no dia seguinte.
  if (!SIMULAR && CONFIG.tetoDiarioUSD > 0) {
    const teto = tetoDoDia(lerGasto(), CONFIG.tetoDiarioUSD);
    if (teto.atingido) encerrar("parado", `teto do dia atingido: ${teto.gasto.toFixed(2)} de ${teto.teto} dólares; volta amanhã`);
  }

  const { tarefas } = lerFila(FILA);
  for (const t of tarefas) if (simulado[t.id]) t.status = simulado[t.id];
  const av = avaliar(tarefas, { jaTentadas });
  const { avaliadas, elegiveis } = av;
  // Trava 2: horário leve (dias úteis, 8h às 19h por padrão): só o essencial (prioridade ALTA ou CRITICA).
  const t = SIMULAR ? av.escolhida : escolherNoHorario(elegiveis, new Date(), CONFIG.horarioLeve);
  if (!SIMULAR && !t && elegiveis.length) encerrar("parado", "horário leve: só tarefa ALTA ou CRITICA roda agora; as outras esperam o fim do expediente");

  console.log(`\n=== Ciclo ${ciclo}/${MAX_CICLOS} ===`);
  for (const a of avaliadas) if (a.situacao !== "feita" && a.situacao !== "pronta") console.log(`  ${a.id} (${a.prioridade}): ${a.motivo}`);
  if (!t) encerrar("parado", "nenhuma tarefa elegível; fila parada ou concluída");

  console.log(`Escolhida: ${t.id} (${t.prioridade}, área ${t.area}, pasta ${t.pasta})` +
    (elegiveis.length > 1 ? `  |  também elegíveis: ${elegiveis.slice(1).map((e) => e.id).join(", ")}` : ""));
  jaTentadas.add(t.id);
  if (SIMULAR) { simulado[t.id] = "x"; continue; }

  const dir = caminhoPasta(t);
  const inicioTarefa = Date.now();
  const headAntes = git(dir, "rev-parse", "HEAD").out;
  gravarStatus({ ciclo, tarefa: t.id, pasta: t.pasta, descricao: t.descricao.slice(0, 160), etapa: 1, inicioTarefa });
  gravarProgresso(t, 1, "Claude trabalhando na tarefa");

  // Economia: modelo e esforço pela regra (padrão; crítica já no forte; falhou uma vez no padrão: sobe para forte).
  // O tempo e os turnos valem o MENOR entre a tolerância da prioridade e o limite do nível.
  const sel = escolherFila(t, ultimoDiarioDe(t.id));
  const tol0 = toleranciaDe(t);
  const tol = { ...tol0, minutos: Math.min(tol0.minutos, sel.minutos || tol0.minutos), maxTurnos: Math.min(tol0.maxTurnos, sel.turnos || tol0.maxTurnos) };
  console.log(`IA: ${sel.nivel} (${sel.modelo}, esforço ${sel.esforco})${sel.motivo ? " — " + sel.motivo : ""}; até ${tol.maxTurnos} turnos e ${tol.minutos} min`);
  const res = await executar(t, tol, sel);
  registrarGasto({ origem: "fila", tarefa: t.id, nivel: sel.nivel, modelo: sel.modelo, esforco: sel.esforco, custoUSD: res.custoUSD, tokens: res.tokens, ok: !res.error && res.status === 0 });
  const saida = res.stdout || "";

  // Falha de ambiente (login, limite, rede) não é culpa da tarefa: para sem mexer na fila.
  // Os textos de limite do plano mudam de versão para versão ("You've hit your session limit", "Weekly limit
  // reached"...): sem eles aqui, cada tarefa elegível virava [!] em cascata quando a cota acabava.
  const infra = `${res.stderr || ""}\n${saida}`.match(
    /failed to authenticate|oauth|please run \/login|not logged in|usage limit|rate limit|hit your (?:[\w-]+ )?limit|session limit|weekly limit|limit reached|ECONNREFUSED|ENOTFOUND|overloaded/i
  );
  // Trava 3: token recusado ou sem login não volta sozinho: cria o PAUSAR e só "Retomar" (ou token novo) libera.
  const login = CONFIG.pararSeLoginFalhar ? falhaDeLogin(`${res.stderr || ""}\n${saida}`) : null;
  if (!res.estourou && login) {
    try { fs.writeFileSync(ARQ_PAUSAR, `parado em ${new Date().toLocaleString("pt-BR")}: login recusado (${login}). Troque o token e use Retomar.\n`); } catch { /* o encerrar abaixo avisa de qualquer jeito */ }
    gravarProgresso(t, 3, `parou: login recusado (${login})`);
    encerrar("parado", `login recusado (${login}); robô pausado até você usar Retomar; a fila não foi alterada`, 1);
  }
  if (!res.estourou && (res.error || (res.status !== 0 && infra))) {
    gravarProgresso(t, 3, `parou por problema de ambiente (${infra ? infra[0] : "erro"})`);
    encerrar("parado", `problema de ambiente (${infra ? infra[0] : res.error?.message}), não da tarefa ${t.id}; a fila não foi alterada`, 1);
  }

  gravarStatus({ etapa: 2 });
  gravarProgresso(t, 2, "conferindo commit e pasta no git");
  const bloqueio = saida.match(/RESULTADO:\s*BLOQUEADO:\s*(.+)/);
  const ok = /RESULTADO:\s*OK\b/.test(saida);
  const headDepois = git(dir, "rev-parse", "HEAD").out;
  const houveCommit = headDepois !== headAntes;
  const estadoPasta = statusDaPasta(dir);
  const sujo = estadoPasta.sujo;

  // Relatório de Exceção (PRINCE2): estouro de tolerância. Conta antes das outras falhas.
  const { arquivos: tocados, descontou } = houveCommit || sujo ? arquivosDaTarefa(dir, headAntes) : { arquivos: [], descontou: null };
  const vigiaTarefa = lerVigia(inicioTarefa, t.pasta);
  const permitidos = String(t.permite || "").split(/[,;]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  // Nome do git E caminho real: arquivo que é link para fora da pasta (ou passa por um) conta como fora,
  // mesmo sem "Escopo:" e mesmo com "Permite:".
  const foraEscopo = foraDoEscopoReal(dir, tocados, t.escopo)
    .filter((x) => x.motivo === "fora da pasta" || !permitidos.includes(x.arquivo.toLowerCase()))
    .map((x) => (x.motivo === "fora da pasta" ? `${x.arquivo} (sai da pasta)` : x.arquivo));
  let excecao = null;
  if (res.estourou) excecao = { tolerancia: "tempo", limite: `${tol.minutos} min`, real: `${Math.round((Date.now() - inicioTarefa) / 60000)} min`, detalhe: "o Claude foi encerrado (árvore de processos); a pasta ficou como estava, para inspeção" };
  else if (foraEscopo.length) excecao = { tolerancia: "escopo", limite: t.escopo.join(", ") || "a pasta da tarefa", real: `${foraEscopo.length} fora`, detalhe: foraEscopo.slice(0, 15).join(", ") };
  else if (tocados.length > tol.maxArquivos) excecao = { tolerancia: "arquivos", limite: tol.maxArquivos, real: tocados.length, detalhe: tocados.slice(0, 15).join(", ") };
  else if (vigiaTarefa.some((v) => v.resultado === "liberou_no_teto")) excecao = { tolerancia: "vigia", limite: `${tol.rodadasVigia} rodadas`, real: "teto atingido", detalhe: "o vigia liberou a parada com teste ainda falhando" };
  if (excecao && descontou) excecao.detalhe += ` (já descontado o que veio do merge de ${descontou})`;

  let falha = null;
  if (excecao) falha = `EXCEÇÃO de ${excecao.tolerancia}: ${excecao.real} (tolerância ${excecao.limite}) — ${excecao.detalhe}`.slice(0, 400);
  else if (res.status !== 0) falha = `claude saiu com código ${res.status}`;
  else if (bloqueio) falha = `bloqueada pelo Claude: ${bloqueio[1].trim()}`;
  else if (!ok) falha = "o Claude não confirmou RESULTADO: OK";
  else if (!houveCommit && !t.diagnostico) falha = "sem commit novo";
  else if (!estadoPasta.ok) falha = `não consegui conferir a pasta ${t.pasta} depois da tarefa (o git status falhou ou demorou)`;
  else if (sujo) falha = `sobraram mudanças sem commit em ${t.pasta}`;

  const novoStatus = falha ? "!" : t.diagnostico || t.entregaDireta ? "x" : "~";
  const commit = houveCommit ? git(dir, "log", "-1", "--format=%h %s").out : null;
  const vigia = lerVigia(inicioTarefa, t.pasta);
  // Memória: as lições viram PROPOSTAS; só entram no prompt depois que o responsável aprova na tela.
  let aprendizados = [], aprendizadosRecusados = [];
  try { const p = proporDescobertas(extrairAprendizados(saida), { tarefa: t.id, area: t.area }); aprendizados = p.map((x) => x.texto); aprendizadosRecusados = p.recusadas; }
  catch (err) { console.error(`Não consegui guardar os aprendizados: ${err.message}`); }
  const diario = gravarDiario(t, {
    resultado: falha ? "travou" : "ok",
    novoStatus,
    falha,
    inicio: inicioTarefa,
    fim: Date.now(),
    minutos: Math.round((Date.now() - inicioTarefa) / 6000) / 10,
    commitAntes: headAntes.slice(0, 7),
    headAntes,
    headDepois,
    commit,
    arquivos: houveCommit ? git(dir, "diff", "--stat", `${headAntes}..${headDepois}`).out.split("\n").slice(-25) : [],
    excecao,
    aprendizados,
    aprendizadosRecusados,
    tolerancia: tol,
    ia: { nivel: sel.nivel, modelo: sel.modelo, esforco: sel.esforco, motivo: sel.motivo || "", custoUSD: res.custoUSD, tokens: res.tokens },
    arquivosTarefa: tocados.slice(0, 200),
    descontouMerge: descontou,
    vigiaBarrou: vigia.filter((v) => v.resultado === "barrou").length,
    sujeira: estadoPasta.linhas.slice(0, 20),
    respostaFinal: saida.trim().split("\n").slice(-25),
  });

  marcar(FILA, t, novoStatus, falha || (commit ? `commit ${commit}` : null));
  gravarProgresso(t, 3, falha ? `travou: ${falha}` : novoStatus === "~" ? "commit pronto, esperando você" : "concluída");
  gravarStatus({ etapa: 3, ultimoResultado: { tarefa: t.id, status: novoStatus, falha, diario: path.basename(diario) } });
  console.log(falha
    ? `[!] ${t.id}: ${falha}. Área "${t.area}" fica presa; seguindo para outra frente.`
    : `[${novoStatus}] ${t.id} concluída${commit ? `: ${commit}` : ""}.`);
  console.log(`Diário: ${diario}`);
}

encerrar("parado", `limite de ${MAX_CICLOS} ciclos atingido`);
