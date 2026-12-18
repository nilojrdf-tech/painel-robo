/*
 * Economia de IA, lado do painel: escolha de modelo/esforço (vem de robo/modelos.mjs, o arquivo único com
 * a regra) + gasto por dia + aviso de meta + o bloco "Gasto de IA" (página /robo e, depois, a tela nova).
 *
 * Configuração do dono: local/modelos.json (fora do git). Exemplo: docs/modelos.exemplo.json.
 * Gasto: local/gasto.jsonl, uma linha por chamada ao Claude (o chat, o gerente e a fila escrevem aí).
 * Dias antigos, de antes do registro existir, são lidos do que já havia: custo do gerente (local/gerente)
 * e do chat (local/chat/registro.jsonl). A fila só aparece a partir do registro.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { lerModelos, lerGasto } from '../robo/modelos.mjs'
import { PASTA_GERENTE } from './gerente_rodada.mjs'
import { PASTA_PAINEL } from './projetos.mjs'
import { pastasRobo } from './robo.mjs'

export * from '../robo/modelos.mjs'

const hojeISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const arred = (n) => Math.round((Number(n) || 0) * 10000) / 10000
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pastaChatPadrao = () => resolve(process.env.CHAT_DADOS || join(PASTA_PAINEL, 'chat'))

/** Os últimos N dias (hoje primeiro) como 'AAAA-MM-DD'. */
export function ultimosDias(n, agora = new Date()) {
  return Array.from({ length: n }, (_, i) => { const d = new Date(agora); d.setDate(d.getDate() - i); return hojeISO(d) })
}

function lerLinhas(arq) {
  try { return readFileSync(arq, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean) } catch { return [] }
}

/** Gasto antigo (antes do registro): custo do gerente por dia (soma dos projetos) e do chat por dia. */
export function gastoHistorico({ pastaGerente = PASTA_GERENTE, pastaChat = pastaChatPadrao() } = {}) {
  const dias = {}
  const soma = (dia, origem, v) => { if (!(v > 0)) return; dias[dia] ??= { gerente: 0, chat: 0 }; dias[dia][origem] += v }
  try {
    for (const d of readdirSync(pastaGerente).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)))
      for (const f of readdirSync(join(pastaGerente, d)).filter((x) => x.endsWith('.json'))) {
        try { const j = JSON.parse(readFileSync(join(pastaGerente, d, f), 'utf8')); soma(d, 'gerente', Number(j.custoDiaUSD ?? j.custoUSD) || 0) } catch { /* arquivo ruim */ }
      }
  } catch { /* sem pasta do gerente */ }
  for (const r of lerLinhas(join(pastaChat, 'registro.jsonl'))) if (r.custoUSD && r.quando) soma(hojeISO(new Date(r.quando)), 'chat', Number(r.custoUSD) || 0)
  return dias
}

/**
 * Gasto por dia, últimos N dias (hoje primeiro):
 * [{ dia, totalUSD, chamadas: {leve, padrao, forte}, porOrigem: {chat, gerente, fila}, fonte: 'registro'|'historico'|'nada' }]
 */
export function gastoPorDia({ dias = 7, agora = new Date(), registro, historico } = {}) {
  const linhas = registro || lerGasto()
  const antigo = historico || gastoHistorico()
  return ultimosDias(dias, agora).map((dia) => {
    const doDia = linhas.filter((l) => hojeISO(new Date(l.quando)) === dia)
    const chamadas = { leve: 0, padrao: 0, forte: 0 }
    const porOrigem = {}
    if (doDia.length) {
      let total = 0
      for (const l of doDia) {
        total += Number(l.custoUSD) || 0
        if (chamadas[l.nivel] !== undefined) chamadas[l.nivel]++
        porOrigem[l.origem] = arred((porOrigem[l.origem] || 0) + (Number(l.custoUSD) || 0))
      }
      return { dia, totalUSD: arred(total), chamadas, porOrigem, fonte: 'registro' }
    }
    const h = antigo[dia]
    if (h) return { dia, totalUSD: arred(h.gerente + h.chat), chamadas, porOrigem: { gerente: arred(h.gerente), chat: arred(h.chat) }, fonte: 'historico' }
    return { dia, totalUSD: 0, chamadas, porOrigem, fonte: 'nada' }
  })
}

/** Aviso de meta: { meta, gastoHoje, passou, texto }. A meta vem do modelos.json (metaDiariaUSD). 0 = sem meta. */
export function avisoMeta({ agora = new Date(), modelos = lerModelos(), registro, historico } = {}) {
  const meta = modelos.metaDiariaUSD
  const hoje = gastoPorDia({ dias: 1, agora, registro, historico })[0]
  const passou = meta > 0 && hoje.totalUSD > meta
  return { meta, gastoHoje: hoje.totalUSD, passou,
    texto: passou ? `O dia passou da meta: US$ ${hoje.totalUSD.toFixed(2)} de US$ ${meta.toFixed(2)}.` : '' }
}

