#!/usr/bin/env node
/*
 * App do robô: a tela de controle e o modo automático num processo só.
 *
 *   node robo_app.mjs          abre http://127.0.0.1:8770/ (porta em config.json)
 *
 * Tela: estado (ativo/pausado), o que o robô está fazendo, a fila com o motivo de cada estado,
 * a atividade (diários de obra e o vigia) e a saída das execuções. Recarrega sozinha.
 * Controle: um botão Ativar/Pausar. Pausar cria o arquivo PAUSAR (o robô termina a tarefa atual e
 * não abre outra); Ativar apaga o arquivo. É a ÚNICA coisa que a tela pode mudar.
 * Modo automático: enquanto ativo, olha a fila a cada intervalo e sempre que a fila muda; havendo
 * tarefa liberada e nenhum robô rodando, dispara empurrar_claude.mjs. Sem tarefa liberada, não
 * chama o Claude (não gasta nada). Depois de uma execução com erro, espera antes de tentar de novo.
 *
 * Segurança: só escuta em 127.0.0.1, confere Host e, nos dois POST, a origem do pedido e um token
 * aleatório gerado a cada início. Nada que vem do navegador vira caminho ou comando.
 */
import http from "node:http";
import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CONFIG, RAIZ_ROBO, FILA_PADRAO, PASTA_ESTADO, PASTA_DIARIO, ARQ_AUTOMATICO, ARQ_LOG, ARQ_PAUSAR,
  lerFila, avaliar, lerStatusRobo, processoVivo, roboAtivo, definirAtivo, lerVigia, lerLog, lerJSON,
  adicionarTarefa, mudarEstado, moverTarefa, pastasDisponiveis, proximoId, PRIORIDADES,
  pastasDoProjeto, nomesDoProjeto, caminhoDaPasta, dadosRevisao, devolverTarefa, enviarTarefa, prontidao, toleranciaDe, impedeLiberar, detectarMerges, gravarAtomico,
} from "./escalonador.mjs";
import * as memoria from "./memoria.mjs";
import { lerEscopo, escopoInexistente } from "./escopo.mjs";
import { lerGasto } from "./modelos.mjs";
import { tetoDoDia } from "./travas.mjs";

/** Cadastra na fila, recusando tarefa cujo escopo cita arquivo que não existe na pasta de trabalho. */
function adicionarComEscopo(d) {
  const base = caminhoDaPasta(d.pasta);
  if (base && d.escopo) {
    const falta = escopoInexistente(lerEscopo(d.escopo), base);
    if (falta.length) throw new Error(`arquivo não existe: ${falta[0]}`);
  }
  return adicionarTarefa(FILA_PADRAO, d);
}
// Atualização sem recarregar vem do painel/ (mesmo repositório); numa cópia só da pasta robo/ a tela fica sem atualização automática, nunca com reload.
let scriptParcial = () => "";
try { ({ scriptParcial } = await import("../painel/atualizar_parcial.mjs")); } catch { /* sem a pasta painel/ */ }

const ROBO = path.join(path.dirname(fileURLToPath(import.meta.url)), "empurrar_claude.mjs");
const PORTA = Number(process.env.ROBO_PORTA) || CONFIG.porta;
const TOKEN = randomBytes(24).toString("hex");
// Só estas páginas podem exibir a tela dentro delas (config "painelOrigens"); o resto não.
const MOLDURAS = (CONFIG.painelOrigens || []).filter((o) => /^https?:\/\/(127\.0\.0\.1|localhost):\d+$/.test(o)).join(" ");
// Para onde o botão "Voltar ao painel" leva: a origem do painel que a config já autoriza a me mostrar
// (painelOrigens); sem ela, a porta do painel (PAINEL_PORTA, padrão 8766).
const PAINEL_URL = (CONFIG.painelOrigens || []).find((o) => /^https?:\/\/(127\.0\.0\.1|localhost):\d+$/.test(o)) || `http://127.0.0.1:${Number(process.env.PAINEL_PORTA) || 8766}`;
const ORIGENS = [`http://127.0.0.1:${PORTA}`, `http://localhost:${PORTA}`];

/* ======================= modo automático ======================= */
const auto = {
  pid: process.pid, porta: PORTA, desde: Date.now(),
  ultimaChecagem: null, ultimaDecisao: "iniciando", esperaAte: null,
  ultimoDisparo: null, ultimoFim: null, ultimoCodigo: null, disparos: 0,
};
let filho = null;
const lerTexto = (arq) => { try { return fs.readFileSync(arq, "utf8"); } catch { return null; } };

function gravarAuto(m = {}) {
  Object.assign(auto, m);
  gravarAtomico(ARQ_AUTOMATICO, JSON.stringify({ ...auto, rodandoFilho: filho?.pid || null }, null, 2));
}

let ultimoFetch = 0;
function checar(origem) {
  const agora = Date.now();
  let decisao, merges = [];
  // Merge feito por fora (revisão): libera a tarefa [~] e quem depende dela. Fetch só de tempos em tempos.
  const intervalo = CONFIG.somenteTela ? 0 : Number(CONFIG.detectarMergeMinutos) || 0;
  if (intervalo > 0 && agora - ultimoFetch >= intervalo * 60000 && !filho) {
    ultimoFetch = agora;
    try { merges = detectarMerges(FILA_PADRAO); } catch (e) { merges = []; }
  }
  try {
    if (CONFIG.somenteTela) decisao = "somente tela: não dispara";
    else if (filho) decisao = `tarefa rodando (PID ${filho.pid})`;
    else if (!roboAtivo()) decisao = "pausado: não dispara";
    else if (auto.esperaAte && agora < auto.esperaAte)
      decisao = auto.ultimoSemEfeito && auto.ultimoCodigo === 0 ? "esperando: a última execução não mudou a fila" : "esperando depois de um erro";
    else {
      const st = lerStatusRobo();
      if (st?.estado === "rodando" && processoVivo(st.pid)) decisao = `tarefa rodando fora do app (PID ${st.pid})`;
      else if (!fs.existsSync(FILA_PADRAO)) decisao = "fila não encontrada";
      else {
        const { escolhida } = avaliar(lerFila(FILA_PADRAO).tarefas);
        if (!escolhida) decisao = "nenhuma tarefa liberada";
        else { disparar(escolhida.id); decisao = `disparou a tarefa ${escolhida.id}`; }
      }
    }
  } catch (e) { decisao = `erro ao olhar a fila: ${e.message}`; }
  if (merges.length) decisao = `merge detectado: ${merges.join(", ")} → [x]; ${decisao}`;
  gravarAuto({ ultimaChecagem: agora, ultimaDecisao: decisao, origemChecagem: origem });
}

function disparar(id) {
  if (CONFIG.somenteTela) throw new Error("somente tela: não dispara tarefas");
  fs.mkdirSync(PASTA_ESTADO, { recursive: true });
  try { if (fs.statSync(ARQ_LOG).size > 2_000_000) fs.renameSync(ARQ_LOG, ARQ_LOG + ".1"); } catch {}
  fs.appendFileSync(ARQ_LOG, `\n===== ${new Date().toLocaleString("pt-BR")} · disparo automático (próxima: ${id}) =====\n`);
  const fd = fs.openSync(ARQ_LOG, "a");
  // A saída vai direto para o arquivo: o robô segue vivo mesmo se o app for fechado.
  filho = spawn(process.execPath, [ROBO], { cwd: RAIZ_ROBO, stdio: ["ignore", fd, fd], windowsHide: true });
  fs.closeSync(fd);
  auto.disparos++;
  const filaAntes = lerTexto(FILA_PADRAO);
  gravarAuto({ ultimoDisparo: Date.now(), esperaAte: null });
  filho.on("exit", (codigo) => {
    filho = null;
    // Erro, ou execução que não mudou a fila: espera antes de tentar de novo (não fica em loop gastando cota).
    const semEfeito = lerTexto(FILA_PADRAO) === filaAntes;
    const esperar = codigo !== 0 || semEfeito;
    fs.appendFileSync(ARQ_LOG, `===== fim (código ${codigo}${semEfeito ? ", a fila não mudou" : ""}) =====\n`);
    gravarAuto({
      ultimoFim: Date.now(), ultimoCodigo: codigo, ultimoSemEfeito: semEfeito,
      esperaAte: esperar ? Date.now() + CONFIG.esperaAposErroMinutos * 60_000 : null,
    });
    if (!esperar) setTimeout(() => checar("fim de execução"), 5000);
  });
}

