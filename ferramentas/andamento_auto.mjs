#!/usr/bin/env node
/*
 * Atualiza sozinho o painel.json (o que o painel lateral e a barra "Andamento" do painel web mostram).
 * As tarefas da FILA DO ROBÔ (FILA_ATUAL.md na pasta de DADOS do robô: a mesma que o painel lê, ver pastaDadosFila)
 * vêm direto dela: "[ ]" = na fila; só a tarefa do robo_status.json com o robô VIVO rodando = trabalhando;
 * "[~]" = aguardando revisão (vez do dono, não é trabalho em execução); "[!]" = travada (vez do dono);
 * "[x]" = sai da lista e conta como concluída. O que não é da fila (auditoria, limpeza, VPS...) continua no
 * andamento-fonte.json, escrito à mão. Depois roda o caminho crítico (andamento_pert.mjs).
 * Leitura que falha (fila sumida ou ilegível, JSON quebrado) NÃO grava dados errados como se fossem novos: o
 * painel.json anterior fica, marcado com "desatualizado": true e "erro": "dados desatualizados: <motivo>".
 * Uso: node ferramentas/andamento_auto.mjs   (o painel-servidor também chama isto a cada 60 s)
 */
import { readFileSync, writeFileSync, renameSync, existsSync, statSync, utimesSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { montarPainel } from './andamento_pert.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const DURACAO_PADRAO = 30   // minutos por tarefa do robô quando a fila não diz

// Mesmo formato da fila do robô (robo/escalonador.mjs lerFila): ID | PRIORIDADE | campos e descrição em qualquer
// ordem. Um pedaço que começa com um nome de campo conhecido é campo (vale a primeira vez); o resto é a descrição.
// Não importa o escalonador: ele carrega a configuração e o código que mexe na fila; aqui é só leitura.
const CAMPOS = ['Area', 'Depende', 'Projeto', 'Pasta', 'Permite', 'Escopo', 'MaxArquivos', 'Merge', 'Entrega', 'Issue', 'Nuvem', 'Modelo']
const RE_CAMPO = new RegExp(`^(${CAMPOS.join('|')})\\s*:`, 'i')
const RE_LINHA = /^\s*- \[([ x~!])\]\s*(.*)$/i

/**
 * Lê as tarefas da fila: [{ id, estado: ' '|'~'|'x'|'!', motivo, depende, projeto, pasta, nome }].
 * Fica com as do projeto pedido e, com semProjeto (padrão), também as sem "Projeto:" (o robô roda essas na pasta base).
 */
export function lerFila(texto, projeto = 'PainelRobô', { semProjeto = true } = {}) {
  const lista = []
  let ultima = null   // a anotação (MOTIVO) é da última TAREFA lida, mesmo que ela seja de outro projeto
  for (const linha of String(texto).split(/\r?\n/)) {
    const mm = linha.match(/^\s+- MOTIVO:\s*(.*)$/)
    if (mm) { if (ultima) ultima.motivo = mm[1].replace(/^bloqueada pelo Claude: /, ''); continue }
    const m = RE_LINHA.exec(linha)
    if (!m) continue
    const partes = m[2].split('|').map((p) => p.trim())
    const campos = {}, desc = []
    partes.forEach((p, i) => {
      if (i < 2) return
      const nome = RE_CAMPO.exec(p)?.[1].toLowerCase()
      if (nome && !(nome in campos)) campos[nome] = p.slice(p.indexOf(':') + 1).trim()
      else desc.push(p)
    })
    const id = partes[0] || ''
    const t = { id: id.toLowerCase(), estado: m[1].toLowerCase(), motivo: '', projeto: campos.projeto || '', pasta: campos.pasta || '',
      depende: (campos.depende || '').split(/[,\s]+/).filter((x) => x && !/^nenhuma$/i.test(x)).map((x) => x.toLowerCase()), nome: '' }
    ultima = t
    if (!id || !(t.projeto === projeto || (!t.projeto && semProjeto))) continue
    const nome = desc.join(' | ').split(/\s*Arquivos:|\s*Motivo \(plano\):/)[0].trim().replace(/\.$/, '')
    t.nome = nome ? `${id}: ${nome.length > 70 ? nome.slice(0, 69) + '…' : nome}` : id
    lista.push(t)
  }
  return lista
}

const vivo = (pid) => { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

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
    if (t.estado === '~') {
      // commit pronto, esperando o dono revisar: é a vez do dono, não trabalho em execução
      return { id: t.id, nome: t.nome, situacao: 'dono', percentual: 90, estado: 'aguardando revisão: commit pronto; revise e aprove ou devolva com ajuste', duracao: 10, previsao: 'aguardando revisão', depende_de: t.depende.filter((d) => ids.has(d)) }
    }
    const anda = t.id === rodando
    const minRod = anda && status.inicioTarefa ? Math.max(0, Math.round((agora - Number(status.inicioTarefa)) / 60000)) : 0
    return {
      id: t.id, nome: t.nome, situacao: anda ? 'trabalhando' : 'fila',
      percentual: anda ? Math.min(90, Math.round((minRod / DURACAO_PADRAO) * 100) || 5) : 0,
      estado: anda ? `o robô está nela (pasta ${t.pasta || '?'}), há ${minRod} min` : 'na fila do robô',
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

// Pasta de dados da fila: a mesma que o painel mostra (painel/robo.mjs pastasRobo: PAINEL_ROBO_DADOS, "robo.dados" do
// projetos.json, local/robo). Sem essa configuração, vale ROBO_DADOS (a do próprio robô, robo/caminhos.mjs).
// Sem a pasta painel/ (cópia só de ferramentas/), cai em ROBO_DADOS ou local/robo.
let pastasRobo = null
try { ({ pastasRobo } = await import('../painel/robo.mjs')) } catch { /* sem a pasta painel/ */ }

/** Pasta de dados do robô (onde ficam FILA_ATUAL.md e estado/robo_status.json). */
export function pastaDadosFila(raiz = RAIZ) {
  const padrao = resolve(raiz, 'local', 'robo')
  const doRobo = process.env.ROBO_DADOS ? resolve(process.env.ROBO_DADOS) : null
  if (resolve(raiz) !== resolve(RAIZ)) return process.env.PAINEL_ROBO_DADOS ? resolve(process.env.PAINEL_ROBO_DADOS) : doRobo || padrao
  let doPainel = null
  try { doPainel = pastasRobo ? resolve(pastasRobo().dados) : null } catch { doPainel = null }
  if (doPainel && (doPainel !== padrao || !doRobo)) return doPainel
  return doRobo || padrao
}

/** Lê um JSON opcional: ausente = padrão; existe mas ilegível ou quebrado = lança erro (com o motivo). */
function lerJsonOpcional(arq, padrao, nome) {
  let bruto
  try { bruto = readFileSync(arq, 'utf8') } catch (e) { if (e.code === 'ENOENT') return padrao; throw new Error(`não consegui ler ${nome} (${e.code || e.message})`) }
  try { return JSON.parse(bruto.replace(/^\uFEFF/, '')) } catch { throw new Error(`${nome} quebrado ou em escrita`) }
}

function gravar(saida, painel, mtimeAntigo = null) {
  writeFileSync(saida + '.tmp', JSON.stringify(painel, null, 2)); renameSync(saida + '.tmp', saida)
  // painel marcado como desatualizado mantém a hora antiga: senão a tarefa "trabalhando" pareceria viva
  if (mtimeAntigo) { try { utimesSync(saida, new Date(), mtimeAntigo) } catch { /* só a hora */ } }
}

/**
 * Lê tudo, calcula e grava o painel.json. Devolve o painel. Se alguma leitura falhar, mantém o painel.json
 * anterior com "desatualizado": true e "erro": "dados desatualizados: <motivo>" (sem a hora do arquivo mudar).
 */
export function atualizarAndamento({ raiz = RAIZ, dados = pastaDadosFila(raiz), agora = new Date() } = {}) {
  const prog = join(raiz, 'local', 'progresso')
  const saida = join(prog, 'painel.json')
  const arqFila = join(dados, 'FILA_ATUAL.md')
  try {
    let fila = []
    try { fila = lerFila(readFileSync(arqFila, 'utf8')) } catch (e) {
      // sem a pasta do robô = este projeto não usa o robô; com a pasta e sem a fila = algo errado
      if (e.code !== 'ENOENT' || existsSync(dados)) throw new Error(e.code === 'ENOENT' ? `fila do robô não encontrada (${arqFila})` : `não consegui ler a fila do robô (${e.code || e.message})`)
    }
    const manual = lerJsonOpcional(join(prog, 'andamento-fonte.json'), { tarefas: [], marcos: [] }, 'andamento-fonte.json')
    const status = lerJsonOpcional(join(dados, 'estado', 'robo_status.json'), null, 'robo_status.json')
    const painel = montarPainel(montarFonte({ manual: manual || {}, fila, status, agora: agora.getTime() }), { agora })
    painel.concluidas = concluidasDe({ manual: manual || {}, fila })
    painel.geral = geralDe(painel.concluidas, painel.tarefas)
    gravar(saida, painel)
    return painel
  } catch (e) {
    const erro = `dados desatualizados: ${e.message}`
    let antigo = null, mtime = null
    try { antigo = JSON.parse(readFileSync(saida, 'utf8').replace(/^\uFEFF/, '')); mtime = statSync(saida).mtime } catch { antigo = null }
    const painel = antigo && typeof antigo === 'object' && !Array.isArray(antigo)
      ? { ...antigo, desatualizado: true, erro, erro_desde: antigo.erro_desde || agora.toISOString() }
      : { tarefas: [], marcos: [], concluidas: 0, geral: 0, desatualizado: true, erro, erro_desde: agora.toISOString() }
    try { gravar(saida, painel, mtime) } catch { /* sem como gravar: devolve o aviso mesmo assim */ }
    return painel
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const p = atualizarAndamento()
  console.log(p.desatualizado ? `painel.json NÃO atualizado: ${p.erro}` : `painel.json atualizado: ${p.tarefas.length} tarefas, ${p.tarefas.filter((t) => t.situacao === 'trabalhando').length} trabalhando`)
}
