#!/usr/bin/env node
/*
 * Caminho crítico (PERT/CPM) da lista de andamento, calculado, não no olho.
 *
 * Lê a FONTE (local/progresso/andamento-fonte.json, particular, fora do git):
 *   { "marcos": [{ "nome": "PR 67 juntado", "tarefa": "t12" }],
 *     "tarefas": [{ "id": "t12", "nome": "...", "situacao": "trabalhando|fila|dono|pronto", "percentual": 20,
 *                   "estado": "...", "duracao": 15, "depende_de": ["dec"], "adiada": false, "previsao": "..." }] }
 * duracao = minutos que FALTAM (estimativa honesta). depende_de = ids de outras tarefas.
 *
 * Calcula ES = max(EF das precedências), EF = ES + duracao, T = max(EF); de trás para frente LF, LS = LF - duracao;
 * folga = LS - ES. Folga 0 = caminho crítico (⚡). Ordena: críticas, as que liberam outras, as de folga grande, as adiadas.
 * Renumera, troca os ids de depende_de pelos números novos, põe a folga no "estado" das não críticas e calcula os
 * marcos (minutos = EF da tarefa do marco). Grava o painel.json (temporário + renomear) e imprime a tabela.
 *
 * Uso: node ferramentas/andamento_pert.mjs [fonte.json] [painel.json]
 */
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Recebe as tarefas da fonte; devolve { tarefas (com ES, EF, LS, LF, folga, critica), T, ordem } ou lança erro de ciclo/dependência. */
export function calcularPert(tarefas) {
  const porId = new Map()
  for (const t of tarefas) {
    if (!t.id || porId.has(t.id)) throw new Error(`id repetido ou vazio: ${t.id}`)
    porId.set(t.id, { ...t, duracao: Math.max(0, Number(t.duracao) || 0), depende_de: [...(t.depende_de || [])] })
  }
  for (const t of porId.values()) for (const d of t.depende_de) if (!porId.has(d)) throw new Error(`${t.id} depende de "${d}", que não existe`)
  // ordem topológica (e acusa ciclo)
  const ordem = [], estado = new Map()
  const visitar = (id, pilha) => {
    if (estado.get(id) === 2) return
    if (estado.get(id) === 1) throw new Error(`dependência em círculo: ${[...pilha, id].join(' -> ')}`)
    estado.set(id, 1)
    for (const d of porId.get(id).depende_de) visitar(d, [...pilha, id])
    estado.set(id, 2); ordem.push(id)
  }
  for (const id of porId.keys()) visitar(id, [])
  // ida: ES/EF (adiada fica fora da conta do prazo)
  for (const id of ordem) {
    const t = porId.get(id)
    t.ES = Math.max(0, ...t.depende_de.map((d) => porId.get(d).EF))
    t.EF = t.ES + t.duracao
  }
  const contam = [...porId.values()].filter((t) => !t.adiada)
  const T = Math.max(0, ...contam.map((t) => t.EF))
  // volta: LF/LS
  const sucessores = new Map([...porId.keys()].map((id) => [id, []]))
  for (const t of porId.values()) for (const d of t.depende_de) sucessores.get(d).push(t.id)
  for (const id of [...ordem].reverse()) {
    const t = porId.get(id)
    const suc = sucessores.get(id).map((s) => porId.get(s)).filter((s) => !s.adiada)
    t.LF = suc.length ? Math.min(...suc.map((s) => s.LS)) : T
    t.LS = t.LF - t.duracao
    t.folga = t.adiada ? null : t.LS - t.ES
    t.critica = !t.adiada && t.folga === 0 && t.duracao > 0
    t.libera = sucessores.get(id).length
  }
  return { tarefas: [...porId.values()], T, ordem }
}

