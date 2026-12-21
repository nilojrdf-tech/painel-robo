/*
 * Estado do robô, numa fonte só: o painel (todas as páginas) e a tela da fila de tarefas mostram a MESMA
 * barra de cima, montada aqui. Só lê arquivos (não roda nada, não grava nada).
 *
 * Quatro estados, nesta prioridade (o primeiro que valer ganha):
 *   trabalhando  a fila está executando uma tarefa (status "rodando" com processo vivo) OU o gerente está
 *                numa rodada (arquivo local/gerente/RODANDO-<apelido> com o PID de quem roda, ver
 *                gerente_rodada.mjs; PID morto = não está rodando);
 *   precisa      há itens "esperando por você" e nada rodando;
 *   ligado       a fila está ativa ou algum gerente está ligado;
 *   pausado      fila pausada (arquivo PAUSAR) e gerente pausado em todos os projetos (ou sem projeto com gerente).
 *
 * "Esperando por você": UMA regra, UMA fonte (esta lista, est.itens), que todas as telas usam:
 *   SUAS    = o dono precisa decidir: itens "Esperando" dos CONTROLE.md + perguntas do gerente de hoje
 *             + cartões do chat aguardando + aprovações pendentes das sessões do Claude (ganchos);
 *   NO TOTAL = suas + tarefas da fila esperando revisão ([~]) ou travadas ([!]).
 * est.esperando = suas; est.total = no total; est.porProjeto[apelido] = o mesmo par, só do projeto.
 * Texto padrão: "4 suas, 8 no total" (textoPar).
 *
 * A barra copia o modelo aprovado (logo por estado, medidas, cores, tempos e textos); só o tema escuro
 * troca fundo, borda e texto. Clicar no logo abre o resumo do gerente (sem script: caixa de seleção + rótulo).
 */
import { existsSync, readFileSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pastasRobo } from './robo.mjs'
import { lerProjetos, absolutoNoProjeto } from './projetos.mjs'
import { lerControle } from './gerente.mjs'
import { lerResolvidos, chaveAviso, avaliarAviso } from './avisos.mjs'
import { execFile } from 'node:child_process'
import { PASTA_GERENTE, lerTrabalhoDoDia, historicoCusto, deveRodarAgora, HORA_GERENTE } from './gerente_rodada.mjs'
import { gerentePausado, resumoDoDia, lerDecisoes, MAX_POR_DIA } from './gerente_auto.mjs'
import { CSS_CHAT, botaoChatHtml, painelChatHtml, lerCartoes, estadoDoCartao, pastaChat } from './chat.mjs'
import { lerAtividade, doProjeto } from './atividade.mjs'
import { lerPagina } from './implantacao.mjs'
import { lerFasesEDecisoes } from './implantacao.mjs'
import { mesmaDecisao } from './simples.mjs'
import { contarAoVivo } from './ao_vivo.mjs'
import { perguntasPendentes } from './pergunta_feita.mjs'

const hojeISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const lerJSON = (arq) => { try { return JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, '')) } catch { return null } }
const vivo = (pid) => { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
const lerTexto = (arq) => { try { return existsSync(arq) ? readFileSync(arq, 'utf8') : '' } catch { return '' } }

export const MIN_ENTRE_RODADAS = 30
const HORA_FIM = 19

/** Arquivo que diz "o gerente deste projeto está numa rodada agora" (conteúdo: JSON com o PID). */
export const arquivoRodando = (apelido, pasta = PASTA_GERENTE) => join(pasta, `RODANDO-${apelido}`)
export function gerenteRodando(apelido, { pasta = PASTA_GERENTE } = {}) {
  const j = lerJSON(arquivoRodando(apelido, pasta))
  return j && vivo(Number(j.pid)) ? j : null
}

/** Linhas da fila: só o que a barra precisa (estado, id, descrição curta, pasta). */
function lerFilaResumo(arq) {
  const tarefas = []
  for (const l of lerTexto(arq).split(/\r?\n/)) {
    const m = /^\s*- \[([ x~!])\]\s*(.*)$/i.exec(l)
    if (!m) continue
    const partes = m[2].split('|').map((s) => s.trim())
    const campo = (n) => { const p = partes.find((x) => x.toLowerCase().startsWith(n.toLowerCase() + ':')); return p ? p.slice(n.length + 1).trim() : '' }
    tarefas.push({ id: partes[0], status: m[1].toLowerCase(), pasta: campo('Pasta'),
      descricao: partes.filter((p, i) => i > 1 && !/^\w+:/.test(p)).join(' | ') })
  }
  return tarefas
}

/** Primeira frase, curta, para caber na barra. */
function curto(texto, max = 80) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim()
  const f = /^(.{12,}?[.:;])(\s|$)/.exec(t)
  const base = f && f[1].length <= max ? f[1].replace(/[.:;]$/, '') : t
  return base.length > max ? base.slice(0, max - 1).trimEnd() + '…' : base
}

