// Travas de uso do robô (para deixá-lo ligado 24 horas sem gastar a assinatura à toa).
// Tudo aqui é regra pura (sem disco, sem relógio próprio), para testar fácil. Os padrões deixam tudo DESLIGADO:
// quem liga é o config.json da pasta de dados (ver PADRAO em config.mjs).
//   tetoDiarioUSD        0 = sem teto; N = para o dia quando o custo somado chegar a N dólares
//   horarioLeve          { ativo, dias:[1..5], de:8, ate:19 }: nesses dias e horas só roda o essencial (prioridade ALTA ou CRITICA)
//   pararSeLoginFalhar   true: token recusado ou sem login cria o arquivo PAUSAR e o robô só volta com "Retomar"

const dia = (d) => {
  const a = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), n = String(d.getDate()).padStart(2, "0");
  return `${a}-${m}-${n}`;
};

/** Soma o custo (dólares) das chamadas registradas no dia local de "agora". Linhas ruins valem 0. */
export function gastoDoDia(linhas, agora = new Date()) {
  const hoje = dia(agora);
  let soma = 0;
  for (const l of linhas || []) {
    const q = new Date(l?.quando);
    if (Number.isNaN(q.getTime()) || dia(q) !== hoje) continue;
    const v = Number(l.custoUSD);
    if (Number.isFinite(v) && v > 0) soma += v;
  }
  return Math.round(soma * 10000) / 10000;
}

/** { atingido, gasto, teto }. Teto 0, vazio ou inválido = sem teto. */
export function tetoDoDia(linhas, teto, agora = new Date()) {
  const t = Number(teto);
  const gasto = gastoDoDia(linhas, agora);
  return { atingido: Number.isFinite(t) && t > 0 && gasto >= t, gasto, teto: Number.isFinite(t) && t > 0 ? t : 0 };
}

/** Está no horário leve? Só vale com "ativo" ligado; dias 0=domingo ... 6=sábado; de <= hora < ate. */
export function ehHorarioLeve(agora, cfg) {
  if (!cfg || cfg.ativo !== true) return false;
  const dias = Array.isArray(cfg.dias) ? cfg.dias : [1, 2, 3, 4, 5];
  const de = Number.isFinite(Number(cfg.de)) ? Number(cfg.de) : 8;
  const ate = Number.isFinite(Number(cfg.ate)) ? Number(cfg.ate) : 19;
  return dias.includes(agora.getDay()) && agora.getHours() >= de && agora.getHours() < ate;
}

/** Essencial no horário leve: prioridade ALTA ou CRITICA. */
export const essencial = (t) => /^(ALTA|CRITICA|CRÍTICA)$/i.test(String(t?.prioridade || ""));

/** Entre as tarefas elegíveis (em ordem), a que pode rodar agora. Fora do horário leve: a primeira. No leve: a primeira essencial, ou null. */
export function escolherNoHorario(elegiveis, agora, cfg) {
  if (!elegiveis?.length) return null;
  if (!ehHorarioLeve(agora, cfg)) return elegiveis[0];
  return elegiveis.find(essencial) || null;
}

/** Texto de erro do Claude que significa "token recusado / sem login" (não é limite de uso: limite volta sozinho). */
export function falhaDeLogin(texto) {
  const m = String(texto || "").match(/failed to authenticate|invalid bearer token|invalid authorization header|oauth token|please run \/login|not logged in|invalid api key|401/i);
  return m ? m[0] : null;
}
