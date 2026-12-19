/*
 * Andamento: uma lista só com TODAS as tarefas em andamento, cada uma com uma barra viva (azul que pulsa só em quem
 * trabalha agora; laranja só quando precisa do dono). Lê local/progresso/painel.json (formato em
 * local/ORIENTACOES_BARRAS_ANDAMENTO.md). SÓ LÊ: nenhum botão muda tarefa. Arquivo meio escrito, sumido ou quebrado
 * nunca derruba a página: vale a última leitura boa (ou a lista vazia).
 *
 * Cores: trabalhando = azul pulsando · fila = azul fosco · dono (precisa de você) = laranja · pronto = some da lista ·
 * parado = laranja com aviso (tarefa "trabalhando" que o arquivo não atualiza há muito tempo).
 */
import { readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
export const arquivoAndamento = () => process.env.PAINEL_ANDAMENTO || join(RAIZ, 'local', 'progresso', 'painel.json')
export const MIN_PARADA = 30   // minutos sem o arquivo mudar com tarefa "trabalhando" = parada?
const SITUACOES = new Set(['trabalhando', 'fila', 'dono', 'pronto'])
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const txt = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

let ultimoBom = null

/** Lê e normaliza. Devolve { existe, erro, mtime, atualizado, tarefas: [...] } (tarefas prontas já ficam de fora). */
export function lerAndamento({ arquivo = arquivoAndamento(), agora = Date.now() } = {}) {
  let bruto, mtime
  try { bruto = readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, ''); mtime = statSync(arquivo).mtimeMs } catch { return { existe: false, tarefas: [] } }
  let j
  try { j = JSON.parse(bruto) } catch { return ultimoBom ? { ...ultimoBom, erro: 'arquivo de andamento em escrita ou quebrado: mostrando a última leitura boa' } : { existe: true, erro: 'arquivo de andamento quebrado', tarefas: [] } }
  const lista = Array.isArray(j?.tarefas) ? j.tarefas : []
  const parada = (agora - mtime) / 60000 > MIN_PARADA
  const palavraDono = txt(j?.palavra_dono, 20)   // a palavra que este arquivo usa para "precisa de você" (vem do arquivo, não do código)
  const tarefas = []
  for (const t of lista) {
    if (!t || typeof t !== 'object') continue
    let sit = t.situacao === 'voce' || (palavraDono && t.situacao === palavraDono) ? 'dono' : SITUACOES.has(t.situacao) ? t.situacao : 'fila'
    const pct = Math.max(0, Math.min(100, Math.round(Number(t.percentual) || 0)))
    if (pct >= 100) sit = 'pronto'
    if (sit === 'pronto') continue
    const visual = sit === 'trabalhando' && parada ? 'parado' : sit
    tarefas.push({ nome: txt(t.nome, 160), pct, situacao: sit, visual, estado: txt(t.estado, 200), previsao: txt(t.previsao, 80), critica: t.critica === true, projeto: txt(t.projeto, 40).toLowerCase() })
  }
  const ref = Date.parse(j?.referencia)
  const marcos = Number.isFinite(ref) && Array.isArray(j?.marcos) ? j.marcos.filter((m) => m && Number.isFinite(Number(m.minutos))).slice(0, 6).map((m) => ({ nome: txt(m.nome, 120), quando: ref + Number(m.minutos) * 60000, aviso: txt(m.aviso, 120) })) : []
  const r = { existe: true, mtime, atualizado: txt(j?.atualizado, 40), tarefas, marcos }
  ultimoBom = r
  return r
}

const ROTULO = { trabalhando: ['● Trabalhando', 'Trabalhando'], fila: ['· Na fila', 'Na fila'], dono: ['⏸ Precisa de você', 'Precisa de você'], parado: ['⚠ Parado?', 'Parado?'] }
const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

const faltam = (ms) => { const m = Math.round((ms - Date.now()) / 60000); return m <= 0 ? 'agora' : `faltam ${m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`}` }

/** O bloco "Andamento". apelido: só as tarefas daquele projeto (campo "projeto"); sem apelido, todas. Vazio se não há nada. */
export function andamentoHtml(dados, { apelido = '' } = {}) {
  const todas = (dados?.tarefas || []).filter((t) => !apelido || t.projeto === apelido)
  if (!todas.length) return ''
  const media = Math.round(todas.reduce((s, t) => s + t.pct, 0) / todas.length)
  const nDono = todas.filter((t) => t.situacao === 'dono').length
  const linhas = todas.map((t, i) => `<li class="anx anx-${t.visual}"><div class="anx-cab"><span class="anx-nome">${t.critica ? '<span class="anx-crit" title="Caminho crítico: atrasar esta atrasa tudo">⚡</span> ' : ''}${esc(t.nome.replace(/^((?:\d+\.\s*)?)⚡\s*/, '$1'))}</span><span class="anx-sinal">${esc(ROTULO[t.visual][0])}</span></div>
<div class="anx-trilho" role="progressbar" aria-label="${esc(t.nome)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${t.pct}"><i style="width:${t.pct}%"></i></div>
<div class="anx-sub">${t.pct}%${t.estado ? ` · ${esc(t.estado)}` : ''}${t.previsao ? ` · ⏱ ${esc(t.previsao)}` : ''}${t.visual === 'parado' ? ' · o andamento não é atualizado há mais de ' + MIN_PARADA + ' min' : ''}</div></li>`).join('')
  return `<section id="andamento" class="card anx-bloco" data-p="${esc(apelido)}" aria-label="Andamento"><h2>Andamento · ${todas.length} ${todas.length === 1 ? 'tarefa' : 'tarefas'}${nDono ? ` · <span class="anx-esp">${nDono} esperando você</span>` : ''}</h2>
<div class="anx-geral"><div class="anx-trilho" role="progressbar" aria-label="Andamento geral" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${media}"><i style="width:${media}%"></i></div><span class="anx-sub">geral ${media}%${dados.mtime ? ` · atualizado às ${hhmm(dados.mtime)}` : ''}</span></div>
${apelido ? '' : (dados.marcos || []).map((m) => `<p class="anx-marco">⏱ <b>${esc(m.nome)}</b>: ~${hhmm(m.quando)} (${faltam(m.quando)})${m.aviso ? ` <span class="anx-sub">· ${esc(m.aviso)}</span>` : ''}</p>`).join('')}${dados.erro ? `<p class="nota aviso">${esc(dados.erro)}</p>` : ''}<ul class="anx-lista">${linhas}</ul></section>`
}
