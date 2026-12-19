#!/usr/bin/env node
/*
 * Atualiza sozinho o painel.json (o que o painel lateral e a barra "Andamento" do painel web mostram).
 * As tarefas da FILA DO ROBÔ (local/robo/FILA_ATUAL.md) vêm direto dela: "[ ]" = na fila, "[~]" ou a tarefa do
 * robo_status.json com o robô rodando = trabalhando, "[x]" = sai da lista. O que não é da fila (auditoria, limpeza,
 * VPS...) continua no andamento-fonte.json, escrito à mão. Depois roda o caminho crítico (andamento_pert.mjs).
 * Uso: node ferramentas/andamento_auto.mjs   (o painel-servidor também chama isto a cada 60 s)
 */
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { montarPainel } from './andamento_pert.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const DURACAO_PADRAO = 30   // minutos por tarefa do robô quando a fila não diz

/** Lê as tarefas da fila: [{ id, estado: ' '|'~'|'x'|'!' (travada, com o motivo), depende, projeto, nome }]. */
export function lerFila(texto, projeto = 'PainelRobô') {
  const lista = []
  for (const linha of String(texto).split(/\r?\n/)) {
    const mm = linha.match(/^\s+- MOTIVO: (.*)$/)
    if (mm && lista.length) { lista[lista.length - 1].motivo = mm[1].replace(/^bloqueada pelo Claude: /, ''); continue }
    const m = linha.match(/^- \[([ ~x!])\] (T\d+) \| (.*)$/)
    if (!m) continue
    const campos = m[3].split(' | ')
    const pega = (rot) => (campos.find((c) => c.startsWith(rot + ':')) || '').slice(rot.length + 1).trim()
    if (pega('Projeto') !== projeto) continue
    const desc = campos.slice(campos.findIndex((c) => c.startsWith('MaxArquivos:')) + 1).join(' | ')
    const nome = desc.split(/\s*Arquivos:|\s*Motivo \(plano\):/)[0].trim().replace(/\.$/, '')
    lista.push({ id: m[2].toLowerCase(), estado: m[1], motivo: '', depende: pega('Depende').split(/[,\s]+/).filter((x) => /^T\d+$/i.test(x)).map((x) => x.toLowerCase()), pasta: pega('Pasta'), nome: `${m[2]}: ${nome.length > 70 ? nome.slice(0, 69) + '…' : nome}` })
  }
  return lista
}

const vivo = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

/** Junta a fila (automática) com as tarefas escritas à mão. */
export function montarFonte({ manual, fila, status, agora = Date.now() }) {
  const abertas = fila.filter((t) => t.estado !== 'x')
  const ids = new Set(abertas.map((t) => t.id))
  const rodando = status?.estado === 'rodando' && status.tarefa && vivo(Number(status.pid)) ? String(status.tarefa).toLowerCase() : null
  const auto = abertas.map((t) => {
    if (t.estado === '!') {
      const motivo = (t.motivo || 'travou').replace(/\s+/g, ' ')
      return { id: t.id, nome: t.nome, situacao: 'dono', percentual: 0, estado: motivo.length > 110 ? motivo.slice(0, 109) + '…' : motivo, duracao: 10, previsao: 'travada: depende de uma ação sua ou minha', depende_de: t.depende.filter((d) => ids.has(d)) }
    }
    const anda = t.estado === '~' || t.id === rodando
    const minRod = anda && t.id === rodando && status.inicioTarefa ? Math.max(0, Math.round((agora - Number(status.inicioTarefa)) / 60000)) : 0
    return {
      id: t.id, nome: t.nome, situacao: anda ? 'trabalhando' : 'fila',
      percentual: anda ? Math.min(90, Math.round((minRod / DURACAO_PADRAO) * 100) || 5) : 0,
      estado: anda ? (t.id === rodando ? `o robô está nela (pasta ${t.pasta}), há ${minRod} min` : 'em andamento na fila') : 'na fila do robô',
      duracao: anda ? Math.max(5, DURACAO_PADRAO - minRod) : DURACAO_PADRAO,
      depende_de: t.depende.filter((d) => ids.has(d)),
    }
  })
  // 'pronto' no andamento-fonte: sai da lista, mas conta como concluída (ver concluidasDe).
  const proprios = (manual.tarefas || []).filter((t) => !/^t\d+$/.test(t.id) && t.situacao !== 'pronto')
  const ultimaDaFila = auto.length ? auto[auto.length - 1].id : null
  const marcos = (manual.marcos || []).filter((m) => !/^t\d+$/.test(m.tarefa))
  if (ultimaDaFila) {
    // a tarefa final é a que ninguém espera
    const final = auto.find((t) => !auto.some((o) => o.depende_de.includes(t.id))) || auto[auto.length - 1]
    marcos.push({ nome: 'Fila do robô terminada', tarefa: final.id })
  }
  return { palavra_dono: manual.palavra_dono, marcos, tarefas: [...auto, ...proprios] }
}

/** Quantas tarefas já terminaram: base escrita à mão + as [x] da fila + as marcadas 'pronto' na fonte. */
export function concluidasDe({ manual, fila }) {
  const feitas = fila.filter((t) => t.estado === 'x').length
  const prontas = (manual.tarefas || []).filter((t) => !/^t\d+$/.test(t.id) && t.situacao === 'pronto').length
  return Math.max(0, Number(manual.concluidas_base) || 0) + feitas + prontas
}

/** Geral: o que já terminou conta 100%. (concluidas*100 + soma dos percentuais visíveis) / (concluidas + visíveis). */
export function geralDe(concluidas, tarefas) {
  const n = concluidas + tarefas.length
  if (!n) return 0
  return Math.round((concluidas * 100 + tarefas.reduce((s, t) => s + (Number(t.percentual) || 0), 0)) / n)
}

/** Lê tudo, calcula e grava o painel.json. Devolve o painel. */
export function atualizarAndamento({ raiz = RAIZ, agora = new Date() } = {}) {
  const lerJson = (arq, padrao) => { try { return JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, '')) } catch { return padrao } }
  const prog = join(raiz, 'local', 'progresso')
  const arqFila = join(raiz, 'local', 'robo', 'FILA_ATUAL.md')
  const fila = existsSync(arqFila) ? lerFila(readFileSync(arqFila, 'utf8')) : []
  const manual = lerJson(join(prog, 'andamento-fonte.json'), { tarefas: [], marcos: [] })
  const status = lerJson(join(raiz, 'local', 'robo', 'estado', 'robo_status.json'), null)
  const painel = montarPainel(montarFonte({ manual, fila, status, agora: agora.getTime() }), { agora })
  painel.concluidas = concluidasDe({ manual, fila })
  painel.geral = geralDe(painel.concluidas, painel.tarefas)
  const saida = join(prog, 'painel.json')
  writeFileSync(saida + '.tmp', JSON.stringify(painel, null, 2)); renameSync(saida + '.tmp', saida)
  return painel
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const p = atualizarAndamento()
  console.log(`painel.json atualizado: ${p.tarefas.length} tarefas, ${p.tarefas.filter((t) => t.situacao === 'trabalhando').length} trabalhando`)
}