/** Uso por tarefa da fila: modelo e esforço que rodaram (do diário de cada tarefa), mais recentes primeiro. */
export function usoPorTarefa({ dados = pastasRobo().dados, max = 8 } = {}) {
  const pasta = join(dados, 'diario')
  let nomes = []
  try { nomes = readdirSync(pasta).filter((f) => /^[\w.-]+\.json$/.test(f)).sort().reverse() } catch { return [] }
  const saida = []
  for (const f of nomes) {
    if (saida.length >= max) break
    try {
      const j = JSON.parse(readFileSync(join(pasta, f), 'utf8'))
      saida.push({ tarefa: j.tarefa, resultado: j.resultado, nivel: j.ia?.nivel || null, modelo: j.ia?.modelo || null, esforco: j.ia?.esforco || null,
        motivo: j.ia?.motivo || '', custoUSD: j.ia?.custoUSD ?? null, quando: j.fim })
    } catch { /* diário ruim */ }
  }
  return saida
}

const NOMES_NIVEL = { leve: 'leve', padrao: 'padrão', forte: 'forte' }
const dm = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`
const usd = (n) => `US$ ${Number(n).toFixed(2)}`

export const CSS_GASTO = `
.gasto table{border-collapse:collapse;width:100%;font-size:13px}.gasto th,.gasto td{text-align:left;padding:4px 8px;border-bottom:1px solid var(--bd,#e3e1dc)}
.gasto .meta-aviso{padding:8px 12px;border-radius:10px;background:#fff0cf;color:#6b4300;border:1px solid #EF9F27;margin:6px 0;font-weight:600}
@media(prefers-color-scheme:dark){.gasto .meta-aviso{background:#3a2e12;color:#ffd98a}}`

/** Bloco "Gasto de IA" em linguagem simples (HTML já escapado). Usado em /robo e, depois, na tela nova. */
export function blocoGastoHtml({ agora = new Date(), modelos = lerModelos(), registro, historico, usos } = {}) {
  const dias = gastoPorDia({ dias: 7, agora, registro, historico })
  const aviso = avisoMeta({ agora, modelos, registro, historico })
  const nv = modelos.niveis
  const linhas = dias.map((d) => {
    const c = d.chamadas, n = c.leve + c.padrao + c.forte
    const quem = Object.entries(d.porOrigem).map(([o, v]) => `${esc(o)} ${usd(v)}`).join(', ')
    return `<tr><td>${dm(d.dia)}</td><td>${d.fonte === 'nada' ? '—' : usd(d.totalUSD)}</td><td>${d.fonte === 'registro' ? `${c.leve} leve · ${c.padrao} padrão · ${c.forte} forte` : d.fonte === 'historico' ? 'sem detalhe (dia antigo)' : '—'}</td><td>${quem || '—'}${n ? '' : ''}</td></tr>`
  }).join('')
  const lista = usos || usoPorTarefa()
  const tarefas = lista.length ? `<table><tr><th>Tarefa</th><th>Rodou com</th><th>Por quê</th></tr>${lista.map((u) => `<tr><td>${esc(u.tarefa)}</td><td>${u.modelo ? `${esc(NOMES_NIVEL[u.nivel] || u.nivel)} (${esc(u.modelo)}, esforço ${esc(u.esforco || '—')})` : 'sem registro (antes da regra)'}</td><td>${esc(u.motivo || '')}${u.custoUSD != null ? ` ${usd(u.custoUSD)}` : ''}</td></tr>`).join('')}</table>` : '<p class="nota">Nenhuma tarefa da fila rodou ainda.</p>'
  return `<section class="gasto" id="gasto-ia"><h2>Gasto de IA</h2>
${aviso.passou ? `<div class="meta-aviso" role="status">${esc(aviso.texto)}</div>` : ''}
<p class="nota">Hoje: <b>${usd(aviso.gastoHoje)}</b>${aviso.meta > 0 ? ` · meta do dia: <b>${usd(aviso.meta)}</b>` : ' · sem meta definida'}. Valores estimados (o que o Claude informa); servem para comparar dias, não são cobrança.</p>
<table><tr><th>Dia</th><th>Gastou</th><th>Chamadas por nível</th><th>De onde veio</th></tr>${linhas}</table>
<p class="nota">Níveis: <b>leve</b> = ${esc(nv.leve.modelo)} · <b>padrão</b> = ${esc(nv.padrao.modelo)} · <b>forte</b> = ${esc(nv.forte.modelo)}. O robô escolhe o mais barato que dá conta; sobe para o forte só em tarefa crítica ou se o padrão falhou. Para trocar: arquivo <code>local/modelos.json</code>.</p>
<h3>Cada tarefa da fila</h3>${tarefas}</section>`
}

