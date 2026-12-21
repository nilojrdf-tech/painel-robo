// Transforma tarefas da fila marcadas com "Nuvem: sim" em issues do GitHub (para o robô na nuvem).
// Padrão = SIMULAÇÃO (só mostra). Com --criar usa `gh issue create` e grava "Issue: #N" na linha.
//   node ferramentas/fila_para_issues.mjs [--fila caminho] [--criar]
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { lerFila, gravarAtomico, FILA_PADRAO } from "../robo/escalonador.mjs";
import { comTrava } from "../robo/trava.mjs";

const RE_LINHA = /^\s*- \[ \]\s*(.*)$/;
const partesDa = (linha) => (RE_LINHA.exec(linha)?.[1] ?? "").split("|").map((s) => s.trim());
const campoDe = (partes, nome) => {
  const p = partes.find((x) => x.toLowerCase().startsWith(nome.toLowerCase() + ":"));
  return p ? p.slice(nome.length + 1).trim() : "";
};

/** Monta a issue de uma linha "- [ ] ..." da fila. Devolve null se não é para a nuvem ou já tem issue. */
export function montarIssue(linha) {
  const partes = partesDa(linha);
  if (!/^sim$/i.test(campoDe(partes, "Nuvem")) || campoDe(partes, "Issue")) return null;
  const descricao = partes.filter((p, i) => i > 1 && !/^\w+:/.test(p)).join(" | ").trim();
  if (!descricao) return null;
  const titulo = descricao.length > 80 ? descricao.slice(0, 79).trimEnd() + "…" : descricao;
  const escopo = campoDe(partes, "Escopo");
  const max = campoDe(partes, "MaxArquivos");
  const extras = [...(escopo ? [`Escopo: ${escopo}`] : []), ...(/^\d+$/.test(max) ? [`MaxArquivos: ${max}`] : [])];
  const corpo = descricao + "\n" + (extras.length ? "\n" + extras.join("\n") + "\n" : "");
  const etiqueta = /^opus$/i.test(campoDe(partes, "Modelo")) ? "painelrobo-opus" : "painelrobo";
  return { id: partes[0], titulo, corpo, etiqueta };
}

/** Grava "Issue: #N" logo antes da descrição da tarefa (ou no fim, se não achar). */
export function marcarLinha(linha, numero) {
  const m = /^(\s*- \[[ x~!]\]\s*)(.*)$/i.exec(linha);
  if (!m) return linha;
  const partes = m[2].split("|").map((s) => s.trim());
  const i = partes.findIndex((p, k) => k > 1 && !/^\w+:/.test(p));
  const campo = `Issue: #${Number(numero)}`;
  if (i === -1) partes.push(campo); else partes.splice(i, 0, campo);
  return m[1] + partes.join(" | ");
}

function principal() {
  const args = process.argv.slice(2);
  const criar = args.includes("--criar");
  const i = args.indexOf("--fila");
  const caminho = i >= 0 ? args[i + 1] : FILA_PADRAO;
  const { linhas, tarefas } = lerFila(caminho);
  const alvos = tarefas.filter((t) => t.status === " ").map((t) => ({ t, issue: montarIssue(linhas[t.indice]) })).filter((x) => x.issue);
  if (!alvos.length) { console.log('Nenhuma tarefa com "Nuvem: sim" sem issue.'); return; }
  console.log(criar ? "Criando issues:" : "SIMULAÇÃO (nada será criado; use --criar para valer):");
  for (const { t, issue } of alvos) {
    console.log(`\n${issue.id} [${issue.etiqueta}] ${issue.titulo}\n${issue.corpo.replace(/^/gm, "    ")}`);
    if (!criar) continue;
    const r = spawnSync("gh", ["issue", "create", "--title", issue.titulo, "--label", issue.etiqueta, "--body-file", "-"], { input: issue.corpo, encoding: "utf8" });
    const n = /\/issues\/(\d+)/.exec(r.stdout || "")?.[1];
    if (r.status !== 0 || !n) { console.log(`  Falhou: ${(r.stderr || "").trim()}`); continue; }
    // Relê a fila na hora de gravar (o gh demorou; o robô ou o painel podem ter mexido) e grava com a trava, para não apagar a mudança deles.
    comTrava(caminho, () => {
      const atual = lerFila(caminho);
      const alvo = atual.tarefas.find((x) => x.id === t.id);
      if (!alvo) return;
      atual.linhas[alvo.indice] = marcarLinha(atual.linhas[alvo.indice], n);
      gravarAtomico(caminho, atual.linhas.join("\n")); // grava a cada issue, para não perder o número
    });
    console.log(`  Criada: #${n}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) principal();
