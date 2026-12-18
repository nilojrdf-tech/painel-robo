// Economia de modelo e esforço: UM lugar decide qual Claude (modelo + esforço + limites) cada trabalho usa.
// Fica em robo/ porque o robô é copiado sozinho em alguns testes (não pode depender do painel); o painel
// reaproveita este arquivo em painel/modelos.mjs.
//
// Configuração do dono (fora do git): local/modelos.json. Sem o arquivo, valem os padrões abaixo.
// Exemplo versionado: docs/modelos.exemplo.json.
//
// Níveis:
//   sem_ia  regras fixas, NÃO chama o Claude (checagens, conferir entrega, limpar avisos resolvidos,
//           rodar testes, ler status e traduzir para o Modo Simples)
//   leve    Haiku: resumir logs, triagem de avisos, resumo curto do fim do dia (sem editar código)
//   padrao  Sonnet: tarefas comuns da fila e conversa normal do Chat_IA
//   forte   Opus: planejamento do gerente (1 vez por dia), tarefas críticas, ou quando o padrão falhou uma vez
//
// Esforço: o Claude Code desta máquina aceita "--effort <low|medium|high|xhigh|max>" (conferido no
// "claude --help"), então o esforço é passado de verdade. Se uma versão futura não aceitar, ponha
// "passarEsforco": false no modelos.json: o campo continua guardado, só não vai na linha de comando.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const ESFORCOS = ["low", "medium", "high", "xhigh", "max"];

/** Onde ficam o modelos.json e o registro de gasto (a pasta local/ do PainelRobô, fora do git). */
export const arquivoModelos = () => path.resolve(process.env.PAINEL_MODELOS || path.join(AQUI, "..", "local", "modelos.json"));
export const arquivoGasto = () => path.resolve(process.env.PAINEL_GASTO || path.join(path.dirname(arquivoModelos()), "gasto.jsonl"));

/** Tudo o que roda SEM chamar o Claude (a lista que o README mostra). */
export const SEM_IA = [
  "checagens de rotina (o robô olha a fila, o painel e os projetos por regras fixas)",
  "conferir se uma entrega entrou (git: commit, branch, merge)",
  "limpar avisos resolvidos",
  "rodar testes",
  "ler o status do robô e traduzir para o Modo Simples (painel/simples.mjs)",
  "o Stop hook do empurrador (ganchos/empurrador.mjs): só lê a fila e decide por regra",
  "perguntas de status no Chat_IA (\"o que está rodando?\", \"o que espera por mim?\", \"quanto gastou hoje?\")",
];

export const PADRAO = {
  // Passar --effort ao Claude? (true: esta versão aceita, conferido no --help)
  passarEsforco: true,
  // Meta de gasto por dia (US$ equivalentes da cota). Passou: aviso âmbar no painel.
  metaDiariaUSD: 8,
  niveis: {
    sem_ia: { modelo: null, esforco: null, turnos: 0, minutos: 0 },
    leve: { modelo: "haiku", esforco: "low", turnos: 5, minutos: 3 },
    padrao: { modelo: "sonnet", esforco: "medium", turnos: 40, minutos: 60 },
    forte: { modelo: "opus", esforco: "high", turnos: 60, minutos: 90 },
  },
  // tarefa -> nível (texto) ou { nivel, turnos?, minutos? } quando o limite é próprio dela.
  tarefas: {
    gerente_planejamento: { nivel: "forte", turnos: 10, minutos: 5 },   // a 1ª rodada do dia
    gerente_repeticao: { nivel: "padrao", turnos: 10, minutos: 5 },     // rodadas extras no mesmo dia
    chat: { nivel: "padrao", turnos: 8, minutos: 4 },
    fila_comum: "padrao",
    fila_critica: "forte",
    resumo_logs: "leve",
    triagem_avisos: "leve",
    resumo_fim_do_dia: "leve",
    checagem_rotina: "sem_ia",
  },
};

const NIVEIS = Object.keys(PADRAO.niveis);
const MODELO_OK = /^[\w.\-[\]]{2,60}$/; // vai para uma linha de comando: só caracteres seguros

const num = (v, padrao) => (Number.isFinite(Number(v)) && Number(v) >= 0 && v !== null && v !== "" ? Number(v) : padrao);

/** Lê local/modelos.json por cima dos padrões. Arquivo ausente ou torto: padrões (valor inválido de um campo cai no padrão dele). */
export function lerModelos({ arquivo = arquivoModelos() } = {}) {
  let j = {};
  try { j = JSON.parse(fs.readFileSync(arquivo, "utf8")); } catch { j = {}; }
  if (!j || typeof j !== "object" || Array.isArray(j)) j = {};
  const niveis = {};
  for (const n of NIVEIS) {
    const p = PADRAO.niveis[n], a = j.niveis?.[n] || {};
    niveis[n] = {
      modelo: n === "sem_ia" ? null : (typeof a.modelo === "string" && MODELO_OK.test(a.modelo) ? a.modelo : p.modelo),
      esforco: n === "sem_ia" ? null : (ESFORCOS.includes(a.esforco) ? a.esforco : p.esforco),
      turnos: num(a.turnos, p.turnos),
      minutos: num(a.minutos, p.minutos),
    };
  }
  const tarefas = {};
  for (const [k, p] of Object.entries(PADRAO.tarefas)) {
    const a = j.tarefas?.[k];
    const base = typeof p === "string" ? { nivel: p } : p;
    const dado = typeof a === "string" ? { nivel: a } : a && typeof a === "object" ? a : {};
    const nivel = NIVEIS.includes(dado.nivel) ? dado.nivel : base.nivel;
    const t = { nivel };
    const turnos = dado.turnos ?? base.turnos, minutos = dado.minutos ?? base.minutos;
    if (turnos != null) t.turnos = num(turnos, base.turnos ?? niveis[nivel].turnos);
    if (minutos != null) t.minutos = num(minutos, base.minutos ?? niveis[nivel].minutos);
    tarefas[k] = t;
  }
  return {
    passarEsforco: j.passarEsforco === false ? false : true,
    metaDiariaUSD: num(j.metaDiariaUSD, PADRAO.metaDiariaUSD),
    niveis, tarefas,
  };
}

