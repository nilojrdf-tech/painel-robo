// Travas de uso: teto de custo por dia, horário leve e token recusado.
import { gastoDoDia, tetoDoDia, ehHorarioLeve, essencial, escolherNoHorario, falhaDeLogin } from "../travas.mjs";
let falhas = 0;
const t = (nome, cond) => { if (cond) console.log(`OK     ${nome}`); else { falhas++; console.log(`FALHOU ${nome}`); } };

const seg10h = new Date(2026, 11, 14, 10, 0);   // segunda, 14/12/2026, 10h
const seg20h = new Date(2026, 11, 14, 20, 0);
const sab10h = new Date(2026, 11, 19, 10, 0);
const linhas = [
  { quando: new Date(2026, 11, 14, 9, 0).toISOString(), custoUSD: 4.5 },
  { quando: new Date(2026, 11, 14, 11, 0).toISOString(), custoUSD: 2.25 },
  { quando: new Date(2026, 11, 13, 23, 0).toISOString(), custoUSD: 50 },        // ontem: não conta
  { quando: "lixo", custoUSD: 9 }, { quando: new Date(2026, 11, 14, 12, 0).toISOString(), custoUSD: "x" }, null,
];
t("gasto do dia soma só o dia local e ignora linha ruim", gastoDoDia(linhas, seg10h) === 6.75);
t("sem registro: gasto zero", gastoDoDia([], seg10h) === 0 && gastoDoDia(undefined, seg10h) === 0);
t("teto 20 e gasto 6,75: não atingido", tetoDoDia(linhas, 20, seg10h).atingido === false);
t("teto 6,75: atingido (>=)", tetoDoDia(linhas, 6.75, seg10h).atingido === true);
t("teto 0, vazio ou inválido: sem teto", [0, "", undefined, "abc", -5].every((x) => tetoDoDia(linhas, x, seg10h).atingido === false));
t("dia novo zera a conta", tetoDoDia(linhas, 6, new Date(2026, 11, 15, 8, 0)).atingido === false);

const leve = { ativo: true, dias: [1, 2, 3, 4, 5], de: 8, ate: 19 };
t("horário leve: dia útil às 10h", ehHorarioLeve(seg10h, leve) === true);
t("horário leve: dia útil às 20h não", ehHorarioLeve(seg20h, leve) === false);
t("horário leve: fim de semana não", ehHorarioLeve(sab10h, leve) === false);
t("horário leve desligado ou ausente: nunca", ehHorarioLeve(seg10h, { ativo: false }) === false && ehHorarioLeve(seg10h, undefined) === false);
t("padrões do leve (dias úteis, 8 a 19)", ehHorarioLeve(seg10h, { ativo: true }) === true && ehHorarioLeve(seg20h, { ativo: true }) === false);

const fila = [{ id: "T1", prioridade: "NORMAL" }, { id: "T2", prioridade: "ALTA" }, { id: "T3", prioridade: "CRITICA" }];
t("essencial: ALTA e CRITICA", essencial(fila[1]) && essencial(fila[2]) && !essencial(fila[0]));
t("fora do leve: roda a primeira da fila", escolherNoHorario(fila, seg20h, leve).id === "T1");
t("no leve: pula para a primeira essencial", escolherNoHorario(fila, seg10h, leve).id === "T2");
t("no leve sem essencial: nenhuma", escolherNoHorario([fila[0]], seg10h, leve) === null);
t("fila vazia: nenhuma", escolherNoHorario([], seg10h, leve) === null);

t("login: token inválido é falha de login", falhaDeLogin("Failed to authenticate. API Error: 401 Invalid bearer token") !== null);
t("login: 'Not logged in' também", falhaDeLogin("Not logged in · Please run /login") !== null);
t("limite de uso NÃO é falha de login", falhaDeLogin("You've hit your session limit") === null && falhaDeLogin("rate limit reached") === null);
t("texto vazio: nada", falhaDeLogin("") === null && falhaDeLogin(undefined) === null);
process.exit(falhas ? 1 : 0);
