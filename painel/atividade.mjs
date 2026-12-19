/*
 * Atividade das sessões do Claude, lida dos eventos que os ganchos (hooks) gravam em
 * <pasta de atividade>\eventos.jsonl (e eventos-AAAA-MM-DD.jsonl, o de ontem). Mostra no painel:
 *   (a) sessões e subagentes esperando aprovação;
 *   (b) duas sessões (ou dois subagentes) ativos na mesma pasta;
 *   (c) push, PR ou merge feito (ou tentado) por sessão que não é a de controle;
 *   (d) quem está trabalhando agora, em árvore sessão → subagentes, com a linha do _progresso;
 *   (e) "sem resposta / interrompido": sem evento há fantasmaMin minutos, ou sessão encerrada no meio;
 *   (f) os subagentes terminados hoje.
 *
 * SÓ LÊ arquivos de texto. Não executa comando nenhum (o único arquivo do painel que roda comando é
 * leitura.mjs) e não escreve nada. Os eventos ficam fora de qualquer git: podem ter nome de cliente.
 *
 * Onde estão os eventos (nenhum caminho desta máquina no código), nesta ordem:
 *   1. variável PAINEL_ATIVIDADE (a pasta);
 *   2. bloco "atividade" do projetos.json: { "pasta": "...", "fantasmaMin": 30,
 *      "controle": { "session_ids": [...], "cwdPrefixos": [...] }, "progresso": "..." };
 *   3. padrão: a pasta "_atividade" ao lado da pasta deste repositório.
 * Caminho relativo no projetos.json vale a partir da pasta do projetos.json. Lido de novo a cada pedido.
 * "controle" diz qual é a sessão de controle (a que pode enviar e juntar): por session_id ou pelo
 * começo da pasta em que ela roda. "progresso" (opcional) é a pasta dos arquivos de progresso; sem ele,
 * PAINEL_PROGRESSO ou "_progresso" ao lado deste repositório.
 */
import { readFileSync } from 'node:fs'
import { join, dirname, resolve, isAbsolute, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ARQ_PROJETOS, PASTA_PAINEL } from './projetos.mjs'
import { htmlGanchos } from './ganchos.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
const ESPERA = new Set(['permission_prompt', 'elicitation_dialog', 'agent_needs_input'])
const GIT_ALERTA = /^(git push|git merge|gh pr create|gh pr merge)\b/
const MIN = 60_000

/* ---------------- configuração ---------------- */
export function configAtividade(arquivo = ARQ_PROJETOS) {
  let cfg = {}
  let projetos = []
  let base = PASTA_PAINEL
  try {
    const j = JSON.parse(readFileSync(arquivo, 'utf8').replace(/^﻿/, ''))
    if (j?.atividade && typeof j.atividade === 'object') cfg = j.atividade
    projetos = Array.isArray(j?.projetos) ? j.projetos.filter((p) => p && typeof p.pasta === 'string' && p.pasta.trim()) : []
    base = dirname(resolve(arquivo))
  } catch { /* sem projetos.json: padrões */ }
  const doJson = (v) => (typeof v === 'string' && v.trim() ? (isAbsolute(v.trim()) ? resolve(v.trim()) : resolve(base, v.trim())) : null)
  const lista = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : [])
  const c = cfg.controle && typeof cfg.controle === 'object' ? cfg.controle : {}
  const min = Number(cfg.fantasmaMin)
  return {
    pasta: resolve(process.env.PAINEL_ATIVIDADE || doJson(cfg.pasta) || join(aqui, '..', 'local', 'atividade')),
    progresso: resolve(doJson(cfg.progresso) || process.env.PAINEL_PROGRESSO || join(aqui, '..', 'local', 'progresso')),
    fantasmaMin: Number.isFinite(min) && min > 0 ? min : 30,
    controle: { session_ids: lista(c.session_ids), cwdPrefixos: lista(c.cwdPrefixos) },
    controlePorProjeto: regrasPorProjeto(cfg.controlePorProjeto, projetos, lista),
  }
}

/* Regra: a sessão de controle de cada projeto é a que trabalha na pasta dele (cwdPrefixos = pastas do projeto,
   além de session_ids/cwdPrefixos escritos à mão). Projeto do projetos.json sem regra ganha uma automática. */