/** O que o Claude vai usar numa tarefa: { tarefa, nivel, modelo, esforco, turnos, minutos, semIA, motivo }. */
export function escolher(tarefa, { modelos = lerModelos(), nivel: forcado, motivo = "" } = {}) {
  const t = modelos.tarefas[tarefa] || { nivel: "padrao" };
  const nivel = forcado && NIVEIS.includes(forcado) ? forcado : t.nivel;
  const n = modelos.niveis[nivel];
  return {
    tarefa, nivel, modelo: n.modelo, esforco: n.esforco,
    passarEsforco: modelos.passarEsforco,
    turnos: forcado ? n.turnos : (t.turnos ?? n.turnos), minutos: forcado ? n.minutos : (t.minutos ?? n.minutos),
    semIA: nivel === "sem_ia", motivo,
  };
}

/** Pedaço da linha de comando do Claude: " --model X --effort Y" (só o que existe e é seguro). */
export function argsClaude(sel) {
  if (!sel || sel.semIA) return "";
  let a = "";
  if (sel.modelo && MODELO_OK.test(sel.modelo)) a += ` --model ${sel.modelo}`;
  if (sel.esforco && sel.passarEsforco !== false && ESFORCOS.includes(sel.esforco)) a += ` --effort ${sel.esforco}`;
  return a;
}

/* ---------------- tarefa crítica ---------------- */

const sa = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Mesmas famílias do gerente (painel/gerente_auto.mjs): segurança, banco, migração, separação entre empresas, LGPD, senha.
const CRITICAS = {
  banco: /banco de dados|\bbanco\b|database|\bsql\b|\bschema\b|esquema/,
  migracao: /migra(?:cao|coes|r)|migration/,
  seguranca: /seguranca|permiss|autentica|\bsenha|\bchave|segredo|\btoken|\.env\b|criptograf|credencia/,
  empresas: /separacao entre empresas|\btenant|multi-?empresa|entre empresas/,
  lgpd: /\blgpd\b|dados? pessoa|privacidade/,
};
/** Primeira família crítica achada no texto (ou null). */
export function achaCritica(texto) {
  const t = sa(texto);
  for (const [nome, re] of Object.entries(CRITICAS)) { const m = re.exec(t); if (m) return `${nome} ("${m[0]}")`; }
  return null;
}

/**
 * Escolha da FILA para uma tarefa. ultimoDiario: o diário mais recente dessa tarefa (ou null).
 *  - crítica (prioridade CRITICA ou palavra de segurança/banco/migração/empresas/LGPD/senha) já começa no forte;
 *  - comum roda no padrão; se a última tentativa travou no padrão, sobe para forte e diz por quê.
 */
export function escolherFila(t, ultimoDiario = null, { modelos = lerModelos() } = {}) {
  const critica = achaCritica(`${t.descricao || ""} ${(t.escopo || []).join(" ")}`);
  if (t.prioridade === "CRITICA" || critica) {
    return { ...escolher("fila_critica", { modelos, motivo: `tarefa crítica: ${t.prioridade === "CRITICA" ? "prioridade CRITICA" : critica}` }), critica: true };
  }
  if (ultimoDiario?.resultado === "travou") {
    if (ultimoDiario.ia?.nivel === "forte") return { ...escolher("fila_comum", { modelos, nivel: "forte", motivo: "continua no forte: a tentativa anterior também travou no forte" }), sobeu: false };
    const dia = String(ultimoDiario.fim ? new Date(ultimoDiario.fim).toISOString() : "").slice(0, 10) || "data desconhecida";
    return { ...escolher("fila_comum", { modelos, nivel: "forte", motivo: `subiu para forte: falhou no padrão em ${dia}` }), sobeu: true };
  }
  return escolher("fila_comum", { modelos });
}

/* ---------------- registro de gasto ---------------- */

/** Acrescenta uma chamada ao registro: { quando, origem, tarefa, nivel, modelo, esforco, custoUSD, tokens, ok }. */
export function registrarGasto(r, { arquivo = arquivoGasto(), agora = new Date() } = {}) {
  try {
    const linha = {
      quando: agora.toISOString(), origem: String(r.origem || "outro").slice(0, 30), tarefa: String(r.tarefa || "").slice(0, 60),
      nivel: r.nivel || null, modelo: r.modelo || null, esforco: r.esforco || null,
      custoUSD: Math.round((Number(r.custoUSD) || 0) * 10000) / 10000, tokens: Number(r.tokens) || 0, ok: r.ok !== false,
    };
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.appendFileSync(arquivo, JSON.stringify(linha) + "\n");
    return linha;
  } catch { return null; } // registrar gasto nunca derruba o trabalho
}

/** Lê o registro de gasto (linhas ruins são ignoradas). */
export function lerGasto({ arquivo = arquivoGasto() } = {}) {
  let t = "";
  try { t = fs.readFileSync(arquivo, "utf8"); } catch { return []; }
  const saida = [];
  for (const l of t.split("\n")) { if (!l.trim()) continue; try { const j = JSON.parse(l); if (j && j.quando) saida.push(j); } catch { /* linha ruim */ } }
  return saida;
}