let adiado = null;
function quandoMudar(origem) { clearTimeout(adiado); adiado = setTimeout(() => checar(origem), 3000); }
try {
  fs.mkdirSync(path.dirname(FILA_PADRAO), { recursive: true });
  fs.watch(path.dirname(FILA_PADRAO), (_, nome) => { // pasta de dados: fila e PAUSAR moram lá
    if (nome === path.basename(FILA_PADRAO)) quandoMudar("fila mudou");
    if (nome === path.basename(ARQ_PAUSAR)) quandoMudar("ativar/pausar");
  });
} catch {}
setInterval(() => checar("intervalo"), CONFIG.intervaloSegundos * 1000);

/* Gerente de projeto (painel/gerente_rodada.mjs): rodada automática uma vez por dia útil, a partir das 8h
   (GERENTE_HORA), nos projetos com "gerente": true. Um projeto por vez, num processo à parte; respeita a
   pausa (PAUSAR) e o modo somente tela. Sem a pasta painel/ ao lado (ex.: testes), fica desligado. */
let gerenteRodando = false;
let G = null, PJ = null, GA = null, EST = null; // módulos do gerente, dos projetos e do estado do robô (carregados se a pasta painel/ existir)
async function carregarGerente() {
  if (!EST && fs.existsSync(ARQ_ESTADO)) { try { EST = await import(pathToFileURL(ARQ_ESTADO).href); } catch (e) { console.error("estado do robô:", e.message); } }
  if (G || !fs.existsSync(ARQ_GERENTE)) return;
  try { G = await import(pathToFileURL(ARQ_GERENTE).href); PJ = await import(pathToFileURL(path.join(path.dirname(ARQ_GERENTE), "projetos.mjs")).href); const a = path.join(path.dirname(ARQ_GERENTE), "gerente_auto.mjs"); if (fs.existsSync(a)) GA = await import(pathToFileURL(a).href); } catch (e) { console.error("gerente:", e.message); }
}
const ARQ_GERENTE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "painel", "gerente_rodada.mjs");
const ARQ_ESTADO = path.join(path.dirname(ARQ_GERENTE), "estado_robo.mjs");
const ARQ_GERENTE_AUTO = path.join(path.dirname(ARQ_GERENTE), "gerente_auto.mjs");
function filaDoProjetoVazia(pj) {
  const nomes = nomesDoProjeto(pj);
  const { tarefas } = lerFila(FILA_PADRAO);
  const dele = tarefas.filter((t) => nomes.includes(t.projeto));
  const st = lerStatusRobo();
  const rodando = st?.estado === "rodando" && dele.some((t) => t.id === st.tarefa);
  return !rodando && !dele.some((t) => t.status === " ");
}
const gerenteLancados = new Map(); // apelido → hora (ms) do último lançamento da rodada (ver podeLancar em gerente_agenda.mjs)
async function agendaGerente() {
  if (gerenteRodando || CONFIG.somenteTela || CONFIG.gerente === false || !roboAtivo() || !fs.existsSync(ARQ_GERENTE)) return;
  // Mesma trava de custo do robô: com o teto do dia atingido, o gerente também espera o dia seguinte.
  if (CONFIG.tetoDiarioUSD > 0 && tetoDoDia(lerGasto(), CONFIG.tetoDiarioUSD).atingido) return;
  try {
    const g = await import(pathToFileURL(ARQ_GERENTE).href);
    const { lerProjetos } = await import(pathToFileURL(path.join(path.dirname(ARQ_GERENTE), "projetos.mjs")).href);
    const ga = fs.existsSync(ARQ_GERENTE_AUTO) ? await import(pathToFileURL(ARQ_GERENTE_AUTO).href) : null;
    const agora = new Date();
    const lista = lerProjetos().lista.filter((x) => x.gerente && !(ga && ga.gerentePausado(x.apelido)));
    // 1) o que o gerente decide sozinho (só com "gerenteAuto"): põe na fila e anota as respostas simples.
    if (ga) for (const x of lista.filter((y) => y.gerenteAuto)) {
      try {
        ga.aplicarAuto(x, {
          filaAtiva: roboAtivo(), pastas: pastasDoProjeto(x), caminhoDe: caminhoDaPasta,
          tarefasFila: () => lerFila(FILA_PADRAO).tarefas,
          adicionar: (d) => adicionarComEscopo(d),
        }, { pessoas: ga.lerPessoas() });
      } catch (e) { console.error("gerente (sozinho):", e.message); }
    }
    // 2) quando rodar: a cada 30 min (60 se bateu no limite de uso), todos os dias e a qualquer hora, contando da última
    //    conferência; e na hora em que a fila do projeto esvaziar. Sem novidade (digital igual) a rodada só confere e não chama o Claude.
    const ag = await import(pathToFileURL(path.join(path.dirname(ARQ_GERENTE), "gerente_agenda.mjs")).href);
    const iv = ag.intervaloAtual(g.PASTA_GERENTE, agora).minutos;
    const resto = (x) => {
      try {
        if (!ag.podeLancar(gerenteLancados, x.apelido, agora)) return false; // acabou de ser lançada: dá a vez aos outros
        const r = g.lerTrabalhoDoDia(x.apelido, { agora });
        if (!r) return true; // ainda sem rodada hoje
        if ((r.rodadas || 0) >= (g.MAX_RODADAS_DIA || ag.MAX_RODADAS_DIA)) return false;
        const ult = ag.ultimaConferencia(r);
        if (g.deveRodarDeNovo(agora, ult, { minutos: iv })) return true;
        if (!ga || !x.gerenteAuto || ga.postasHoje(x.apelido, { agora }) >= ga.MAX_POR_DIA) return false;
        return ga.deveRodarPorFilaVazia(agora, ult, filaDoProjetoVazia(x), { minutos: iv });
      } catch { return false; }
    };
    const p = lista.find(resto);
    if (!p) return;
    const filaTexto = (() => { const nomes = nomesDoProjeto(p); const st = lerStatusRobo(); return ag.filaParaDigital(lerFila(FILA_PADRAO).tarefas.filter((t) => nomes.includes(t.projeto)), st?.estado === "rodando" ? st.tarefa : ""); })();
    gerenteRodando = true;
    gerenteLancados.set(p.apelido, agora.getTime());
    fs.mkdirSync(g.PASTA_GERENTE, { recursive: true });
    const log = fs.openSync(path.join(g.PASTA_GERENTE, "rodadas.log"), "a");
    fs.writeSync(log, `\n== ${agora.toLocaleString("pt-BR")} rodada automática: ${p.apelido}\n`);
    const filho = spawn(process.execPath, [ARQ_GERENTE, p.apelido, "--automatica"], { cwd: path.dirname(path.dirname(ARQ_GERENTE)), windowsHide: true, stdio: ["ignore", log, log], env: { ...process.env, GERENTE_FILA: filaTexto } });
    // Rodada pendurada (o processo não termina): mata depois de MAX_RODADA_MIN e libera o gerente, em vez de travar até reiniciar.
    const relogio = setTimeout(() => { try { fs.writeSync(log, `rodada passou de ${ag.MAX_RODADA_MIN} min: encerrada pela fila\n`); } catch {} try { filho.kill(); } catch {} fim(); }, ag.MAX_RODADA_MIN * 60000);
    let acabou = false;
    const fim = () => { if (acabou) return; acabou = true; clearTimeout(relogio); gerenteRodando = false; try { fs.closeSync(log); } catch {} };
    filho.on("close", fim); filho.on("error", fim);
  } catch (e) { gerenteRodando = false; console.error("gerente:", e.message); }
}
setInterval(agendaGerente, 60 * 1000);
setTimeout(agendaGerente, 20 * 1000);
carregarGerente();