const grupo = (t) => (t.adiada ? 3 : t.critica ? 0 : t.libera ? 1 : 2)
const tempo = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`)

/** Monta o painel.json a partir da fonte já calculada. */
export function montarPainel(fonte, { agora = new Date() } = {}) {
  const { tarefas, T } = calcularPert(fonte.tarefas || [])
  const lista = tarefas.filter((t) => t.situacao !== 'pronto' && !(Number(t.percentual) >= 100))
    .sort((a, b) => grupo(a) - grupo(b) || a.ES - b.ES || (a.folga ?? 0) - (b.folga ?? 0))
  const numero = new Map(lista.map((t, i) => [t.id, i + 1]))
  const p = (n) => String(n).padStart(2, '0')
  const off = -agora.getTimezoneOffset(), sinal = off >= 0 ? '+' : '-'
  const referencia = `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}T${p(agora.getHours())}:${p(agora.getMinutes())}:00${sinal}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`
  const porId = new Map(tarefas.map((t) => [t.id, t]))
  // Palavra que o arquivo usa para "precisa de você" (o painel lateral do Portal usa outra; vem da fonte, fora do git).
  const palavraDono = String(fonte.palavra_dono || 'dono')
  const ehDono = (t) => t.situacao === 'dono'
  // Decisões suas que estão antes de uma tarefa na cadeia: o prazo dela supõe que você responde agora.
  const decisoesAntes = (id, vistos = new Set()) => {
    const t = porId.get(id); if (!t || vistos.has(id)) return []; vistos.add(id)
    return [...(ehDono(t) ? [id] : []), ...t.depende_de.flatMap((d) => decisoesAntes(d, vistos))]
  }
  // Marcos com a mesma hora viram um só.
  const marcos = []
  for (const m of (fonte.marcos || []).filter((x) => porId.has(x.tarefa) && !porId.get(x.tarefa).adiada)) {
    const minutos = porId.get(m.tarefa).EF
    const dec = [...new Set(decisoesAntes(m.tarefa))].filter((d) => numero.has(d)).map((d) => numero.get(d)).sort((a, b) => a - b)
    const igual = marcos.find((x) => x.minutos === minutos)
    if (igual) { igual.nome += ` e ${m.nome}`; for (const d of dec) if (!igual.dec.includes(d)) igual.dec.push(d); continue }
    marcos.push({ nome: m.nome, minutos, dec })
  }
  const esperandoVoce = lista.filter(ehDono).length
  return {
    atualizado: `${p(agora.getDate())}/${p(agora.getMonth() + 1)} ${p(agora.getHours())}:${p(agora.getMinutes())}`,
    referencia,
    palavra_dono: palavraDono,
    esperando_voce: esperandoVoce,
    marcos: marcos.map(({ nome, minutos, dec }) => ({ nome, minutos, ...(dec.length ? { aviso: `assume que você responde ${dec.length === 1 ? 'o item' : 'os itens'} ${dec.join(', ')} agora` } : {}) })),
    termino_minutos: T,
    tarefas: lista.map((t) => {
      const deps = t.depende_de.filter((d) => numero.has(d)).map((d) => numero.get(d))
      // Folga só faz sentido para trabalho que espera a vez: nada de folga em decisão sua, no que já está rodando ou no adiado.
      const semFolga = t.adiada || t.critica || ehDono(t) || t.situacao === 'trabalhando'
      const extra = semFolga ? '' : deps.length ? ` · folga de ${tempo(t.folga)}` : ` · pode começar já · folga de ${tempo(t.folga)}`
      return {
        nome: `${numero.get(t.id)}. ${t.critica ? '⚡ ' : ''}${t.nome}`,
        percentual: Math.max(0, Math.min(99, Math.round(Number(t.percentual) || 0))),
        situacao: ehDono(t) ? palavraDono : (t.situacao || 'fila'),
        estado: `${t.estado || ''}${extra}`.replace(/^ · /, ''),
        previsao: t.previsao || (t.adiada ? 'adiado até você pedir' : t.depende_de.length ? `~${tempo(t.duracao)} depois do item ${deps.join(', ')}` : `falta ~${tempo(t.duracao)}`),
        ...(t.critica ? { critica: true } : {}),
        ...(deps.length ? { depende_de: deps } : {}),
        ...(semFolga ? {} : { folga: tempo(t.folga) }),
      }
    }),
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const fonteArq = process.argv[2] || join(RAIZ, 'local', 'progresso', 'andamento-fonte.json')
  const saida = process.argv[3] || join(RAIZ, 'local', 'progresso', 'painel.json')
  const fonte = JSON.parse(readFileSync(fonteArq, 'utf8').replace(/^\uFEFF/, ''))
  const { tarefas, T } = calcularPert(fonte.tarefas || [])
  const painel = montarPainel(fonte)
  writeFileSync(saida + '.tmp', JSON.stringify(painel, null, 2)); renameSync(saida + '.tmp', saida)
  console.log('id'.padEnd(10), 'dur'.padStart(5), 'ES'.padStart(5), 'EF'.padStart(5), 'folga'.padStart(6), ' nome')
  for (const t of [...tarefas].sort((a, b) => a.ES - b.ES)) console.log(String(t.id).padEnd(10), String(t.duracao).padStart(5), String(t.ES).padStart(5), String(t.EF).padStart(5), String(t.folga ?? '-').padStart(6), t.critica ? '⚡' : ' ', t.nome)
  const crit = tarefas.filter((t) => t.critica).sort((a, b) => a.ES - b.ES)
  console.log(`\nCaminho crítico (${tempo(T)}): ${crit.map((t) => t.id).join(' -> ')}`)
  console.log(`Gravado: ${saida} (${painel.tarefas.length} tarefas)`)
}