/** Projeto (do projetos.json) de uma pasta de tarefa, ou null. */
function projetoDe(pasta, lista) {
  const p = semAcento(pasta)
  if (!p) return null
  return lista.find((x) => [x.apelido, x.nome].some((n) => { const k = semAcento(n).replace(/[^a-z0-9]/g, ''); return k && p.replace(/[^a-z0-9]/g, '').startsWith(k) })) || null
}

/** Nome do projeto de uma pasta de tarefa ("Projeto/pasta" ou "Projeto_algo"): o do projetos.json que casa. */
function projetoDaPasta(pasta, lista) {
  const p = semAcento(pasta)
  if (!p) return ''
  const pj = lista.find((x) => [x.apelido, x.nome].some((n) => { const k = semAcento(n).replace(/[^a-z0-9]/g, ''); return k && p.replace(/[^a-z0-9]/g, '').startsWith(k) }))
  return pj ? pj.nome : String(pasta).split(/[\\/]/)[0]
}

const util = (d) => d.getDay() !== 0 && d.getDay() !== 6
/** Milissegundos até a próxima rodada do gerente (regra do gerente: 8h do dia útil, ou 30 min depois da última
    rodada quando a fila está vazia, das 8h às 19h). null = nenhum gerente ligado. */
export function msAteProximaRodada(agora, projetos, { filaVazia = false, pasta = PASTA_GERENTE } = {}) {
  let melhor = null
  const cand = (ms) => { if (melhor == null || ms < melhor) melhor = ms }
  for (const p of projetos) {
    const r = lerTrabalhoDoDia(p.apelido, { pasta, agora })
    const jaAuto = !!r?.automaticaHoje
    if (deveRodarAgora(agora, jaAuto)) { cand(0); continue }
    const d = new Date(agora); d.setHours(HORA_GERENTE, 0, 0, 0)
    while (d <= agora || !util(d)) { d.setDate(d.getDate() + 1); d.setHours(HORA_GERENTE, 0, 0, 0) }
    cand(d - agora)
    if (filaVazia && p.gerenteAuto && util(agora) && agora.getHours() >= 8 && agora.getHours() < HORA_FIM) {
      const ult = r?.quando ? Date.parse(r.quando) : NaN
      const quando = Number.isFinite(ult) ? ult + MIN_ENTRE_RODADAS * 60000 : agora.getTime()
      if (new Date(quando).getHours() < HORA_FIM) cand(Math.max(0, quando - agora.getTime()))
    }
  }
  return melhor
}
export function textoEspera(ms) {
  const min = Math.max(1, Math.ceil(ms / 60000))
  if (ms <= 0) return 'instantes'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

/* Números das entregas (PRs) já juntadas na versão oficial de cada projeto (últimos 30 dias, "(#65)" no assunto do commit).
   Lido em SEGUNDO PLANO (git log é lento em repositório grande e, síncrono, congelava o servidor): devolve o que já foi lido
   (null na 1ª vez, e o aviso só some na página seguinte) e renova no máximo a cada 5 min. */
const juntadasPorPasta = new Map()
function entregasJuntadas(p) {
  const c = juntadasPorPasta.get(p.pasta)
  if ((!c || Date.now() - c.t > 5 * 60_000) && !c?.lendo && p.pasta && existsSync(p.pasta)) {
    juntadasPorPasta.set(p.pasta, { ...(c || { t: 0, nums: null }), lendo: true })
    const desde = new Date(Date.now() - 30 * 86400000).toISOString()
    execFile('git', ['-C', p.pasta, 'log', 'origin/main', `--since=${desde}`, '--format=%s', '-n', '200'], { encoding: 'utf8', timeout: 15000, windowsHide: true }, (e, saida) => {
      const nums = new Set()
      if (!e) for (const m of String(saida).matchAll(/#(\d+)\b/g)) nums.add(Number(m[1]))
      juntadasPorPasta.set(p.pasta, { t: Date.now(), nums: e ? (c?.nums ?? null) : (nums.size ? nums : null) })
    })
  }
  return c?.nums ?? null
}

/**
 * O estado do robô. Tudo opcional (os testes passam pastas temporárias):
 *   agora, dados (pasta de dados da fila), pastaGerente, lista (projetos do projetos.json).
 */
export function estadoRobo({ agora = new Date(), dados = pastasRobo().dados, pastaGerente = PASTA_GERENTE, lista = lerProjetos().lista, atividade, pastaDoChat, entregas, aoVivo } = {}) {
  const gerentes = lista.filter((p) => p.gerente)
  // --- fila
  const filaPausada = existsSync(join(dados, 'PAUSAR'))
  const status = lerJSON(join(dados, 'estado', 'robo_status.json'))
  const filaRodando = !!status && status.estado === 'rodando' && vivo(Number(status.pid))
  const tarefas = lerFilaResumo(join(dados, 'FILA_ATUAL.md'))
  const pendentes = tarefas.filter((t) => t.status === ' ').length
  const naFila = tarefas.find((t) => t.id === status?.tarefa)
  // --- gerente (por projeto)
  const projetos = gerentes.map((p) => {
    const op = { pasta: pastaGerente, agora }
    const dia = resumoDoDia(p, op)
    const custoHoje = historicoCusto(p.apelido, { pasta: pastaGerente, dias: 1 }).find((c) => c.dia === hojeISO(agora))
    return { apelido: p.apelido, nome: p.nome, auto: !!p.gerenteAuto, pausado: gerentePausado(p.apelido, { pasta: pastaGerente }),
      rodando: gerenteRodando(p.apelido, { pasta: pastaGerente }), postasHoje: dia.postas, limite: MAX_POR_DIA, respondidas: dia.respondidas,
      custoUSD: custoHoje?.custoUSD ?? dia.custoUSD ?? 0 }
  })
  const decisoes = lerDecisoes({ pasta: pastaGerente }).filter((d) => hojeISO(new Date(d.quando)) === hojeISO(agora)).slice(-6).reverse()
  // --- esperando você (a lista única; os números saem dela)
  const itens = []
  const mais = (i) => itens.push({ proj: '', ...i })
  for (const p of lista) {
    let c = []; try { c = lerControle(lerTexto(absolutoNoProjeto(p, p.controle))).esperando } catch { /* sem controle */ }
    // Aviso que já não vale some da tela (nada muda no CONTROLE.md): marcado "Já resolvi", item [x], ou pedido de juntar
    // uma entrega que já está na versão oficial. A chave é a mesma da tela antiga (painel/avisos.mjs), então a marca vale nas duas.
    const marcas = lerResolvidos()
    const juntados = entregasJuntadas(p)
    for (const bruto of c) {
      if (/^\[x\]/i.test(bruto)) continue
      const t = String(bruto).replace(/^\[ \]\s*/, '').replace(/\s*Resposta esperada:\s*.+$/i, '')
      const chave = chaveAviso(p.apelido, t)
      if (marcas[chave]) continue
      const av = avaliarAviso({ titulo: t, texto: '' }, { agora: agora.getTime(), juntados })
      if (av.esconder) continue
      mais({ proj: p.apelido, tipo: 'decisão', suas: true, texto: String(bruto), chave, titulo: t, velha: av.velha })
    }
    // Decisão que existe só na página de gráficos (não repetida no CONTROLE.md): entra na contagem também.
    for (const d of decisoesDaPagina.get(p.apelido) || []) {
      if (c.some((b) => mesmaDecisao({ titulo: String(b).replace(/^\[ \]\s*/, '') }, d) >= 0.75)) continue
      const chave = chaveAviso(p.apelido, d.titulo, d.texto || '')
      if (marcas[chave]) continue
      const av = avaliarAviso({ titulo: d.titulo, texto: d.texto || '' }, { agora: agora.getTime(), juntados })
      if (av.esconder) continue
      mais({ proj: p.apelido, tipo: 'decisão', suas: true, texto: d.titulo, chave, titulo: d.titulo, velha: av.velha })
    }
    if (p.gerente) for (const q of (() => { const g = lerTrabalhoDoDia(p.apelido, { pasta: pastaGerente, agora }); return g ? perguntasPendentes(g.perguntas, p, g.quando, entregas ? { entregas: entregas(p) } : {}) : [] })()) mais({ proj: p.apelido, tipo: 'pergunta', suas: true, texto: String(q.texto || '') })
  }
  let cartoes = {}; try { cartoes = lerCartoes(pastaDoChat) } catch { /* sem chat */ }
  for (const c of Object.values(cartoes)) {
    if (!c || !c.acao || estadoDoCartao(c, agora) !== 'aguardando') continue
    const ap = c.projeto || (c.conversa && c.conversa !== 'geral' ? c.conversa : '')
    mais({ proj: lista.some((p) => p.apelido === ap) ? ap : '', tipo: 'cartão', suas: true, texto: String(c.descricao || ''), id: c.id })
  }
  let ativ = atividade; if (ativ === undefined) { try { ativ = lerAtividade({ agora }) } catch { ativ = null } }
  for (const w of ativ?.esperando || []) {
    const p = lista.find((x) => doProjeto(x)(w))
    mais({ proj: p?.apelido || '', tipo: 'aprovação', suas: true, sessao: String(w.sessao || ''), ferramenta: String(w.ferramenta || ''), haMs: w.haMs })
  }
  for (const t of tarefas) {
    if (t.status !== '~' && t.status !== '!') continue
    mais({ proj: projetoDe(t.pasta, lista)?.apelido || '', tipo: t.status === '~' ? 'revisão' : 'travou', suas: false, id: t.id, texto: t.descricao })
  }
  const partes = { controle: 0, perguntas: 0, cartoes: 0, aprovacoes: 0, revisao: 0, travadas: 0 }
  const CH = { 'decisão': 'controle', pergunta: 'perguntas', 'cartão': 'cartoes', 'aprovação': 'aprovacoes', 'revisão': 'revisao', travou: 'travadas' }
  const porProjeto = {}
  for (const p of lista) porProjeto[p.apelido] = { suas: 0, total: 0 }
  for (const i of itens) {
    partes[CH[i.tipo]]++
    if (i.proj && porProjeto[i.proj]) { porProjeto[i.proj].total++; if (i.suas) porProjeto[i.proj].suas++ }
  }
  const suas = itens.filter((i) => i.suas).length, total = itens.length
  const esperando = suas

  const gerenteAgora = projetos.find((p) => p.rodando)
  let nVivo = aoVivo; if (nVivo === undefined) { try { nVivo = contarAoVivo({ lista, atividade: ativ, agora: agora.getTime() }) } catch { nVivo = 0 } }
  const trabalhando = filaRodando || !!gerenteAgora || nVivo > 0
  const gerenteLigado = projetos.some((p) => !p.pausado)
  const tarefasHoje = projetos.reduce((s, p) => s + p.postasHoje, 0)
  let estado, agoraTexto = ''
  if (trabalhando) {
    estado = 'trabalhando'
    agoraTexto = filaRodando
      ? `${curto(status.descricao || naFila?.descricao || status.tarefa || 'uma tarefa da fila')} (${projetoDaPasta(status.pasta || naFila?.pasta, lista) || 'fila'})`
      : gerenteAgora ? `${gerenteAgora.rodando.texto || 'montando o plano do dia'} (${gerenteAgora.nome})` : `${nVivo} ${nVivo === 1 ? 'pasta ou sessão trabalhando' : 'pastas ou sessões trabalhando'}`
  } else if (total > 0) estado = 'precisa'
  else if (!filaPausada || gerenteLigado) estado = 'ligado'
  else estado = 'pausado'

  const proxMs = estado === 'ligado' && gerenteLigado
    ? msAteProximaRodada(agora, gerentes.filter((p) => !projetos.find((x) => x.apelido === p.apelido).pausado), { filaVazia: !filaRodando && pendentes === 0, pasta: pastaGerente }) : null
  const alvoPausa = (gerenteAgora || projetos.find((p) => !p.pausado)) || null
  return { estado, trabalhando, aoVivo: nVivo, esperando, total, esperandoPartes: partes, porProjeto, itens,
    filaPausada, filaRodando, somenteTela: somenteTelaRobo(dados), tarefasHoje, agoraTexto, proximaRodadaMs: proxMs,
    proximaRodadaTexto: proxMs == null ? '' : textoEspera(proxMs),
    projetos, decisoes, alvoPausa: alvoPausa ? { apelido: alvoPausa.apelido, nome: alvoPausa.nome } : null }
}

/** Título da aba: Trabalhando = "● Trabalhando — PainelRobô"; Precisa de você = "(N) PainelRobô"; o resto, "PainelRobô". */
export function tituloAba(est) {
  return est.estado === 'trabalhando' ? '● Trabalhando — PainelRobô' : est.estado === 'precisa' ? `(${est.esperando || est.total}) PainelRobô` : 'PainelRobô'
}

/** "4 suas, 8 no total" (ou "2 coisas esperando você" quando tudo é seu). */
export const textoEsperando = (n, total = n) => (total > n ? `${n} ${n === 1 ? 'sua' : 'suas'}, ${total} no total` : `${n} ${n === 1 ? 'coisa esperando' : 'coisas esperando'} você`)
/** Para listas curtas: "em dia", "2 suas" ou "2 suas, 5 no total". */
export const textoPar = (n, total = n) => (total === 0 ? 'em dia' : total > n ? `${n} ${n === 1 ? 'sua' : 'suas'}, ${total} no total` : `${n} ${n === 1 ? 'sua' : 'suas'}`)

/* ---------------- a barra ---------------- */

const CORES_CLARO = '--eb-bg:#fff;--eb-bd:#e3e1dc;--eb-tx:#1f1f1f;--eb-mut:#5f5f5f;--eb-mut2:#6b6b6b;--eb-verde:#3B6D11;--eb-ambar:#854F0B;--eb-pill:#666;--eb-hover:#f3f1ec'
const CORES_ESCURO = '--eb-bg:#18212A;--eb-bd:#2A3540;--eb-tx:#EEF1F4;--eb-mut:#A3AFBA;--eb-mut2:#8793A0;--eb-verde:#97C459;--eb-ambar:#FFC24D;--eb-pill:#A3AFBA;--eb-hover:#202B36'

/** CSS da barra (medidas, cores e tempos do modelo). Seletores por classe, para o painel poder pôr prefixo. */
export const CSS_ESTADO = `
.estwrap{position:relative;margin:0}.estwrap *{box-sizing:border-box}
.estbar{${CORES_CLARO};display:flex;align-items:center;gap:14px;background:var(--eb-bg);color:var(--eb-tx);border:1px solid var(--eb-bd);border-radius:12px;padding:10px 14px;position:relative;font:14px/1.5 system-ui,sans-serif}
@media(prefers-color-scheme:dark){.estbar{${CORES_ESCURO}}}
.estbar.est-trabalhando{border:1.5px solid #639922;padding:14px 16px}.estbar.est-precisa{border:1.5px solid #BA7517}
.esthead{position:relative;background:#2C2C2C;border-radius:10px;display:flex;align-items:center;justify-content:center;gap:7px;flex-shrink:0;cursor:pointer}
.estlogo{display:block;flex-shrink:0;cursor:pointer;position:relative}.estlogo.trab{margin:4px}
.estant{position:absolute;top:-7px;left:50%;width:3px;height:7px;background:#5E5E5E;transform:translateX(-50%)}
.esteye{border-radius:50%;background:#5E5E5E}
.estblinkG{animation:eb-bg 1.2s infinite}.estblinkA{animation:eb-ba 1.2s infinite}
@keyframes eb-bg{0%,49%{background:#97C459}50%,100%{background:#3a3a3a}}
@keyframes eb-ba{0%,49%{background:#3a3a3a}50%,100%{background:#EF9F27}}
.estring{position:absolute;inset:-5px;border-radius:14px;border:2px solid #97C459;animation:eb-pulse 1.6s infinite;pointer-events:none}
@keyframes eb-pulse{0%{opacity:.9;transform:scale(1)}100%{opacity:0;transform:scale(1.25)}}
.eststripe-box{position:absolute;top:0;left:0;right:0;height:3px;overflow:hidden;border-radius:inherit;pointer-events:none}
.eststripe{position:absolute;top:0;left:0;height:3px;width:35%;background:#639922;animation:eb-run 1.8s linear infinite}
@keyframes eb-run{0%{left:-35%}100%{left:100%}}
.esttxt{flex:1;min-width:0}.estnome{font-size:16px;font-weight:500}.estsub{font-size:14px;color:var(--eb-mut)}
.estpills{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:flex-end}
.estpills .btn,.estpills .estpill{font:inherit;font-size:12px;font-weight:400;padding:4px 10px;border-radius:8px;border:1px solid var(--eb-bd);color:var(--eb-pill);background:transparent;cursor:pointer;text-decoration:none;display:inline-block;line-height:1.5}
.estpills .btn:hover,.estpills .estpill:hover{background:var(--eb-hover)}
.estpills .btn.atual{color:var(--eb-tx);font-weight:600;background:transparent}
.estpills .btn.tema{min-width:30px;padding:4px 8px;font-size:14px}
.estpills .estpill.verde{border-color:#97C459;color:var(--eb-verde)}.estpills .estpill.ambar{border-color:#EF9F27;color:var(--eb-ambar)}
.estcont{display:inline-block;min-width:20px;height:20px;line-height:20px;padding:0 6px;border-radius:99px;background:#EF9F27;color:#2b1a00;font-size:12px;font-weight:700;text-align:center;vertical-align:middle;margin-left:8px;text-decoration:none}
.estcont.nv-cm{display:none}
.est-tg{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}.est-tg:focus-visible~.estbar .estlogo{outline:2px solid #639922;outline-offset:3px;border-radius:12px}
.estresumo{display:none;position:absolute;z-index:30;left:0;top:calc(100% + 6px);width:min(560px,calc(100vw - 32px));background:var(--eb-bg2,#fff);color:var(--eb-tx2,#1f1f1f);border:1px solid #e3e1dc;border-radius:12px;padding:12px 16px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.12)}
@media(prefers-color-scheme:dark){.estresumo{background:#18212A;color:#EEF1F4;border-color:#2A3540;box-shadow:0 4px 18px rgba(0,0,0,.5)}}
.est-tg:checked~.estresumo{display:block}
.estresumo h4{margin:0 0 4px;font-size:14px;font-weight:600}.estresumo p{margin:2px 0}.estresumo ul{list-style:none;margin:2px 0 8px;padding:0}.estresumo li{padding:2px 0;border:0;display:block}
.estresumo .mut{color:#5f5f5f}.estresumo .gerprj{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:4px 0;border-top:1px solid #e3e1dc}
@media(prefers-color-scheme:dark){.estresumo .mut{color:#A3AFBA}.estresumo .gerprj{border-color:#2A3540}}
.estresumo .estpill{font:inherit;font-size:12px;padding:3px 10px;border-radius:8px;border:1px solid #97C459;color:#3B6D11;background:transparent;cursor:pointer}
@media(prefers-color-scheme:dark){.estresumo .estpill{color:#97C459}}
.estwrap form{display:inline;margin:0}
@media (prefers-reduced-motion:reduce){.estblinkG,.estblinkA,.estring,.eststripe{animation:none}.estblinkG{background:#97C459}.estblinkA{background:#EF9F27}}
@media(max-width:700px){.estbar{flex-wrap:wrap}.estpills{justify-content:flex-start;width:100%}}
/* menu do celular (só quando a página pede): um botão "Menu" (caixa de seleção, sem script) abre o resto */
.estpills .nv-mt{display:none}
.estmenu{display:contents}
@media(max-width:600px){
.estpills .nv-mt{display:inline-block;-webkit-appearance:none;appearance:none;margin:0;width:auto;min-width:76px;height:44px;border:1px solid var(--eb-bd);border-radius:10px;background:transparent;color:var(--eb-tx);cursor:pointer;font:600 14px/42px system-ui,sans-serif;text-align:center;padding:0 12px}
.estpills .nv-mt::after{content:"Menu"}.estpills .nv-mt:checked::after{content:"Fechar"}
.estpills .nv-mt:checked{background:var(--eb-hover)}
.estmenu{display:none;position:absolute;z-index:45;left:0;right:0;top:100%;flex-direction:column;align-items:stretch;gap:8px;padding:12px 16px 16px;background:var(--eb-bg);border-bottom:1px solid var(--eb-bd);box-shadow:0 8px 18px rgba(0,0,0,.18);max-height:calc(100vh - 72px);overflow:auto}
.nv-mt:checked~.estmenu{display:flex}
.estcont.nv-cm{display:inline-block;margin-left:0}
.est-extra{display:none!important}
}
${CSS_CHAT}`

const LOGO = {
  pausado: { w: 28, h: 24, olho: 6 }, ligado: { w: 40, h: 34, olho: 9 }, precisa: { w: 40, h: 34, olho: 9 }, trabalhando: { w: 56, h: 48, olho: 13 },
}

function logoHtml(estado, rotulo) {
  const { w, h, olho } = LOGO[estado]
  const o = `width:${olho}px;height:${olho}px`
  const cab = (ant, olhos) => `<span class="esthead" style="width:${w}px;height:${h}px"><span class="estant"${ant ? ` style="background:${ant}"` : ''}></span>${olhos}</span>`
  const rot = `<label for="est-tg" class="estlogo${estado === 'trabalhando' ? ' trab' : ''}" role="button" title="${esc(rotulo)}" aria-label="${esc(rotulo)}">`
  if (estado === 'pausado') return `${rot}${cab('', `<span class="esteye" style="${o}"></span><span class="esteye" style="${o}"></span>`)}</label>`
  if (estado === 'ligado') return `${rot}${cab('', `<span class="esteye" style="${o};background:#97C459"></span><span class="esteye" style="${o};background:#97C459"></span>`)}</label>`
  if (estado === 'precisa') return `${rot}${cab('', `<span class="esteye" style="${o}"></span><span class="esteye" style="${o};background:#EF9F27"></span>`)}</label>`
  return `${rot}<span class="estring"></span>${cab('#97C459', `<span class="esteye estblinkG" style="${o}"></span><span class="esteye estblinkA" style="${o}"></span>`)}</label>`
}

const hm = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

/** O resumo do gerente que abre ao clicar no logo. */
/* Decisões que moram só na página de gráficos do projeto (lista DECISOES). Ler a página é assíncrono (git), então
   uma rotina de fundo guarda aqui o último resultado e o estadoRobo (síncrono) só lê. */
const decisoesDaPagina = new Map()   // apelido -> [{ titulo, texto }]
export async function atualizarDecisoesDaPagina(lista = lerProjetos().lista) {
  for (const p of lista) {
    if (!p.painelBonito) { decisoesDaPagina.delete(p.apelido); continue }
    try {
      const pg = await lerPagina(p)
      decisoesDaPagina.set(p.apelido, pg ? lerFasesEDecisoes(pg.texto).decisoes.map((x) => ({ titulo: x.t, texto: x.frase || '' })) : [])
    } catch { /* sem página: fica o que já tinha */ }
  }
}
export const _definirDecisoesDaPagina = (apelido, itens) => decisoesDaPagina.set(apelido, itens)

/** O robô está em "somenteTela" (config.json do robô)? Mesma regra dele: arquivo ausente = não; arquivo quebrado = sim (ele se protege assim). */
export function somenteTelaRobo(dados = pastasRobo().dados) {
  const arq = join(dados, 'config.json')
  if (!existsSync(arq)) return false
  try {
    const c = JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, ''))
    return !!c && c.somenteTela === true
  } catch { return true }
}
export const TEXTO_SOMENTE_TELA = 'indisponível: o robô está em "somente tela" (config somenteTela) e não aceita comandos'

/** Pausa ou liga a FILA do robô (cria ou apaga o arquivo PAUSAR na pasta de dados dele). Só isso: não toca em mais nada.
 *  Em "somenteTela" recusa (a tela do robô também recusa): devolve { ok: false, somenteTela: true }. */
export function definirPausaFila(pausar, { dados = pastasRobo().dados } = {}) {
  if (somenteTelaRobo(dados)) return { ok: false, somenteTela: true, texto: 'Recusado: ' + TEXTO_SOMENTE_TELA }
  const arq = join(dados, 'PAUSAR')
  if (pausar) { mkdirSync(dados, { recursive: true }); writeFileSync(arq, `pausado pelo painel em ${new Date().toLocaleString('pt-BR')}\n`) }
  else if (existsSync(arq)) unlinkSync(arq)
  return { ok: true, texto: pausar ? 'Fila pausada.' : 'Fila ligada.' }
}

function resumoHtml(est, { formPausa, formFila }) {
  const proj = est.projetos.map((p) => `<div class="gerprj"><span><b>${esc(p.nome)}</b> · ${p.pausado ? 'pausado' : p.rodando ? 'rodando agora' : p.auto ? 'ligado (decide sozinho o baixo risco)' : 'ligado (só propõe)'}<br><span class="mut">hoje: ${p.postasHoje} de ${p.limite} tarefas postas · ${p.respondidas} pergunta(s) respondida(s)</span></span>${formPausa ? formPausa(p.apelido, p.pausado ? 'ligar' : 'pausar', p.pausado ? 'Ligar gerente' : 'Pausar gerente', 'estpill') : ''}</div>`).join('')
  const custo = est.projetos.reduce((s, p) => s + (Number(p.custoUSD) || 0), 0)
  const dec = est.decisoes.length ? `<ul>${est.decisoes.map((d) => `<li>${esc(hm(d.quando))} · <b>${esc(d.decisao)}</b>: ${esc(d.item)} <span class="mut">— ${esc(d.motivo)}</span></li>`).join('')}</ul>` : '<p class="mut">Nenhuma decisão registrada hoje.</p>'
  const agora = est.estado === 'trabalhando' ? esc(est.agoraTexto) : est.estado === 'ligado' && est.proximaRodadaTexto ? `nada rodando · próxima rodada em ${esc(est.proximaRodadaTexto)}` : est.estado === 'pausado' ? 'robô pausado' : 'nada rodando agora'
  return `<div class="estresumo" role="region" aria-label="Resumo do gerente">
<h4>Agora</h4><p>${agora}</p>
<h4>O que decidiu hoje e por quê</h4>${dec}
<h4>Custo do dia</h4><p>US$ ${custo.toFixed(2)} (estimado)${est.total ? ` · ${esc(textoEsperando(est.esperando, est.total))}` : ''}</p>
<h4>Fila de tarefas</h4><div class="gerprj"><span><b>${est.filaPausada ? 'pausada' : est.filaRodando ? 'rodando agora' : 'ligada'}</b>${est.filaPausada ? ' · não começa tarefa nova' : ''}</span>${est.somenteTela ? `<span class="mut" data-somente-tela>${esc(TEXTO_SOMENTE_TELA)}</span>` : formFila ? formFila(est.filaPausada ? 'ligar' : 'pausar', est.filaPausada ? 'Ligar a fila' : 'Pausar a fila', est.filaPausada ? 'estpill verde' : 'estpill') : ''}</div>
<h4>Gerente por projeto</h4>${proj || '<p class="mut">Nenhum projeto com gerente.</p>'}
</div>`
}

/**
 * HTML da barra de cima. opc:
 *   pills     HTML dos botões de navegação (links com class "btn") à direita;
 *   formPausa (apelido, acao, rotulo, classe) => HTML de um formulário que pausa/liga o gerente daquele projeto;
 *   chat      { conversa, nome, volta }: põe o botão "Chat_IA" e o painel lateral (só o painel passa isto);
 *   hrefVer   para onde "Ver agora" leva; alvoVer: target do link (a tela da fila usa "_top").
 */
export function barraEstadoHtml(est, { pills = '', formPausa = null, formFila = null, hrefVer = '/#esperando', alvoVer = '', chat = null, menuMovel = false } = {}) {
  const e = est.estado
  const rotulo = e === 'trabalhando' ? 'Robô trabalhando: ver o resumo do gerente' : 'Ver o resumo do gerente'
  const logo = logoHtml(e, rotulo)
  let texto = '', extra = ''
  if (e === 'pausado') texto = `<div class="esttxt"><span style="font-size:14px;font-weight:500;color:var(--eb-mut)">PainelRobô</span> <span style="font-size:14px;color:var(--eb-mut2);margin-left:6px">Robô pausado</span></div>`
  else if (e === 'ligado') texto = `<div class="esttxt"><div class="estnome">PainelRobô</div><div class="estsub" style="color:var(--eb-verde)">Gerente ligado${est.proximaRodadaTexto ? ` · próxima rodada em ${esc(est.proximaRodadaTexto)}` : ''}</div></div>`
  else if (e === 'precisa') {
    texto = `<div class="esttxt"><div class="estnome">PainelRobô</div><div class="estsub" style="color:var(--eb-ambar)">${esc(textoEsperando(est.esperando, est.total))}</div></div>`
    extra = `<a class="estpill ambar est-extra" href="${esc(hrefVer)}"${alvoVer ? ` target="${esc(alvoVer)}"` : ''}>Ver agora</a>`
  } else {
    const cont = est.total > 0 ? `<a class="estcont" href="${esc(hrefVer)}"${alvoVer ? ` target="${esc(alvoVer)}"` : ''} title="${esc(textoEsperando(est.esperando, est.total))}" aria-label="${esc(textoEsperando(est.esperando, est.total))}">${est.esperando}</a>` : ''
    const n = est.tarefasHoje
    texto = `<div class="esttxt"><div class="estnome" style="font-size:20px">Robô trabalhando${cont}</div><div class="estsub">${n ? `${n} ${n === 1 ? 'tarefa' : 'tarefas'} hoje · ` : ''}agora: ${esc(est.agoraTexto)}</div></div>`
    if (formPausa && est.alvoPausa) extra = formPausa(est.alvoPausa.apelido, 'pausar', `Pausar gerente · ${est.alvoPausa.nome || est.alvoPausa.apelido}`, 'estpill verde')
  }
  return `<div class="estwrap"><input type="checkbox" id="est-tg" class="est-tg" aria-label="Abrir ou fechar o resumo do gerente">`
    + `<div class="estbar est-${e}" data-estado="${e}">${e === 'trabalhando' ? '<div class="eststripe-box"><div class="eststripe"></div></div>' : ''}${logo}${texto}${menuMovel && e !== 'trabalhando' && est.total > 0 ? `<a class="estcont nv-cm" href="${esc(hrefVer)}" title="${esc(textoEsperando(est.esperando, est.total))}" aria-label="${esc(textoEsperando(est.esperando, est.total))}">${est.esperando}</a>` : ''}<div class="estpills">${extra}${menuMovel ? '<input type="checkbox" id="nv-mt" class="nv-mt" aria-label="Abrir o menu (páginas, projetos, tema, conversa)">' : ''}${menuMovel ? '<div class="estmenu">' : ''}${chat ? botaoChatHtml({ conversa: chat.conversa }) : ''}${pills}${menuMovel ? '</div>' : ''}</div></div>`
    + `${resumoHtml(est, { formPausa, formFila })}${chat ? painelChatHtml(chat) : ''}</div>`
}

/** Barra simples (sem a pasta painel/): só o nome e o caminho de volta. Usada pela tela da fila sem o módulo. */
export const barraSimplesHtml = (pills = '') => `<div class="estwrap"><div class="estbar"><div class="esttxt"><span style="font-size:14px;font-weight:500">PainelRobô</span></div><div class="estpills">${pills}</div></div></div>`