/* Projetos do gerente e as pastas da fila de cada um (pastas .trabalho do projeto, como "Projeto/pasta"). */
function secaoGerente() {
  if (!G || !PJ) return "";
  const lista = PJ.lerProjetos().lista.filter((p) => p.gerente);
  if (!lista.length) return "";
  const blocos = lista.map((pj) => {
    const pausado = GA ? GA.gerentePausado(pj.apelido) : false;
    const botaoPausa = GA ? `<form method="post" action="/gerente/pausa" style="display:inline"><input type="hidden" name="token" value="${TOKEN}"><input type="hidden" name="projeto" value="${esc(pj.apelido)}"><input type="hidden" name="acao" value="${pausado ? "ligar" : "pausar"}"><button class="mini">${pausado ? "Ligar gerente" : "Pausar gerente"}</button></form> <span class="mut">${pausado ? "pausado" : pj.gerenteAuto ? "ligado (decide sozinho o baixo risco)" : "ligado (só propõe)"}</span>` : "";
    const r = G.lerTrabalhoDoDia(pj.apelido);
    if (!r) return `<h3>${esc(pj.nome)}</h3><p>${botaoPausa}</p><p class="mut">O gerente ainda não rodou hoje.</p>`;
    if (!r.ok) return `<h3>${esc(pj.nome)}</h3><p>${botaoPausa}</p><p class="mut">Sem trabalho do dia: ${esc(r.aviso)}</p>`;
    const pastas = pastasDoProjeto(pj);
    const itens = r.tarefas.map((x, i) => {
      const area = (String(x.escopo[0] || "geral").split(/[\\/]/)[0].toLowerCase().replace(/[^a-z0-9_-]/g, "") || "geral").slice(0, 30);
      const acoes = x.estado ? `<span class="chip ${x.estado === "na fila" ? "ok" : "pen"}">${esc(x.estado)}${x.filaId ? ` (${esc(x.filaId)})` : ""}</span>`
        : `<form method="post" action="/gerente/fila" class="mem"><input type="hidden" name="token" value="${TOKEN}"><input type="hidden" name="projeto" value="${esc(pj.apelido)}"><input type="hidden" name="indice" value="${i}">
          <label>Pasta<select name="pasta" required>${pastas.map((p) => `<option>${esc(p)}</option>`).join("")}</select></label>
          <label>Área<input name="area" required maxlength="30" pattern="[a-z0-9][a-z0-9_\-]{0,29}" value="${esc(area)}"></label>
          <button class="mini"${pastas.length ? "" : " disabled title=\"Nenhuma pasta de trabalho pronta neste projeto: a sessão de controle prepara uma em .trabalho/\""}>Pôr na fila</button></form>
          <form method="post" action="/gerente/agora-nao" style="display:inline"><input type="hidden" name="token" value="${TOKEN}"><input type="hidden" name="projeto" value="${esc(pj.apelido)}"><input type="hidden" name="indice" value="${i}"><button class="mini">Agora não</button></form>`;
      return `<li class="prop"><b>${esc(x.titulo)}</b> <span class="chip">${esc(x.prioridade)}</span><br><small>Por quê: ${esc(x.porque || x.item)} · onde: ${esc(x.escopo.join(", "))}</small><div>${acoes}</div></li>`;
    }).join("");
    return `<h3>${esc(pj.nome)} <span class="mut">(rodou às ${esc(new Date(r.quando).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }))})</span></h3><p>${botaoPausa}</p><ul>${itens || '<li class="mut">Nenhuma tarefa proposta.</li>'}</ul>`;
  }).join("");
  return `<section id="gerente"><h2>Trabalho do dia (gerente) <span class="n">(só entra na fila sem o seu clique o que o gerente decide sozinho nos projetos com "gerenteAuto")</span></h2>${blocos}</section>`;
}


