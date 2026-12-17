// Configuração do robô. Tudo o que é de um projeto específico fica em config.json, na pasta de DADOS
// (ver caminhos.mjs); sem ele, valem os padrões abaixo. Assim o código do robô não tem nada fixo de projeto.
import fs from "node:fs";
import path from "node:path";
import { PASTA_DADOS } from "./caminhos.mjs";

// Caminhos relativos do config.json valem a partir da pasta de dados.
const AQUI = PASTA_DADOS;

export const PADRAO = {
  // Pasta onde ficam as pastas de trabalho citadas no campo "Pasta:" da fila. Relativa à pasta de dados:
  // com os dados em <PainelRobô>/local/robo, "../../.." é a pasta que contém o PainelRobô (ao lado dos projetos).
  pastaBase: "../../..",
  // Tela do robô (só escuta em 127.0.0.1).
  porta: 8770,
  // Modo automático: de quanto em quanto tempo olha a fila (também reage na hora quando a fila muda).
  intervaloSegundos: 60,
  // Depois de uma execução que terminou com erro (login vencido, limite de uso...), espera antes de tentar de novo.
  esperaAposErroMinutos: 30,
  maxCiclos: 6,
  maxTurnos: 40,
  // Limite de WIP (Kanban/TOC): com este número de tarefas [~] esperando você, o robô não abre
  // frente nova. Tarefas devolvidas com ajuste rodam mesmo no teto (destravam o estoque). 0 = sem limite.
  maxAguardandoHumano: 3,
  // Tolerâncias por prioridade (gestão por exceção, PRINCE2). Estourou = [!] com Relatório de Exceção.
  //   minutos: tempo máximo do Claude na tarefa (encerra a árvore de processos)
  //   maxArquivos: arquivos alterados pela tarefa (a fila pode baixar ou subir com "MaxArquivos: N")
  //   rodadasVigia: quantas vezes o vigia pode mandar o Claude de volta por teste falhando
  //   maxTurnos: turnos do Claude (--max-turns)
  tolerancias: {
    CRITICA: { minutos: 90, maxArquivos: 30, rodadasVigia: 5, maxTurnos: 60 },
    ALTA: { minutos: 60, maxArquivos: 20, rodadasVigia: 5, maxTurnos: 40 },
    MEDIA: { minutos: 45, maxArquivos: 15, rodadasVigia: 4, maxTurnos: 30 },
    NORMAL: { minutos: 45, maxArquivos: 15, rodadasVigia: 4, maxTurnos: 30 },
    BAIXA: { minutos: 30, maxArquivos: 10, rodadasVigia: 3, maxTurnos: 25 },
  },
  // Lookahead (Make-Ready): caminhos que precisam existir antes de gastar cota (ex.: o Python da venv).
  // Relativos à pasta da tarefa, ou absolutos.
  exigencias: [],
  // Envio pela tela ("Aprovar e enviar" = git push). false: o robô só faz commit local; quem envia,
  // abre PR e junta é outra pessoa/sessão, e a tarefa fica "esperando revisão".
  permitirEnvio: true,
  // Só a tela: não dispara o Claude, não procura merge (git fetch) e recusa os comandos da tela.
  // Serve para olhar uma cópia dos dados sem competir com o robô de verdade.
  somenteTela: false,
  // De quanto em quanto tempo o app faz "git fetch" (só leitura) nas pastas das tarefas [~] para perceber
  // o merge feito por fora: achando o commit na branch principal, marca [x] sozinho. 0 = não faz.
  detectarMergeMinutos: 5,
  // Memória do projeto: arquivo (relativo à pasta de dados) e teto de lições.
  arquivoDescobertas: "DESCOBERTAS.md",
  maxDescobertas: 40,
  // Branch principal no remoto, para prever conflito (git merge-tree) e ver se a pasta está atrás.
  branchPrincipal: "origin/main",
  // Páginas que podem mostrar a tela do robô dentro delas (iframe), ex.: um painel do projeto.
  painelOrigens: [],
  // Pasta onde gravar "etapa N de 3 | ..." para outros painéis lerem (null = não grava).
  pastaProgresso: null,
  // Instruções do projeto acrescentadas ao prompt de cada tarefa (como provar com testes etc.).
  instrucoesProjeto: [
    "Prove o que fez rodando os testes do projeto ligados ao que você mudou, e diga quais rodou.",
  ],
};

export function lerConfig() {
  let arquivo = {};
  try { arquivo = JSON.parse(fs.readFileSync(path.join(AQUI, "config.json"), "utf8")); } catch {}
  const c = { ...PADRAO, ...arquivo };
  // Tolerâncias: o config.json pode mudar só um campo de uma prioridade.
  c.tolerancias = Object.fromEntries(Object.entries(PADRAO.tolerancias).map(([k, v]) => [k, { ...v, ...(arquivo.tolerancias?.[k] || {}) }]));
  c.pastaBase = path.resolve(AQUI, c.pastaBase);
  if (c.pastaProgresso) c.pastaProgresso = path.resolve(AQUI, c.pastaProgresso);
  return c;
}

export const CONFIG = lerConfig();