export function regrasPorProjeto(cfgRegras, projetos = [], lista = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : [])) {
  const regras = (Array.isArray(cfgRegras) ? cfgRegras : []).filter((r) => r && typeof r === 'object')
    .map((r) => ({ nome: typeof r.nome === 'string' ? r.nome : '', pastas: lista(r.pastas), repos: lista(r.repos), session_ids: lista(r.session_ids), cwdPrefixos: lista(r.cwdPrefixos) }))
  for (const p of projetos) {
    const raiz = normPasta(p.pasta)
    const r = regras.find((x) => x.pastas.some((q) => dentroDe(raiz, normPasta(q))))
    if (r) continue
    regras.push({ nome: typeof p.nome === 'string' && p.nome ? p.nome : basename(p.pasta), pastas: [p.pasta], repos: lista(p.repos), session_ids: [], cwdPrefixos: [] })
  }
  for (const r of regras) for (const q of r.pastas) if (!r.cwdPrefixos.some((c) => normPasta(c) === normPasta(q))) r.cwdPrefixos.push(q)
  return regras
}
/* Mesma pasta ou pasta dentro dela (sem confundir "Proj" com "Proj2"). Pasta terminada em "_" vale como começo de nome
   (ex.: "Projeto_" pega "Projeto_b1", as pastas irmãs de trabalho). */
const dentroDe = (p, base) => !!base && (p === base || p.startsWith(base + '\\') || (base.endsWith('_') && p.startsWith(base)))

const diaLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const normPasta = (p) => String(p || '').replace(/^\/([a-zA-Z])\//, '$1:/').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/* ---------------- leitura ---------------- */
/* eventos.jsonl + o arquivo de ontem (sessões que viram a noite). Linhas ruins são ignoradas.
   Devolve { eventos, achou }: achou = false quando nenhum dos dois arquivos existe. */
export function lerEventos(pasta, agora = new Date()) {
  const ontem = new Date(agora); ontem.setDate(ontem.getDate() - 1)
  const eventos = []
  let achou = false
  for (const nome of [`eventos-${diaLocal(ontem)}.jsonl`, 'eventos.jsonl']) {
    let txt
    try { txt = readFileSync(join(pasta, nome), 'utf8'); achou = true } catch { continue }
    for (const l of txt.split('\n')) {
      if (!l.trim()) continue
      try { const e = JSON.parse(l); if (e && typeof e.hora === 'string' && typeof e.session_id === 'string') eventos.push(e) } catch { /* ignora */ }
    }
  }
  eventos.sort((a, b) => (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : 0))
  return { eventos, achou }
}

/* Regra de controle do projeto que RECEBE o envio: a primeira cujo "pastas" é prefixo do destino (git -C,
   cd ou a pasta da sessão) ou cujo "repos" tem o "-R dono/repo" do gh. Sem regra: vale o controle geral. */
export function regraDoDestino(g, regras = []) {
  const alvo = normPasta(g.alvo || g.pasta)
  return regras.find((r) => (g.alvoRepo && r.repos.some((x) => x.toLowerCase() === g.alvoRepo.toLowerCase()))
    || (alvo && r.pastas.some((p) => p && dentroDe(alvo, normPasta(p))))) || null
}

export function ehControle(sessao, controle = {}) {
  if ((controle.session_ids || []).includes(sessao.id)) return true
  const p = normPasta(sessao.pasta)
  return (controle.cwdPrefixos || []).some((pre) => pre && dentroDe(p, normPasta(pre)))
}

/* Primeira linha do <progresso>\<projeto>.txt ("etapa 3 de 7 | ..."), ou null. */
function linhaProgresso(pastaProgresso, projeto) {
  if (!pastaProgresso || !projeto || /[\\/]|\.\./.test(projeto)) return null
  try { return readFileSync(join(pastaProgresso, `${projeto}.txt`), 'utf8').replace(/^﻿/, '').split(/\r?\n/)[0].slice(0, 200) || null } catch { return null }
}

/* ---------------- análise (nada aqui escreve em disco) ---------------- */
export function analisar(eventos, opcoes = {}) {
  const agora = opcoes.agora || new Date()
  const tAgora = agora.getTime()
  const limFantasma = (opcoes.fantasmaMin ?? 30) * MIN
  const controle = opcoes.controle || {}
  const hoje = diaLocal(agora)
  const sessoes = new Map()
  const gits = new Map()

  for (const e of eventos) {
    const t = Date.parse(e.hora)
    if (!(t <= tAgora)) continue
    let s = sessoes.get(e.session_id)
    if (!s) {
      s = { id: e.session_id, pasta: e.pasta, projeto: e.projeto, inicio: t, ultimo: t, ultimoPrincipal: null, encerrada: null, subagentes: new Map(), pendentes: [], esperando: new Map() }
      sessoes.set(e.session_id, s)
    }
    s.ultimo = t
    const fio = e.agent_id || 'principal'
    if (!e.agent_id) { s.ultimoPrincipal = { evento: e.evento, t }; if (e.pasta) { s.pasta = e.pasta; s.projeto = e.projeto } }

    // esperando aprovação: liga com PermissionRequest/Notification, desliga com qualquer outro evento do mesmo fio
    if (e.evento === 'PermissionRequest' || (e.evento === 'Notification' && ESPERA.has(e.descricao))) {
      if (!s.esperando.has(fio)) s.esperando.set(fio, { desde: t, ferramenta: e.ferramenta || e.descricao })
    } else if (e.evento !== 'Notification') s.esperando.delete(fio)
    if (e.evento === 'Notification' && e.descricao === 'idle_prompt') s.esperando.delete(fio)

    if (e.evento === 'SessionStart') s.encerrada = null
    if (e.evento === 'SessionEnd') { s.encerrada = t; s.esperando.clear() }
    if (e.evento === 'PreToolUse' && (e.ferramenta === 'Agent' || e.ferramenta === 'Task')) s.pendentes.push({ desc: e.descricao, tipo: e.agent_type, t })
    if (e.evento === 'SubagentStart' && e.agent_id) {
      const i = s.pendentes.findIndex((p) => p.tipo === e.agent_type && t - p.t < 2 * MIN)
      const p = i >= 0 ? s.pendentes.splice(i, 1)[0] : null
      s.subagentes.set(e.agent_id, { id: e.agent_id, tipo: e.agent_type, desc: p ? p.desc : null, inicio: t, ultimo: t, fim: null })
    } else if (e.agent_id) {
      let sub = s.subagentes.get(e.agent_id)
      if (!sub) { sub = { id: e.agent_id, tipo: e.agent_type, desc: null, inicio: t, ultimo: t, fim: null }; s.subagentes.set(e.agent_id, sub) }
      sub.ultimo = t
      if (e.evento === 'SubagentStop') { sub.fim = t; s.esperando.delete(e.agent_id) }
    }
    // git/gh que envia ou junta: agrupa Pre/Post pelo id do uso da ferramenta. O Post real vem só com "bash" na descrição:
    // o id do uso basta para fechar o par (senão todo comando 'feito' ficava como 'tentado').
    if (e.id_uso && /^(PostToolUse|PostToolUseFailure)$/.test(e.evento) && gits.has(e.id_uso)) gits.get(e.id_uso).estado = e.evento === 'PostToolUse' ? 'feito' : 'falhou'
    if (typeof e.descricao === 'string' && /^(PreToolUse|PostToolUse|PostToolUseFailure)$/.test(e.evento)) {
      const partes = e.descricao.split(' + ').filter((x) => GIT_ALERTA.test(x))
      if (partes.length) {
        const k = e.id_uso || `${e.session_id}|${e.hora}`
        const g = gits.get(k) || { sessao: e.session_id, agente: e.agent_id, acao: partes.join(' + '), t, estado: 'tentado (negado ou sem retorno)', alvo: e.alvo || e.pasta || null, alvoRepo: e.alvoRepo || null }
        if (e.evento === 'PostToolUse') g.estado = 'feito'
        if (e.evento === 'PostToolUseFailure') g.estado = 'falhou'
        gits.set(k, g)
      }
    }
  }

  // estado de cada sessão e subagente
  const lista = [...sessoes.values()].map((s) => {
    const subs = [...s.subagentes.values()].map((x) => {
      let estado = 'terminado'
      if (!x.fim) estado = (s.encerrada || tAgora - x.ultimo > limFantasma) ? 'sem resposta / interrompido' : 'rodando'
      return { ...x, estado, decorridoMs: (x.fim || tAgora) - x.inicio }
    })
    const esperando = [...s.esperando.entries()].map(([fio, w]) => ({ fio, ...w }))
    const rodandoSubs = subs.filter((x) => x.estado === 'rodando')
    let estado
    if (s.encerrada) estado = 'encerrada'
    else if (esperando.length) estado = 'esperando você'
    else if (rodandoSubs.length) estado = 'trabalhando'
    else if (s.ultimoPrincipal && s.ultimoPrincipal.evento === 'Stop') estado = 'parada'
    else if (tAgora - s.ultimo > limFantasma) estado = 'sem resposta / interrompido'
    else estado = 'trabalhando'
    return { id: s.id, pasta: s.pasta, projeto: s.projeto, inicio: s.inicio, ultimo: s.ultimo, fim: s.encerrada || ((estado === 'trabalhando' || estado === 'esperando você') ? tAgora : s.ultimo), estado, controle: ehControle(s, controle) || (opcoes.controlePorProjeto || []).some((r) => ehControle(s, r)), esperando, subagentes: subs }
  })

  // (a) esperando aprovação (a mais antiga primeiro)
  const esperando = lista.flatMap((s) => s.esperando.map((w) => {
    const sub = s.subagentes.find((x) => x.id === w.fio)
    return { sessao: s.id, projeto: s.projeto, pasta: s.pasta, quem: sub ? `subagente: ${sub.desc || sub.tipo}` : 'sessão', ferramenta: w.ferramenta, desde: w.desde, haMs: tAgora - w.desde }
  })).sort((a, b) => b.haMs - a.haMs)

  // (b) conflito de pasta: agora (ativas) e o histórico de hoje (sobreposição)
  const ativas = lista.filter((s) => s.estado === 'trabalhando' || s.estado === 'esperando você')
  const porPasta = new Map()
  for (const s of ativas) { const k = normPasta(s.pasta); porPasta.set(k, [...(porPasta.get(k) || []), s]) }
  const conflitos = []
  for (const grupo of porPasta.values()) if (grupo.length > 1) conflitos.push({ tipo: 'sessões', pasta: grupo[0].pasta, projeto: grupo[0].projeto, quem: grupo.map((s) => s.id) })
  for (const s of ativas) {
    const rod = s.subagentes.filter((x) => x.estado === 'rodando')
    if (!s.controle && rod.length > 1) conflitos.push({ tipo: 'subagentes da mesma sessão', pasta: s.pasta, projeto: s.projeto, quem: rod.map((x) => `${s.id.slice(0, 8)}/${x.desc || x.tipo}`) })
  }
  const sobreposicoesHoje = []
  const deHoje = lista.filter((s) => diaLocal(new Date(s.fim)) === hoje)
  for (let i = 0; i < deHoje.length; i++) for (let j = i + 1; j < deHoje.length; j++) {
    const a = deHoje[i], b = deHoje[j]
    if (normPasta(a.pasta) !== normPasta(b.pasta)) continue
    const ini = Math.max(a.inicio, b.inicio), fim = Math.min(a.fim, b.fim)
    if (ini < fim) sobreposicoesHoje.push({ pasta: a.pasta, projeto: a.projeto, quem: [a.id, b.id], de: ini, ate: fim })
  }

  // (c) push/PR/merge fora da sessão de controle (hoje)
  const gitAlertas = [...gits.values()].filter((g) => diaLocal(new Date(g.t)) === hoje).map((g) => {
    const s = lista.find((x) => x.id === g.sessao)
    const regra = regraDoDestino(g, opcoes.controlePorProjeto || [])
    const controleOk = regra ? !!s && ehControle(s, regra) : !!s?.controle
    const deOutro = !!regra && !!s && (opcoes.controlePorProjeto || []).find((r) => r !== regra && ehControle(s, r))
    return { ...g, projeto: regra?.nome || s?.projeto, pasta: s?.pasta, controle: controleOk, regra: regra?.nome || null, outroProjeto: deOutro ? deOutro.nome : null }
  }).filter((g) => !g.controle).sort((a, b) => b.t - a.t)

  // (d) trabalhando agora (árvore) e (e) fantasmas
  // Só quem está trabalhando AGORA. Sessão encerrada (ou muda há horas) com subagente que nunca avisou o fim ficava para sempre
  // na lista de ativas; agora ela aparece só em "sem resposta / interrompido", e some de lá depois de um dia.
  const trabalhando = lista.filter((s) => s.estado === 'trabalhando' || s.estado === 'esperando você')
    .map((s) => ({ ...s, progresso: linhaProgresso(opcoes.pastaProgresso, s.projeto), decorridoMs: tAgora - s.inicio,
      subagentes: s.subagentes.filter((x) => x.estado === 'rodando') }))
  const FANTASMA_MAX_MS = 24 * 60 * MIN
  const fantasmas = [
    ...lista.filter((s) => s.estado === 'sem resposta / interrompido').map((s) => ({ tipo: 'sessão', sessao: s.id, projeto: s.projeto, pasta: s.pasta, desc: null, semEventoMs: tAgora - s.ultimo })),
    ...lista.flatMap((s) => s.subagentes.filter((x) => x.estado === 'sem resposta / interrompido').map((x) => ({ tipo: 'subagente', sessao: s.id, projeto: s.projeto, pasta: s.pasta, desc: x.desc || x.tipo, semEventoMs: tAgora - x.ultimo }))),
  ].filter((f) => f.semEventoMs < FANTASMA_MAX_MS)

  // (f) terminados hoje
  const terminados = lista.flatMap((s) => s.subagentes.filter((x) => x.fim && diaLocal(new Date(x.fim)) === hoje).map((x) => ({ sessao: s.id, projeto: s.projeto, pasta: s.pasta, desc: x.desc || x.tipo, tipo: x.tipo, inicio: x.inicio, fim: x.fim, duracaoMs: x.fim - x.inicio })))
    .sort((a, b) => b.fim - a.fim)
  const encerradas = lista.filter((s) => s.estado === 'encerrada' && diaLocal(new Date(s.fim)) === hoje)

  return {
    agora: tAgora, porSessao: lista.map((s) => ({ projeto: s.projeto, pasta: s.pasta, ultimo: s.ultimo })),
    esperando, conflitos, sobreposicoesHoje, gitAlertas, trabalhando, fantasmas,
    terminadosHoje: terminadosResumo(terminados, encerradas),
  }
}
function terminadosResumo(itens, encerradas) {
  return { quantidade: itens.length, totalMs: itens.reduce((n, x) => n + x.duracaoMs, 0), sessoesEncerradas: encerradas.length, encerradas, itens }
}

/* Última atividade de um item de "Trabalhando agora": a mais recente entre a hora escrita no item (ms, ou null) e o último
   evento das sessões daquele projeto (nome do projeto ou pasta no caminho da sessão). parado = mais de 60 min sem atividade.
   Ter dado Stop NÃO faz o item sumir (isso só acontece quando está ligado a PR/branch/pasta já na main: ligacao.mjs). */
export const MIN_PARADO = 60
export function situacaoTarefa(t, ativ, agora = Date.now()) {
  const nome = String(t?.pasta || '').trim().toLowerCase()
  const ini = Number.isFinite(t?.inicio) ? t.inicio : null
  const sessoes = nome && ativ && Array.isArray(ativ.porSessao)
    ? ativ.porSessao.filter((s) => String(s.projeto || '').toLowerCase() === nome || normPasta(s.pasta).split('\\').includes(nome)) : []
  const ultimoEvento = sessoes.reduce((m, s) => Math.max(m, s.ultimo || 0), 0)
  const ultima = Math.max(ini || 0, ultimoEvento) || null
  return { ultima, parado: ultima != null && agora - ultima > MIN_PARADO * MIN }
}

/* Só o que é de um projeto do projetos.json: o campo "projeto" do evento é o nome da pasta do projeto
   (primeiro nível abaixo da raiz dos projetos), ou a pasta da sessão fica dentro da pasta do projeto. */
export function doProjeto(projeto) {
  const chave = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const nomes = new Set([chave(basename(projeto.pasta)), chave(projeto.apelido)].filter(Boolean))
  const raiz = normPasta(projeto.pasta)
  return (x) => nomes.has(chave(x?.projeto)) || (!!x?.pasta && (normPasta(x.pasta) === raiz || normPasta(x.pasta).startsWith(raiz + '\\')))
}
export function filtrar(r, teste) {
  if (!r || r.ausente || r.erro) return r
  const t = r.terminadosHoje
  return {
    ...r,
    esperando: r.esperando.filter(teste), conflitos: r.conflitos.filter(teste), sobreposicoesHoje: r.sobreposicoesHoje.filter(teste),
    gitAlertas: r.gitAlertas.filter(teste), trabalhando: r.trabalhando.filter(teste), fantasmas: r.fantasmas.filter(teste),
    terminadosHoje: terminadosResumo(t.itens.filter(teste), t.encerradas.filter(teste)),
  }
}

/* Tudo junto, com a configuração do projetos.json. Sem arquivo de eventos: { ausente: true }. */
export function lerAtividade({ agora = new Date(), arquivo } = {}) {
  const cfg = configAtividade(arquivo)
  try {
    const { eventos, achou } = lerEventos(cfg.pasta, agora)
    if (!achou) return { ausente: true, pasta: cfg.pasta }
    return { ...analisar(eventos, { agora, fantasmaMin: cfg.fantasmaMin, controle: cfg.controle, controlePorProjeto: cfg.controlePorProjeto, pastaProgresso: cfg.progresso }), pasta: cfg.pasta, fantasmaMin: cfg.fantasmaMin }
  } catch (e) { return { erro: e.message, pasta: cfg.pasta } }
}

/* ---------------- HTML (classes do CSS do painel; tudo que vem dos eventos passa por esc) ---------------- */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export function duracao(ms) {
  const m = Math.floor(ms / MIN)
  if (m < 1) return `${Math.max(0, Math.round(ms / 1000))} s`
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}
const curto = (id) => esc(String(id || '').slice(0, 8))
const hora = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const semDados = (r) => (r.erro ? `Não deu para ler a atividade das sessões (${esc(r.erro)}).` : 'sem dados de atividade')

/* (a) itens para o topo de "Esperando por você" (li.esp, como os outros itens da seção). */
export function itensAprovacao(r, { comProjeto = true } = {}) {
  if (!r || r.ausente || r.erro) return []
  return r.esperando.map((w) => `<li class="esp"><span class="chip blq">Aprovação</span>
      <div><b>${comProjeto ? `${esc(w.projeto)} · ` : ''}${esc(w.quem)}</b> pede para usar <code>${esc(w.ferramenta)}</code> <span class="idade${w.haMs > 10 * MIN ? ' velha' : ''}">há ${duracao(w.haMs)}</span>
      <div class="resp">Sessão ${curto(w.sessao)} · <code>${esc(w.pasta)}</code></div>
      <div class="resp">Resposta esperada: <b>aprovar ou negar na própria sessão</b></div></div></li>`)
}

/* (b) e (c): itens para a lista de alertas (li.grave = vermelho; li sem classe = amarelo). */
export function itensAlerta(r, { comProjeto = true } = {}) {
  if (!r || r.ausente || r.erro) return []
  const proj = (x) => (comProjeto && x.projeto ? `${esc(x.projeto)} · ` : '')
  const conf = r.conflitos.map((c) => `<li class="grave"><b>${proj(c)}${c.tipo === 'sessões' ? 'Duas sessões ativas na mesma pasta' : 'Subagentes ativos na mesma pasta'}</b> — <code>${esc(c.pasta)}</code>: ${c.quem.map(curto).join(', ')}. Uma pode desfazer o trabalho da outra.</li>`)
  // Um alerta por sessão (e por projeto), não um por comando: a mesma sessão enviando 9 vezes era a mesma frase 9 vezes.
  const grupos = new Map()
  for (const g of r.gitAlertas) {
    const k = `${g.projeto || ''}|${g.sessao}|${g.outroProjeto || ''}`
    if (!grupos.has(k)) grupos.set(k, [])
    grupos.get(k).push(g)
  }
  const umGit = (g) => `<code>${esc(g.acao)}</code> · ${esc(g.estado)}${g.agente ? ' (subagente)' : ''} · às ${hora(g.t)}`
  const git = [...grupos.values()].map((gs) => {
    const ult = gs.reduce((a, b) => (b.t > a.t ? b : a)), feitos = gs.filter((g) => g.estado === 'feito').length
    const grave = gs.some((g) => g.outroProjeto && g.estado === 'feito')
    const titulo = `${feitos ? 'Push/PR/merge feito' : 'Push/PR/merge tentado'} ${ult.outroProjeto ? `pela sessão de outro projeto (${esc(ult.outroProjeto)})` : 'fora da sessão de controle'}`
    if (gs.length === 1) return `<li class="${grave ? 'grave' : 'leve'}"><b>${proj(ult)}${titulo}</b> — ${umGit(ult)} · sessão ${curto(ult.sessao)}</li>`
    return `<li class="${grave ? 'grave' : 'leve'}"><b>${proj(ult)}${titulo}</b> — sessão ${curto(ult.sessao)} · ${gs.length} vezes hoje (${feitos} feito${feitos === 1 ? '' : 's'}; a última às ${hora(ult.t)})<details><summary>ver cada uma</summary><ul>${[...gs].sort((a, b) => b.t - a.t).map((g) => `<li>${umGit(g)}</li>`).join('')}</ul></details></li>`
  })
  return [...conf, ...git]
}

/* (d), (e) e (f): o bloco "Sessões do Claude". */
export function blocoSessoes(r, { comProjeto = true, titulo = 'h3', volta = '/' } = {}) {
  const T = (t, n = '') => `<${titulo}>${t}${n ? ` <span class="n">${n}</span>` : ''}</${titulo}>`
  if (!r || r.ausente || r.erro) return `${T('Sessões do Claude')}<p class="vazio">${semDados(r || {})}</p>${htmlGanchos(volta)}`
  const proj = (x) => (comProjeto && x.projeto ? `<b>${esc(x.projeto)}</b> · ` : '')
  const ESTADO = { 'trabalhando': 'ok', 'esperando você': 'blq', 'sem resposta / interrompido': 'pen', 'parada': 'pen', 'encerrada': 'pen' }
  const arvore = r.trabalhando.length ? `<ul class="arvore">${r.trabalhando.map((s) => `<li><div class="lin">${proj(s)}sessão <code>${curto(s.id)}</code> <span class="chip ${ESTADO[s.estado] || 'pen'}">${esc(s.estado)}</span>${s.controle ? ' <span class="chip ac">controle</span>' : ''} <span class="mut">· começou há ${duracao(s.decorridoMs)} · <code>${esc(s.pasta)}</code></span></div>
      ${s.progresso ? `<div class="lin mut">${esc(s.progresso)}</div>` : ''}
      ${s.subagentes.length ? `<ul>${s.subagentes.map((x) => `<li class="${x.estado === 'rodando' ? '' : 'mut'}">└ ${esc(x.desc || '(sem descrição)')} <span class="mut">· ${esc(x.tipo || '?')} · ${duracao(x.decorridoMs)}</span> <span class="chip ${x.estado === 'rodando' ? 'ok' : 'pen'}">${esc(x.estado)}</span></li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>`
    : '<p class="vazio">Nenhuma sessão trabalhando agora.</p>'
  const fant = r.fantasmas.length ? `${T('Sem resposta / interrompido', `(sem evento há ${esc(r.fantasmaMin ?? 30)} min, ou sessão encerrada no meio)`)}<ul>${r.fantasmas.map((f) => `<li class="mut">${proj(f)}${esc(f.tipo)}${f.desc ? ` ${esc(f.desc)}` : ''} · sessão <code>${curto(f.sessao)}</code> · <span class="chip pen">sem resposta / interrompido</span> sem evento há ${duracao(f.semEventoMs)}</li>`).join('')}</ul>` : ''
  const t = r.terminadosHoje
  const term = `<details class="terminados"><summary>Terminados hoje: ${t.quantidade} subagente${t.quantidade === 1 ? '' : 's'} · ${duracao(t.totalMs)} no total · ${t.sessoesEncerradas} sess${t.sessoesEncerradas === 1 ? 'ão encerrada' : 'ões encerradas'}</summary>
    ${t.itens.length ? `<ul>${t.itens.map((x) => `<li>${proj(x)}${esc(x.desc)} <span class="mut">· ${esc(x.tipo || '?')} · ${duracao(x.duracaoMs)} · terminou às ${hora(x.fim)}</span></li>`).join('')}</ul>` : '<p class="vazio">Nenhum subagente terminou hoje.</p>'}</details>`
  const sobre = r.sobreposicoesHoje.length ? `<details><summary>Hoje houve ${r.sobreposicoesHoje.length} sobreposição(ões) de sessões na mesma pasta</summary><ul>${r.sobreposicoesHoje.map((o) => `<li>${proj(o)}${curto(o.quem[0])} e ${curto(o.quem[1])} das ${hora(o.de)} às ${hora(o.ate)} · <code>${esc(o.pasta)}</code></li>`).join('')}</ul></details>` : ''
  return `${T('Sessões do Claude', `(${r.trabalhando.length} ativa${r.trabalhando.length === 1 ? '' : 's'}, lidas dos ganchos)`)}${arvore}${fant}${term}${sobre}${htmlGanchos(volta)}`
}

export const CSS_ATIVIDADE = `
.arvore>li{padding:7px 0}.arvore ul{margin:3px 0 0 14px}.arvore ul li{border:0;padding:2px 0}
details.terminados{margin-top:6px}`