/* ======================= tela ======================= */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dh = (ms) => (ms ? new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—");
const desde = (ms) => (ms ? `<span data-desde="${Math.round(ms)}"></span>` : "—");
const ROT = { " ": "pendente", "~": "esperando você", "!": "travou", x: "concluída" };
const SIT = { feita: ["ok", "concluída"], espera_voce: ["ac", CONFIG.permitirEnvio === false ? "esperando revisão" : "esperando você"], travada: ["blq", "travou"], pronta: ["ok", "pronta"],
  aguarda: ["pen", "aguarda precedência"], area: ["pen", "área ocupada"], pasta: ["and", "pasta impedida"], tentada: ["pen", "já tentada"], wip: ["and", "limite de WIP"] };

function lerDiarios(max = 30) {
  let arqs = [];
  try { arqs = fs.readdirSync(PASTA_DIARIO).filter((f) => f.endsWith(".json")).sort().reverse().slice(0, max); } catch {}
  return arqs.map((f) => ({ ...lerJSON(path.join(PASTA_DIARIO, f)), arquivo: f })).filter((d) => d.tarefa);
}

let aviso = null; // resultado do último comando da tela, mostrado uma vez
const form = (rota, campos, rotulo, cls = "") =>
  `<form method="post" action="${rota}" class="inline"><input type="hidden" name="token" value="${TOKEN}">${Object.entries(campos).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("")}<button class="mini ${cls}">${rotulo}</button></form>`;

/* Revisão de uma tarefa [~]: o que vai subir, diff colorido, diário e os dois caminhos (devolver ou enviar). */
function diffColorido(diff) {
  return diff.split("\n").map((l) => {
    const c = l.startsWith("+++") || l.startsWith("---") || l.startsWith("diff ") || l.startsWith("index ") ? "dh"
      : l.startsWith("@@") ? "dhunk" : l.startsWith("+") ? "dadd" : l.startsWith("-") ? "ddel" : "";
    return c ? `<span class="${c}">${esc(l)}</span>` : esc(l);
  }).join("\n");
}
function linhaRevisao(t, d) {
  const r = dadosRevisao(t, d);
  const enviada = /enviada \(push\)/.test(t.motivo || "");
  const info = [
    r.branch ? `branch <code>${esc(r.branch)}</code>` : "",
    r.upstream ? (r.aSubir?.length ? `<b>${r.aSubir.length} commit${r.aSubir.length > 1 ? "s" : ""} a enviar</b> para <code>${esc(r.upstream)}</code>` : `tudo já está em <code>${esc(r.upstream)}</code>`) : "branch ainda não existe no remoto (o envio cria)",
    r.sujo ? '<b class="erro">a pasta tem mudanças sem commit</b>' : "",
    d ? `diário: ${esc(d.minutos)} min${d.vigiaBarrou ? ` · vigia barrou ${esc(d.vigiaBarrou)}x` : ""}` : "",
  ].filter(Boolean).join(" · ");
  const podeEnviar = CONFIG.permitirEnvio !== false && !r.erro && !r.sujo && r.branch && !["main", "master"].includes(r.branch) && (!r.upstream || r.aSubir?.length);
  return `<tr class="revisao"><td colspan="5"><details${enviada ? "" : " class=\"pede\""}><summary>Revisar ${esc(t.id)}${enviada ? " (já enviada)" : " — commit pronto esperando você"}</summary>
  <div class="mut">${info}</div>
  ${r.erro ? `<p class="erro">${esc(r.erro)}</p>` : `
  ${r.aSubir?.length ? `<pre>${esc(r.aSubir.join("\n"))}</pre>` : ""}
  <div class="mut">Diff: ${esc(r.faixaTexto)}</div><pre>${esc(r.stat)}</pre>
  <details><summary>ver o diff completo</summary><pre class="diff">${diffColorido(r.diff)}${r.cortado ? "\n… (cortado: diff grande demais para a tela)" : ""}</pre></details>`}
  ${d?.respostaFinal?.length ? `<details><summary>final da resposta do Claude</summary><pre>${esc(d.respostaFinal.join("\n"))}</pre></details>` : ""}
  <div class="decisao">
    <form method="post" action="/tarefa/devolver" class="devolver"><input type="hidden" name="token" value="${TOKEN}"><input type="hidden" name="id" value="${esc(t.id)}">
      <label>Devolver com ajuste<textarea name="comentario" required minlength="5" maxlength="1000" rows="2" placeholder="ex.: faltou validar CNPJ nulo; cubra com teste"></textarea></label>
      <button class="mini">Devolver à fila</button></form>
    ${podeEnviar ? `<form method="post" action="/tarefa/enviar" class="enviar"><input type="hidden" name="token" value="${TOKEN}"><input type="hidden" name="id" value="${esc(t.id)}">
      <label class="chk"><input type="checkbox" name="conferi" value="1" required>Revisei o diff</label>
      <button class="mini bom">Aprovar e enviar (push)</button><small>git push sem força para a branch ${esc(r.branch)}. O merge do PR continua com você.</small></form>` : ""}
  ${CONFIG.permitirEnvio === false ? '<small class="mut">O envio pela tela está desligado: quem envia, abre o PR e junta é a revisão. Ao ver o commit na branch principal, o PainelRobô marca [x] sozinho.</small>' : ""}
  </div></details></td></tr>`;
}

/* Lookahead: o checklist do que precisa estar pronto antes de gastar cota (✓ ok, ✗ bloqueia, ! aviso). */
function blocoProntidao(t) {
  let itens;
  try { itens = prontidao(t); } catch (e) { return `<small class="erro">prontidão: ${esc(e.message)}</small>`; }
  const bloq = itens.filter((i) => i.bloqueia).length, avisos = itens.filter((i) => !i.ok && !i.bloqueia).length;
  const resumo = bloq ? `<b class="erro">${bloq} impedimento${bloq > 1 ? "s" : ""}</b>` : avisos ? `pronta, ${avisos} aviso${avisos > 1 ? "s" : ""}` : "tudo pronto";
  return `<details class="pront"><summary>prontidão: ${resumo}</summary><ul>${itens.map((i) =>
    `<li class="${i.ok ? "iok" : i.bloqueia ? "ibl" : "iav"}">${i.ok ? "✓" : i.bloqueia ? "✗" : "!"} ${esc(i.item)}${i.detalhe ? ` <span class="mut">— ${esc(i.detalhe)}</span>` : ""}</li>`).join("")}</ul></details>`;
}
/* Escopo, tolerância e "devolvida" de cada tarefa, em uma linha. */
function etiquetas(t) {
  if (t.status === "x") return "";
  const tol = toleranciaDe(t);
  return `<small class="etq">${t.devolvida ? '<span class="chip and">devolvida</span> ' : ""}${t.merge ? `<span class="chip pen">merge ${esc(t.merge)}</span> ` : ""}${t.escopo.length ? `escopo: <code>${esc(t.escopo.join(", "))}</code> · ` : ""}até ${esc(tol.minutos)} min · ${esc(tol.maxArquivos)} arquivos${t.maxArquivos ? " (da fila)" : ""}</small>`;
}

/* Memória do projeto: propostas em quarentena (aprovar/editar/descartar) e lições aprovadas. */
function secaoMemoria(fila) {
  const aprovadas = memoria.lerDescobertas(), pend = memoria.lerPendentes();
  const cheia = aprovadas.length >= memoria.TETO;
  const areas = [...new Set(["global", ...fila.avaliadas.map((t) => t.area), ...aprovadas.map((d) => d.area)])];
  const opcoes = (sel) => areas.map((x) => `<option${x === sel ? " selected" : ""}>${esc(x)}</option>`).join("");
  const propostas = pend.map((p) => `<li class="prop"><form method="post" action="/memoria/aprovar" class="mem"><input type="hidden" name="token" value="${TOKEN}"><input type="hidden" name="chave" value="${esc(p.chave)}">
      <textarea name="texto" rows="2" maxlength="300">${esc(p.texto)}</textarea>
      <label>Vale para<select name="area">${opcoes(p.area)}</select></label>
      <button class="mini bom"${cheia ? " disabled title=\"Memória cheia: remova uma lição antes\"" : ""}>Aprovar</button>
      <small>proposta por ${esc(p.tarefa || "?")} · ${esc(dh(p.quando))}</small></form>
      ${form("/memoria/descartar", { chave: p.chave }, "Descartar", "")}</li>`).join("");
  const lista = aprovadas.map((d) => `<li><span class="chip ${d.area === "global" ? "ok" : "pen"}">${esc(d.area)}</span> ${esc(d.texto)} <small class="mut">${esc(d.origem)}</small> ${form("/memoria/remover", { chave: d.chave }, "Remover", "")}</li>`).join("");
  return `<section id="memoria"><h2>Memória do projeto <span class="n">(${aprovadas.length}/${memoria.TETO} lições${pend.length ? ` · ${pend.length} para aprovar` : ""})</span>${pend.length ? ` <span class="chip and">${pend.length} proposta${pend.length > 1 ? "s" : ""} esperando você</span>` : ""}</h2>
<p class="nota">Cada Claude novo recebe as lições "global" e as da área da tarefa. O PainelRobô só PROPÕE (linhas APRENDIZADO: das respostas); nada entra sem a sua aprovação. Texto com cara de senha ou token é recusado.${cheia ? ' <b class="erro">Memória cheia: remova uma lição para aprovar outra.</b>' : ""}</p>
${pend.length ? `<h3>Propostas</h3><ul class="mem">${propostas}</ul>` : ""}
<h3>Na memória</h3><ul class="mem">${lista || '<li class="mut">Nenhuma lição ainda.</li>'}</ul>
<details><summary>Escrever uma lição</summary><form method="post" action="/memoria/nova" class="mem"><input type="hidden" name="token" value="${TOKEN}">
  <textarea name="texto" rows="2" maxlength="300" required minlength="15" placeholder="ex.: os testes do backend rodam de dentro de backend/ com o Python da .venv do checkout principal"></textarea>
  <label>Vale para<select name="area">${opcoes("global")}</select></label><button class="mini bom"${cheia ? " disabled" : ""}>Guardar</button></form></details>
<p class="nota">Arquivo: ${esc(memoria.ARQ_DESCOBERTAS)} (fora do git do projeto).</p></section>`;
}

function pagina(nonce) {
  const avisoHtml = aviso ? `<div class="aviso ${aviso.ok ? "bom" : "mau"}">${esc(aviso.texto)}</div>` : "";
  aviso = null;
  const ativo = roboAtivo();
  const st = lerStatusRobo();
  const a = { ...auto, rodandoFilho: filho?.pid || null };
  let fila = { avaliadas: [], escolhida: null, wip: { teto: 0, aguardando: 0 } }, erroFila = null;
  try { fila = avaliar(lerFila(FILA_PADRAO).tarefas); } catch (e) { erroFila = e.message; }
  // A barra de cima (logo + estado) vem do mesmo módulo do painel (painel/estado_robo.mjs): uma fonte só.
  let est = null, barraEstado = "";
  if (EST) {
    try {
      est = EST.estadoRobo({ dados: path.dirname(ARQ_PAUSAR) });
      const formPausa = (apelido, acao, rotulo, cls) => `<form method="post" action="/gerente/pausa"><input type="hidden" name="token" value="${TOKEN}"><input type="hidden" name="projeto" value="${esc(apelido)}"><input type="hidden" name="acao" value="${esc(acao)}"><button class="${esc(cls)}">${esc(rotulo)}</button></form>`;
      barraEstado = EST.barraEstadoHtml(est, { pills: `<a class="btn" id="voltar" href="${esc(PAINEL_URL)}/" target="_top">← Voltar ao painel</a>`, formPausa: CONFIG.somenteTela ? null : formPausa, hrefVer: `${PAINEL_URL}/#esperando`, alvoVer: "_top" });
    } catch (e) { est = null; barraEstado = ""; }
  }
  const diarios = lerDiarios();
  const ultimoPorTarefa = new Map(); for (const d of [...diarios].reverse()) ultimoPorTarefa.set(d.tarefa, d);
  const vigia = lerVigia(Date.now() - 3 * 86_400_000).reverse().slice(0, 40);

  // --- controle
  const botao = `<form method="post" action="${ativo ? "/pausar" : "/ativar"}"><input type="hidden" name="token" value="${TOKEN}">
    <button class="grande ${ativo ? "pausar" : "ativar"}">${ativo ? "Pausar a fila" : "Ativar a fila"}</button></form>`;
  const rodando = st?.estado === "rodando" && processoVivo(st.pid);
  const controle = `<section class="controle ${ativo && !CONFIG.somenteTela ? "on" : "off"}">
    <div><div class="estado">${CONFIG.somenteTela ? "SOMENTE TELA (não executa tarefas)" : ativo ? "ATIVO" : "PAUSADO"}</div>
      ${CONFIG.erroConfig ? `<div class="erro"><b>Configuração com erro: ${esc(CONFIG.erroConfig)}.</b> Por segurança nada roda até consertar o arquivo ${esc(path.join(path.dirname(FILA_PADRAO), "config.json"))} e ligar a fila de novo.</div>` : ""}
      <div class="mut">${CONFIG.somenteTela ? "Esta tela só mostra a fila e o estado: não começa tarefa, não faz git fetch e não aceita comandos (config \"somenteTela\")." : ativo
        ? `Modo automático ligado: olha a fila a cada ${CONFIG.intervaloSegundos} s e sempre que ela muda; havendo tarefa liberada, o PainelRobô começa sozinho.`
        : "Não começa nenhuma tarefa nova. Se houver uma em andamento, ela termina normalmente."}</div>
      <div class="mut">Última olhada ${desde(a.ultimaChecagem)}: <b>${esc(a.ultimaDecisao)}</b>${a.esperaAte && a.esperaAte > Date.now() ? ` · tenta de novo às ${esc(dh(a.esperaAte))}` : ""}</div></div>
    ${CONFIG.somenteTela ? "" : botao}</section>`;

  // --- agora
  let agora;
  if (rodando) {
    const etapa = { 1: "Claude trabalhando na tarefa", 2: "conferindo commit e pasta no git", 3: "registrando o resultado" }[st.etapa] || "começando";
    const barrou = lerVigia(st.inicioTarefa || 0, st.pasta).filter((v) => v.resultado === "barrou").length;
    agora = `<div class="lin"><span class="pulso"></span><b>${esc(st.tarefa || "?")}</b> em <b>${esc(st.pasta || "?")}</b> <span class="mut">— ${esc(st.descricao || "")}</span></div>
      <div class="barra"><span style="width:${Math.round(((st.etapa || 1) / 3) * 100)}%"></span></div>
      <div class="lin">etapa <b>${st.etapa || 1} de 3</b> — ${esc(etapa)} <span class="mut">· ciclo ${esc(st.ciclo)}/${esc(st.maxCiclos)} · começou ${desde(st.inicioTarefa || st.inicio)}${barrou ? ` · <b class="erro">vigia barrou ${barrou}x</b>` : ""}</span></div>`;
  } else {
    const u = st?.ultimoResultado;
    agora = `<div class="lin">${st?.estado === "morreu" ? '<b class="erro">A fila de tarefas parou no meio</b> (o processo sumiu sem registrar o fim). Confira a pasta da última tarefa.' : "Sem tarefa rodando agora."}
      ${st?.motivo ? `<span class="mut">${esc(st.motivo)}${st.fim ? ` · ${desde(st.fim)}` : ""}</span>` : ""}</div>
      ${u ? `<div class="lin">Último resultado: <b>${esc(u.tarefa)}</b> → <span class="chip ${u.status === "!" ? "blq" : "ok"}">${esc(ROT[u.status] || u.status)}</span> ${u.falha ? `<span class="mut">${esc(u.falha)}</span>` : ""}</div>` : ""}
      <div class="lin">${fila.escolhida ? `Próxima tarefa liberada: <b>${esc(fila.escolhida.id)}</b>${ativo ? " (começa na próxima olhada)" : " (a fila está pausada)"}` : '<span class="mut">Nenhuma tarefa liberada na fila.</span>'}</div>`;
  }

  // --- fila
  const linhas = fila.avaliadas.map((t) => {
    const [c, r] = SIT[t.situacao] || ["pen", t.situacao];
    const d = ultimoPorTarefa.get(t.id);
    return `<tr class="${t.situacao === "feita" ? "feito" : ""}${t.id === fila.escolhida?.id ? " proxima" : ""}">
      <td><b>${esc(t.id)}</b><small>${esc(t.prioridade)}</small></td><td>${esc(t.area)}<small>${esc(t.pasta)}</small></td>
      <td>${esc(t.descricao.slice(0, 180))}${t.descricao.length > 180 ? "…" : ""}${d ? `<small>último diário: ${esc(d.resultado)} em ${esc(d.minutos)} min · ${esc(dh(d.fim))}${d.commit ? ` · <code>${esc(d.commit)}</code>` : ""}</small>` : ""}</td>
      <td><span class="chip ${c}">${esc(r)}</span>${t.id === fila.escolhida?.id ? ' <span class="chip ok">próxima</span>' : ""}<small>${esc(t.motivo)}</small>${t.status === " " && t.situacao !== "aguarda" ? blocoProntidao(t) : ""}${etiquetas(t)}</td>
      <td class="acoes">${t.status === "~" && !impedeLiberar(t) ? form("/tarefa/estado", { id: t.id, acao: "liberar" }, "Liberar ✓ (merge feito)", "bom") : ""}${t.status === "!" ? form("/tarefa/estado", { id: t.id, acao: "tentar-de-novo" }, "Tentar de novo", "") : ""}
        ${form("/tarefa/mover", { id: t.id, direcao: "subir" }, "↑", "")}${form("/tarefa/mover", { id: t.id, direcao: "descer" }, "↓", "")}</td></tr>${t.status === "~" ? linhaRevisao(t, d) : ""}`;
  }).join("");

  // --- atividade: diários e vigia, do mais novo para o mais antigo
  const eventos = [
    ...diarios.map((d) => ({ quando: d.fim, html: `<span class="chip ${d.resultado === "ok" ? "ok" : "blq"}">${d.excecao ? `exceção: ${esc(d.excecao.tolerancia)}` : d.resultado === "ok" ? "tarefa entregue" : "tarefa travou"}</span> <b>${esc(d.tarefa)}</b> em ${esc(d.pasta)} · ${esc(d.minutos)} min${d.commit ? ` · <code>${esc(d.commit)}</code>` : ""}${d.falha ? ` · <span class="erro">${esc(d.falha)}</span>` : ""}
      <details><summary>diário</summary>${d.arquivos?.length ? `<pre>${esc(d.arquivos.join("\n"))}</pre>` : ""}${d.sujeira?.length ? `<div class="mut">Sobrou sem commit:</div><pre>${esc(d.sujeira.join("\n"))}</pre>` : ""}${d.respostaFinal?.length ? `<div class="mut">Final da resposta do Claude:</div><pre>${esc(d.respostaFinal.join("\n"))}</pre>` : ""}<div class="mut">${esc(d.arquivo)}</div></details>` })),
    ...vigia.filter((v) => v.resultado === "barrou" || v.resultado === "liberou_no_teto").map((v) => ({ quando: v.quando,
      html: `<span class="chip and">vigia</span> ${v.resultado === "barrou" ? `barrou a parada (${esc(v.rodada)}ª vez) em <b>${esc(v.pasta)}</b>: teste falhando` : `liberou a parada em <b>${esc(v.pasta)}</b> no limite de tentativas`}` })),
  ].sort((x, y) => y.quando - x.quando).slice(0, 40);
  const atividade = eventos.map((e) => `<li><span class="quando">${esc(dh(e.quando))}</span><div>${e.html}</div></li>`).join("");
  const log = lerLog(120).join("\n").trim();
  const n = (k) => fila.avaliadas.filter((t) => t.situacao === k).length;

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${est ? esc(EST.tituloAba(est)) : `${ativo && !CONFIG.somenteTela ? "●" : "⏸"} Fila de tarefas — ${CONFIG.somenteTela ? "somente tela" : rodando ? `rodando ${esc(st.tarefa)}` : ativo ? "ativa" : "pausada"}`}</title><style>
/* Cores da identidade do PainelRobô (painel/marca/IDENTIDADE.md): verde = ativo, âmbar = esperando você, vermelho = só alerta. */
:root{--bg:#F7F6F2;--card:#FFFFFF;--tx:#15202B;--mut:#5B6672;--bd:#DCDAD3;--marca:#15202B;--ok:#0F7A5C;--okbg:#DDF3EA;--and:#8A5300;--andbg:#FCEFD2;--pen:#5B6672;--penbg:#EFEDE6;--blq:#B3362A;--blqbg:#F9E3DF;--ac:#0F7A5C;--acbg:#DDF3EA}
@media(prefers-color-scheme:dark){:root{--bg:#11171D;--card:#18212A;--tx:#EEF1F4;--mut:#A3AFBA;--bd:#2A3540;--marca:#EEF1F4;--ok:#34C38F;--okbg:#123B2F;--and:#FFC24D;--andbg:#3A2C0C;--pen:#A3AFBA;--penbg:#202B36;--blq:#F28B78;--blqbg:#3D1A15;--ac:#34C38F;--acbg:#123B2F}}
h1,h2,h3{font-family:"Space Grotesk","Segoe UI",system-ui,sans-serif;font-weight:600}
*{box-sizing:border-box}body{margin:0 auto;max-width:1100px;padding:16px;font:14px/1.5 Inter,"Segoe UI",system-ui,sans-serif;background:var(--bg);color:var(--tx)}
header{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;margin-bottom:12px}h1{font-size:20px;margin:0;color:var(--marca);flex:1}
section{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:12px 16px;margin-bottom:14px}h2{font-size:15px;margin:0 0 8px;color:var(--marca)}h2 .n{font-size:12px;color:var(--mut);font-weight:500}
.controle{display:flex;gap:16px;align-items:center;justify-content:space-between;border-width:2px}.controle.on{border-color:var(--ok)}.controle.off{border-color:var(--and)}
.estado{font-size:26px;font-weight:800;letter-spacing:.04em}.on .estado{color:var(--ok)}.off .estado{color:var(--and)}
.grande{font:inherit;font-size:16px;font-weight:700;padding:12px 22px;border-radius:12px;border:0;cursor:pointer;color:var(--card);white-space:nowrap}.grande.pausar{background:var(--and)}.grande.ativar{background:var(--ok)}
.mut{color:var(--mut)}.erro{color:var(--blq)}.lin{margin:3px 0}.btn{font-size:12px;font-weight:600;padding:5px 12px;border-radius:99px;border:1px solid var(--bd);background:var(--card);color:var(--tx);text-decoration:none}
.chip{display:inline-block;font-size:11px;font-weight:650;padding:2px 8px;border-radius:99px;white-space:nowrap}.ok{background:var(--okbg);color:var(--ok)}.and{background:var(--andbg);color:var(--and)}.pen{background:var(--penbg);color:var(--pen)}.blq{background:var(--blqbg);color:var(--blq)}.ac{background:var(--acbg);color:var(--ac)}
.barra{height:10px;border-radius:99px;background:var(--penbg);overflow:hidden;margin:6px 0}.barra span{display:block;height:100%;background:var(--ok)}
.pulso{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--ok);margin-right:8px;animation:p 1.2s infinite}@keyframes p{50%{opacity:.35}0%,100%{opacity:1}}@media(prefers-reduced-motion:reduce){.pulso{animation:none}}
table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;font-size:11px;color:var(--mut);padding:4px 6px}td{padding:7px 6px;border-top:1px solid var(--bd);vertical-align:top}td small{display:block;color:var(--mut);font-size:11px}
td:nth-child(-n+2){white-space:nowrap}tr.feito td{opacity:.6}tr.proxima td{background:var(--okbg)}
ul{list-style:none;margin:0;padding:0}li{display:flex;gap:10px;padding:6px 0;border-top:1px solid var(--bd)}li:first-child{border-top:0}.quando{min-width:110px;color:var(--mut);font-size:12px}li>div{min-width:0;flex:1}
pre{font:11px/1.4 "JetBrains Mono",Consolas,ui-monospace,monospace;background:var(--bg);border:1px solid var(--bd);border-radius:6px;padding:6px 8px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto;margin:4px 0}
.aviso{padding:10px 14px;border-radius:10px;margin-bottom:12px;font-weight:600}.aviso.bom{background:var(--okbg);color:var(--ok)}.aviso.mau{background:var(--blqbg);color:var(--blq)}
form.inline{display:inline}.mini{font:inherit;font-size:12px;font-weight:650;padding:3px 9px;border-radius:8px;border:1px solid var(--bd);background:var(--card);color:var(--tx);cursor:pointer;margin:1px}.mini.bom{background:var(--ok);color:var(--card);border-color:var(--ok)}td.acoes{white-space:nowrap;text-align:right}
form.nova{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}form.nova label{display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--mut);font-weight:600}form.nova .largo{grid-column:1/-1}
form.nova input,form.nova select,form.nova textarea{font:inherit;font-size:14px;padding:6px 8px;border:1px solid var(--bd);border-radius:8px;background:var(--bg);color:var(--tx)}
form.nova fieldset{grid-column:1/3;border:1px solid var(--bd);border-radius:8px;margin:0;padding:6px 10px}form.nova legend{font-size:12px;color:var(--mut);font-weight:600}.chk{flex-direction:row!important;display:inline-flex!important;align-items:center;gap:4px;margin-right:12px;color:var(--tx)!important}
form.nova button{grid-column:1/-1;justify-self:start}@media(max-width:760px){form.nova{grid-template-columns:1fr}form.nova fieldset{grid-column:1}}
tr.revisao td{background:var(--bg);padding:6px 10px 10px}tr.revisao details.pede>summary{color:var(--and);font-weight:700}
pre.diff{max-height:520px;overflow:auto}.dadd{color:#1a7f37;background:rgba(46,160,67,.12);display:inline-block;width:100%}.ddel{color:#cf222e;background:rgba(248,81,73,.12);display:inline-block;width:100%}.dhunk{color:#8250df}.dh{color:var(--mut);font-weight:700}
.decisao{display:flex;gap:16px;flex-wrap:wrap;margin-top:8px;align-items:flex-end}.decisao form{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap}.decisao label{display:flex;flex-direction:column;font-size:12px;color:var(--mut);font-weight:600}
.decisao textarea{font:inherit;font-size:13px;width:340px;max-width:80vw;padding:6px;border:1px solid var(--bd);border-radius:8px;background:var(--card);color:var(--tx)}.decisao small{flex-basis:100%;color:var(--mut)}
details.pront summary{font-size:12px;color:var(--mut)}details.pront ul{margin:4px 0 0;padding-left:4px;list-style:none;font-size:12px}.iok{color:var(--ok)}.ibl{color:var(--blq);font-weight:650}.iav{color:var(--and)}
small.etq{color:var(--mut)}details.tol{margin:8px 0;font-size:13px}details.tol table{margin-top:6px}
ul.mem{list-style:none;padding:0;margin:6px 0}ul.mem li{padding:6px 0;border-bottom:1px solid var(--bd)}ul.mem form.inline{margin-left:6px}
form.mem{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap}form.mem textarea{flex:1;min-width:280px;font:inherit;font-size:13px;padding:6px;border:1px solid var(--bd);border-radius:8px;background:var(--card);color:var(--tx)}
form.mem label{display:flex;flex-direction:column;font-size:12px;color:var(--mut);font-weight:600}form.mem select{font:inherit;padding:4px;border-radius:8px;border:1px solid var(--bd);background:var(--card);color:var(--tx)}form.mem small{flex-basis:100%;color:var(--mut)}
li.prop{background:var(--andbg);border-radius:8px;padding:8px!important;margin-bottom:6px}h3{font-size:13px;margin:10px 0 2px;color:var(--mut)}.mini[disabled]{opacity:.5;cursor:not-allowed}
details summary{cursor:pointer;color:var(--mut);font-size:12px}.btn.voltar{font-size:13px;padding:6px 14px;background:var(--marca);color:var(--card);border-color:var(--marca)}
code{font:12px "JetBrains Mono",Consolas,ui-monospace,monospace}.nota{font-size:12px;color:var(--mut)}
${EST ? EST.CSS_ESTADO + ".estwrap{margin-bottom:12px}" : ""}
</style></head><body>
${barraEstado}<header>${barraEstado ? "" : `<a class="btn voltar" id="voltar" href="${esc(PAINEL_URL)}/" target="_top">← Voltar ao painel</a>`}<h1>Fila de tarefas</h1><span class="mut" id="recarga"></span><a class="btn" href="/">Atualizar</a></header>
${avisoHtml}${controle}
<section><h2>Agora</h2>${agora}</section>
${secaoGerente()}
<section><h2>Fila <span class="n">(${fila.avaliadas.length} tarefas · ${n("feita")} concluídas · ${n("espera_voce")} esperando você · ${n("travada")} travadas)</span>${fila.wip.teto ? ` <span class="chip ${fila.wip.aguardando >= fila.wip.teto ? "blq" : "pen"}" title="Limite de WIP: tarefas [~] esperando você">WIP ${fila.wip.aguardando}/${fila.wip.teto} esperando você</span>` : ""}</h2>
${erroFila ? `<p class="erro">Não deu para ler a fila: ${esc(erroFila)}</p>` : `<div style="overflow-x:auto"><table><thead><tr><th>Tarefa</th><th>Área / pasta</th><th>O que é</th><th>Estado e motivo</th><th></th></tr></thead><tbody>${linhas || '<tr><td colspan="5" class="mut">Fila vazia.</td></tr>'}</tbody></table></div>`}
<details class="tol"><summary>Tolerâncias por prioridade (estourou = [!] com Relatório de Exceção)</summary><table><thead><tr><th>Prioridade</th><th>Tempo máx.</th><th>Arquivos</th><th>Rodadas do vigia</th><th>Turnos</th></tr></thead><tbody>${Object.entries(CONFIG.tolerancias).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v.minutos)} min</td><td>${esc(v.maxArquivos)}</td><td>${esc(v.rodadasVigia)}</td><td>${esc(v.maxTurnos)}</td></tr>`).join("")}</tbody></table><div class="mut">Mude em config.json ("tolerancias"). Uma tarefa pode ter "MaxArquivos: N" na fila.</div></details>
<p class="nota">Fila: ${esc(FILA_PADRAO)}. Só roda tarefa cujas dependências estão [x] e cuja área não está presa por [~] ou [!]. Depois de juntar uma tarefa [~], troque para [x]; depois de corrigir uma [!], troque para [ ].</p></section>
${secaoMemoria(fila)}
<section id="nova"><h2>Nova tarefa <span class="n">(entra no fim da fila como ${esc(proximoId(fila.avaliadas))})</span></h2>
<form method="post" action="/tarefa/nova" class="nova"><input type="hidden" name="token" value="${TOKEN}">
  <label>Prioridade<select name="prioridade">${PRIORIDADES.map((p) => `<option${p === "ALTA" ? " selected" : ""}>${p}</option>`).join("")}</select></label>
  <label>Área<input name="area" required maxlength="30" pattern="[a-z0-9][a-z0-9_\-]{0,29}" list="areas" placeholder="ex.: banco"></label>
  <datalist id="areas">${[...new Set(fila.avaliadas.map((t) => t.area))].map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
  <label>Pasta<select name="pasta" required>${pastasDisponiveis().map((p) => `<option>${esc(p)}</option>`).join("")}</select></label>
  <label class="largo">O que fazer<textarea id="desc" name="descricao" required minlength="10" maxlength="800" rows="3" placeholder="Tarefa concreta e verificável por teste. Sem o caractere |"></textarea></label>
  <fieldset><legend>Depende de</legend>${fila.avaliadas.length ? fila.avaliadas.map((t) => `<label class="chk"><input type="checkbox" name="depende" value="${esc(t.id)}">${esc(t.id)}</label>`).join("") : '<span class="mut">nenhuma tarefa na fila</span>'}</fieldset>
  <label>Pode mexer em (opcional)<input name="permite" maxlength="120" placeholder="ex.: docs/painel.html"></label>
  <label class="largo">Escopo (opcional: só pode alterar estes caminhos)<input name="escopo" maxlength="400" placeholder="ex.: backend/app/migrations/**, backend/tests/**"></label>
  <label>Máx. de arquivos (opcional)<input name="maxArquivos" inputmode="numeric" pattern="[0-9]{1,3}" maxlength="3" placeholder="padrão da prioridade"></label>
  <button class="grande ativar">Criar tarefa</button>
</form></section>
<section><h2>Atividade <span class="n">(tarefas executadas e atuações do vigia)</span></h2><ul>${atividade || '<li class="mut">Nada ainda.</li>'}</ul></section>
<section><h2>Saída das execuções automáticas</h2>${log ? `<details><summary>últimas linhas de ${esc(ARQ_LOG)}</summary><pre>${esc(log)}</pre></details>` : '<p class="mut">Nenhuma execução automática ainda.</p>'}</section>
<p class="nota" style="text-align:center">Tela da fila de tarefas (PID ${a.pid}) ligada ${desde(a.desde)} · ${a.disparos} disparo(s) desde então. Esta tela só muda uma coisa: ativa ou pausada.</p>
<script nonce="${nonce}">(function(){if(self!==top){var v=document.getElementById('voltar');if(v)v.style.display='none';var b=document.querySelector('.estwrap');if(b)b.style.display='none'}function f(ms){var s=Math.max(0,Math.round(ms/1000));if(s<60)return s+' s';var m=Math.floor(s/60);if(m<60)return m+' min';var h=Math.floor(m/60);if(h<48)return h+' h '+(m%60)+' min';return Math.floor(h/24)+' dias'}
function t(){var n=Date.now();document.querySelectorAll('[data-desde]').forEach(function(e){e.textContent='há '+f(n-Number(e.getAttribute('data-desde')))});
}t();setInterval(t,1000);window.addEventListener('painel-atualizado',t)})();${scriptParcial(10)}</script>
</body></html>`;
}

/* ======================= servidor ======================= */
function tokenOk(recebido) {
  const a = Buffer.from(String(recebido || "")), b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

/* Comandos da tela. Tudo validado no escalonador; nada do pedido vira caminho ou comando. */
const ROTAS_POST = ["/ativar", "/pausar", "/tarefa/nova", "/tarefa/estado", "/tarefa/mover", "/tarefa/devolver", "/tarefa/enviar",
  "/memoria/aprovar", "/memoria/descartar", "/memoria/remover", "/memoria/nova", "/gerente/fila", "/gerente/agora-nao", "/gerente/pausa"];
function executarComando(rota, p) {
  if (CONFIG.somenteTela) throw new Error("Esta tela está em modo somente tela (config \"somenteTela\"): nenhum comando é aceito.");
  if (rota === "/ativar" || rota === "/pausar") {
    definirAtivo(rota === "/ativar");
    if (rota === "/ativar") auto.esperaAte = null; // ativar na mão também cancela a espera
    checar(rota === "/ativar" ? "ativado na tela" : "pausado na tela");
    return null;
  }
  if (rota.startsWith("/gerente/")) {
    if (!G || !PJ) throw new Error("o gerente não está disponível nesta instalação");
    const pj = PJ.lerProjetos().lista.find((x) => x.gerente && x.apelido === String(p.get("projeto") || ""));
    if (!pj) throw new Error("projeto sem gerente ligado");
    if (rota === "/gerente/pausa") {
      if (!GA) throw new Error("o gerente não está disponível nesta instalação");
      const r = GA.definirPausaGerente(String(p.get("projeto") || ""), p.get("acao") === "pausar", PJ.lerProjetos().lista);
      if (!r.ok) throw new Error(r.texto);
      return r;
    }
    const i = Number(p.get("indice"));
    if (!Number.isInteger(i) || i < 0) throw new Error("proposta inválida");
    if (rota === "/gerente/agora-nao") { G.marcarProposta(pj.apelido, i, "agora não"); return { ok: true, texto: "Proposta deixada para depois." }; }
    const t = G.lerTrabalhoDoDia(pj.apelido)?.tarefas?.[i];
    if (!t || t.estado) throw new Error("proposta não encontrada ou já usada; atualize a tela");
    const pasta = String(p.get("pasta") || "");
    if (!pastasDoProjeto(pj).includes(pasta)) throw new Error("pasta inválida para este projeto");
    const novo = adicionarComEscopo({ prioridade: t.prioridade, area: p.get("area"), pasta, descricao: G.descricaoParaFila(t),
      escopo: t.escopo.join(", "), maxArquivos: String(t.maxArquivos || "") });
    G.marcarProposta(pj.apelido, i, "na fila", { filaId: novo });
    return { ok: true, texto: `Proposta virou a tarefa ${novo}.${roboAtivo() ? " O PainelRobô olha a fila em instantes." : " A fila está pausada."}` };
  }
  if (rota.startsWith("/memoria/")) {
    const k = String(p.get("chave") || "");
    if (rota === "/memoria/aprovar") return { ok: true, texto: `Lição aprovada: "${memoria.aprovar(k, p.get("texto"), p.get("area"))}". Entra no prompt das próximas tarefas.` };
    if (rota === "/memoria/descartar") { memoria.descartar(k); return { ok: true, texto: "Proposta descartada." }; }
    if (rota === "/memoria/remover") { memoria.remover(k); return { ok: true, texto: "Lição removida da memória." }; }
    memoria.adicionar(p.get("texto"), p.get("area"));
    return { ok: true, texto: "Lição guardada na memória." };
  }
  const id = String(p.get("id") || "");
  const st = lerStatusRobo();
  if (id && st?.estado === "rodando" && st.tarefa === id && processoVivo(st.pid)) throw new Error(`${id} está sendo executada agora; espere terminar`);
  if (rota === "/tarefa/nova") {
    const novo = adicionarComEscopo({ prioridade: p.get("prioridade"), area: p.get("area"), pasta: p.get("pasta"),
      descricao: p.get("descricao"), permite: p.get("permite"), depende: p.getAll("depende"),
      escopo: p.get("escopo"), maxArquivos: p.get("maxArquivos") });
    return { ok: true, texto: `Tarefa ${novo} criada.${roboAtivo() ? " O PainelRobô olha a fila em instantes." : " A fila está pausada."}` };
  }
  if (rota === "/tarefa/devolver") {
    devolverTarefa(FILA_PADRAO, id, p.get("comentario"));
    return { ok: true, texto: `${id} devolvida com o seu ajuste.${roboAtivo() ? " O PainelRobô pega de novo em instantes." : " A fila está pausada."}` };
  }
  if (rota === "/tarefa/enviar") {
    if (p.get("conferi") !== "1") throw new Error("marque \"Revisei o diff\" para enviar");
    const { branch, pr } = enviarTarefa(FILA_PADRAO, id);
    return { ok: true, texto: `${id} enviada para origin/${branch}.${pr ? ` PR aberto: ${pr}. Depois do merge, clique em Liberar.` : " Não achei PR aberto para essa branch; abra no GitHub e, depois do merge, clique em Liberar."}` };
  }
  if (rota === "/tarefa/estado") {
    const acao = String(p.get("acao") || "");
    mudarEstado(FILA_PADRAO, id, acao);
    return { ok: true, texto: acao === "liberar" ? `${id} liberada (concluída). Quem dependia dela pode andar.` : `${id} voltou para a fila.` };
  }
  moverTarefa(FILA_PADRAO, id, String(p.get("direcao") || ""));
  return null;
}

const servidor = http.createServer((req, res) => {
  const host = req.headers.host;
  if (host !== `127.0.0.1:${PORTA}` && host !== `localhost:${PORTA}`) { res.writeHead(403); return res.end("host não permitido"); }
  let rota; try { rota = new URL(req.url, "http://x").pathname; } catch { rota = null; }
  const base = { "cache-control": "no-store", "x-content-type-options": "nosniff", ...(MOLDURAS ? {} : { "x-frame-options": "DENY" }) };

  if (req.method === "GET" && rota === "/") {
    const nonce = randomBytes(16).toString("base64");
    try {
      const html = pagina(nonce);
      res.writeHead(200, { ...base, "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors ${MOLDURAS || "'none'"}` });
      return res.end(html);
    } catch (e) { res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }); return res.end("Erro ao montar a tela: " + e.message); }
  }

  if (req.method === "POST" && ROTAS_POST.includes(rota)) {
    if (!ORIGENS.includes(req.headers.origin)) { res.writeHead(403); return res.end("origem não permitida"); }
    let corpo = "";
    req.on("data", (p) => { corpo += p; if (corpo.length > 8192) req.destroy(); });
    req.on("end", () => {
      const p = new URLSearchParams(corpo);
      if (!tokenOk(p.get("token"))) { res.writeHead(403); return res.end("token inválido; recarregue a página"); }
      try { aviso = executarComando(rota, p); } catch (e) { aviso = { ok: false, texto: e.message }; }
      res.writeHead(303, { ...base, location: "/" });
      res.end();
    });
    return;
  }
  res.writeHead(404); res.end("não encontrado");
});

servidor.on("error", (e) => {
  if (e.code === "EADDRINUSE") { console.log(`A porta ${PORTA} já está em uso: a fila de tarefas provavelmente já está ligada. Saindo.`); process.exit(0); }
  throw e;
});
servidor.listen(PORTA, "127.0.0.1", () => {
  console.log(`Fila de tarefas: http://127.0.0.1:${PORTA}/  (Ctrl+C para desligar; a tarefa em andamento continua)`);
  checar("início do app");
});

const sair = () => { gravarAuto({ desligadoEm: Date.now(), ultimaDecisao: "app desligado" }); process.exit(0); };
process.on("SIGINT", sair);
process.on("SIGTERM", sair);
