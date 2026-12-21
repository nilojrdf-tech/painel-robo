/*
 * Andamento: uma lista só com TODAS as tarefas em andamento, cada uma com uma barra viva (azul que pulsa só em quem
 * trabalha agora; laranja só quando precisa do dono). Lê local/progresso/painel.json (formato em
 * local/ORIENTACOES_BARRAS_ANDAMENTO.md). SÓ LÊ: nenhum botão muda tarefa. Arquivo meio escrito, sumido ou quebrado
 * nunca derruba a página: vale a última leitura boa (ou a lista vazia).
 *
 * Cores: trabalhando = azul pulsando · fila = azul fosco · dono (precisa de você) = laranja · pronto = some da lista ·
 * parado = laranja com aviso (tarefa "trabalhando" que o arquivo não atualiza há muito tempo).
 */
import { readFileSync, statSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
export const arquivoAndamento = () => process.env.PAINEL_ANDAMENTO || join(RAIZ, 'local', 'progresso', 'painel.json')
/** O andamento de um projeto cadastrado: <pasta do projeto>/local/progresso/painel.json (só leitura). */
export const arquivoDoProjeto = (projeto) => (projeto?.pasta ? join(String(projeto.pasta), 'local', 'progresso', 'painel.json') : '')
export const andamentoDoProjeto = (projeto) => (projeto?.pasta ? lerAndamento({ arquivo: arquivoDoProjeto(projeto), palavraDono: projeto.palavraDono }) : { existe: false, tarefas: [] })
export const MIN_PARADA = 30   // minutos sem o arquivo mudar com tarefa "trabalhando" = parada?
const SITUACOES = new Set(['trabalhando', 'fila', 'dono', 'pronto'])
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const txt = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

const ultimoBom = new Map()   // última leitura boa, por arquivo

/** Geral % = (concluídas×100 + soma dos percentuais visíveis) ÷ (concluídas + visíveis). Sem `concluidas` vale 0; lista vazia e nada
 *  concluído: 0; tudo concluído e nada visível: 100. Única fonte do cálculo: lerAndamento e a tela usam esta. */
export function calcularGeral(concluidas, pcts = []) {
  const c = Math.max(0, Math.floor(Number(concluidas) || 0))
  const lista = pcts.map((p) => Math.max(0, Math.min(100, Number(p) || 0)))
  const n = c + lista.length
  return n ? Math.round((c * 100 + lista.reduce((x, y) => x + y, 0)) / n) : 0
}

/** Lê e normaliza. Devolve { existe, erro, mtime, atualizado, tarefas: [...] } (tarefas prontas já ficam de fora). */
export function lerAndamento({ arquivo = arquivoAndamento(), agora = Date.now(), palavraDono: palavraPadrao = '' } = {}) {
  let bruto, mtime
  // Leitura que falha nunca mostra o antigo como se fosse novo: vale a última leitura boa, marcada "desatualizado".
  try { bruto = readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, ''); mtime = statSync(arquivo).mtimeMs } catch (e) {
    const ult = ultimoBom.get(arquivo)
    return ult ? { ...ult, desatualizado: true, erro: `dados desatualizados: não consegui ler o arquivo de andamento (${e.code || 'erro'}); mostrando a última leitura boa` } : { existe: false, tarefas: [] }
  }
  let j
  try { j = JSON.parse(bruto) } catch { return ultimoBom.get(arquivo) ? { ...ultimoBom.get(arquivo), desatualizado: true, erro: 'dados desatualizados: arquivo de andamento em escrita ou quebrado; mostrando a última leitura boa' } : { existe: true, desatualizado: true, erro: 'dados desatualizados: arquivo de andamento quebrado', tarefas: [] } }
  const lista = Array.isArray(j?.tarefas) ? j.tarefas : []
  const parada = (agora - mtime) / 60000 > MIN_PARADA
  const palavraDono = txt(j?.palavra_dono, 20) || String(palavraPadrao || '').slice(0, 20)   // a palavra que este arquivo usa para "precisa de você" (vem do arquivo, não do código)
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
  // 'geral' e 'concluidas' vêm do gerador: o que já terminou conta 100%, senão o geral despenca quando a tarefa pronta sai da lista.
  const concluidas = Math.max(0, Math.floor(Number(j?.concluidas) || 0))
  const geral = Number.isFinite(Number(j?.geral)) && j.geral !== null ? Math.max(0, Math.min(100, Math.round(Number(j.geral)))) : calcularGeral(concluidas, tarefas.map((t) => t.pct))
  const r = { existe: true, mtime, atualizado: txt(j?.atualizado, 40), tarefas, marcos, geral, concluidas }
  // O gerador (ferramentas/andamento_auto.mjs) marca quando não conseguiu ler a fila: o aviso vai junto.
  if (j?.desatualizado === true || (typeof j?.erro === 'string' && j.erro.trim())) {
    const motivo = txt(j?.erro, 200) || 'o gerador não conseguiu ler os dados'
    r.desatualizado = true
    r.erro = /^dados desatualizados/i.test(motivo) ? motivo : `dados desatualizados: ${motivo}`
  }
  ultimoBom.set(arquivo, r)
  return r
}

/** Os outros projetos cadastrados que têm o próprio painel.json, como grupos do bloco da visão geral. */
export function gruposDosProjetos(lista = [], { exceto = 'painelrobo' } = {}) {
  return lista.filter((p) => p && p.apelido !== exceto && p.pasta).map((p) => ({ nome: txt(p.nome || p.apelido, 60), dados: andamentoDoProjeto(p) })).filter((g) => g.dados.tarefas?.length)
}

/** Outros projetos que mostram o próprio andamento: local/progresso/grupos.json = [{ "nome": "...", "arquivo": "caminho/painel.json" }].
 *  Só LÊ esses arquivos (mesmo formato); nada é escrito lá. O caminho fica em local/ (fora do git), nunca no código. */
export function lerGrupos(raiz = RAIZ) {
  const arq = join(raiz, 'local', 'progresso', 'grupos.json')
  if (!existsSync(arq)) return []
  let lista; try { lista = JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, '')) } catch { return [] }
  if (!Array.isArray(lista)) return []
  return lista.slice(0, 4).filter((g) => g && g.nome && g.arquivo).map((g) => ({ nome: txt(g.nome, 60), dados: lerAndamento({ arquivo: String(g.arquivo) }) }))
}

const ROTULO = { trabalhando: ['● Trabalhando', 'Trabalhando'], fila: ['· Na fila', 'Na fila'], dono: ['⏸ Precisa de você', 'Precisa de você'], parado: ['⚠ Parado?', 'Parado?'] }
const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const ddmm = (ms) => { const d = new Date(ms); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` }
const faltam = (ms) => { const m = Math.round((ms - Date.now()) / 60000); return m <= 0 ? 'agora' : `faltam ${m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`}` }
export const NOME_MAX = 50
const curto = (n) => (n.length > NOME_MAX ? n.slice(0, NOME_MAX - 1).trimEnd() + '…' : n)

/** Uma lista de andamento (um projeto), na ordem: hora final em negrito, outros marcos menores, contadores com a barra geral,
 *  PRECISO DE VOCÊ (laranja, uma linha por decisão), TRABALHANDO AGORA (barras), PRÓXIMAS (3) e "+ N na fila".
 *  esperando: quantas coisas esperam o dono, vindo do MESMO bloco "Esperando por você" (se não vier, conta as tarefas laranja). */
function corpoGrupo(dados, { apelido = '', esperando = null, titulo = '' } = {}) {
  const todas = (dados?.tarefas || []).filter((t) => !apelido || t.projeto === apelido)
  if (!todas.length) return ''
  // Identidade estável de cada tarefa (nome + projeto, e o grupo): a tela usa isto para ligar o "aberto/fechado" dos detalhes e o foco à
  // tarefa certa quando a lista muda de ordem ou de seção. Nomes repetidos ganham ~2, ~3 na ordem em que aparecem.
  const chaves = new Map(), vistos = new Map()
  for (const t of todas) {
    const base = `${titulo}|${t.projeto || ''}|${t.nome}`.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90)
    const n = (vistos.get(base) || 0) + 1; vistos.set(base, n)
    chaves.set(t, n > 1 ? `${base}~${n}` : base)
  }
  const mediaVisivel = calcularGeral(0, todas.map((t) => t.pct))
  const media = !apelido && Number.isFinite(dados?.geral) ? dados.geral : mediaVisivel
  const donos = todas.filter((t) => t.situacao === 'dono')
  const andando = todas.filter((t) => t.situacao === 'trabalhando')
  const fila = todas.filter((t) => t.situacao === 'fila')
  const nDono = esperando != null ? esperando : donos.length
  const marcos = [...(dados.marcos || [])].sort((a, b) => a.quando - b.quando)
  const final = marcos.length ? marcos[marcos.length - 1] : null
  const outros = marcos.slice(0, -1)
  const semRaio = (n) => n.replace(/^((?:\d+\.\s*)?)⚡\s*/, '$1')
  const raio = (t) => (t.critica ? '<span class="anx-crit" title="Caminho crítico: atrasar esta atrasa tudo">⚡</span> ' : '')
  /* uma linha; o texto longo só aparece ao clicar */
  const uma = (t, marca, extra = '') => { const n = semRaio(t.nome); return `<li class="anx anx-${t.visual}" data-k="${esc(chaves.get(t))}"><details class="anx-det"><summary class="anx-um" title="${esc(n)}">${marca}${raio(t)}${esc(curto(n))}${extra}</summary><div class="anx-sub anx-mais"><b>${esc(n)}</b>${t.estado ? ` · ${esc(t.estado)}` : ''}${t.previsao ? ` · ⏱ ${esc(t.previsao)}` : ''}</div></details></li>` }
  const conf = donos.filter((t) => /^(\d+\.\s*)?Conferir/i.test(semRaio(t.nome)))
  const decisoes = donos.filter((t) => !conf.includes(t))
  const foraDoArquivo = Math.max(0, nDono - donos.length)   // decisões e perguntas que estão no bloco "Esperando por você" e não no painel.json
  const blocoDono = donos.length || foraDoArquivo ? `<div class="anx-sec anx-sec-dono"><h3>⏸ PRECISO DE VOCÊ (${nDono})</h3><ul class="anx-lista">${decisoes.map((t) => uma(t, '⏸ ')).join('')}${conf.length ? `<li class="anx anx-dono"><span class="anx-um">⏸ ${conf.length} ${conf.length === 1 ? 'conferência pronta' : 'conferências prontas'}</span></li>` : ''}${foraDoArquivo ? `<li class="anx-sub">+ ${foraDoArquivo} no bloco “Esperando por você”, logo abaixo</li>` : ''}</ul></div>` : ''
  const vivo = andando.map((t) => { const n = semRaio(t.nome); return `<li class="anx anx-${t.visual}" data-k="${esc(chaves.get(t))}"><div class="anx-cab"><span class="anx-nome" title="${esc(n)}">${raio(t)}${esc(curto(n))}</span><span class="anx-sinal">${esc(ROTULO[t.visual][0])} · ${t.pct}%${t.previsao ? ` · ⏱ ${esc(t.previsao)}` : ''}</span></div>
<div class="anx-trilho" role="progressbar" aria-label="${esc(n)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${t.pct}"><i style="width:${t.pct}%"></i></div>
<details class="anx-det"><summary class="anx-sub">${t.estado ? esc(curto(t.estado)) : 'detalhes'}${t.visual === 'parado' ? ' · não atualiza há mais de ' + MIN_PARADA + ' min' : ''}</summary><div class="anx-sub anx-mais"><b>${esc(n)}</b>${t.estado ? ` · ${esc(t.estado)}` : ''}</div></details></li>` }).join('')
  const blocoVivo = andando.length ? `<div class="anx-sec"><h3>● TRABALHANDO AGORA (${andando.length})</h3><ul class="anx-lista">${vivo}</ul></div>` : ''
  const prox = fila.slice(0, 3), resto = fila.length - prox.length
  const blocoProx = fila.length ? `<div class="anx-sec"><h3>PRÓXIMAS</h3><ul class="anx-lista">${prox.map((t) => uma(t, '· ', t.previsao ? ` <span class="anx-sub">— ${esc(curto(t.previsao))}</span>` : '')).join('')}${resto > 0 ? `<li class="anx-sub">+ ${resto} na fila</li>` : ''}</ul></div>` : ''
  return `${titulo ? `<h3 class="anx-grupo-t">${esc(titulo)}</h3>` : ''}${final ? `<p class="anx-final"><b>⏱ TERMINA POR VOLTA DE ${hhmm(final.quando)} (${ddmm(final.quando)}) — ${faltam(final.quando)}</b>${final.aviso ? ` <span class="anx-sub">· ${esc(final.aviso)}</span>` : ''}</p>` : ''}${outros.map((m) => `<p class="anx-marco">· ${esc(m.nome)}: ~${hhmm(m.quando)} (${faltam(m.quando)})${m.aviso ? ` · ${esc(m.aviso)}` : ''}</p>`).join('')}
<div class="anx-geral"><div class="anx-trilho" role="progressbar" aria-label="Andamento geral" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${media}"><i style="width:${media}%"></i></div><span class="anx-sub">geral ${media}% · <span class="anx-esp">${nDono} esperando você</span> · ${andando.length} trabalhando · ${fila.length} na fila${dados.mtime ? ` · atualizado às ${hhmm(dados.mtime)}` : ''}</span></div>
${dados.erro ? `<p class="nota aviso">${esc(dados.erro)}</p>` : ''}${blocoDono}${blocoVivo}${blocoProx}`
}

/** O bloco "Andamento". apelido: só as tarefas daquele projeto (campo "projeto"); sem apelido, todas. grupos: outros projetos
 *  [{ nome, dados }], cada um com o próprio contador e a própria hora final. Vazio se não há nada. */
export function andamentoHtml(dados, { apelido = '', esperando = null, grupos = [], chave = '' } = {}) {
  // chave: de quem é este bloco (apelido do projeto); a tela a manda de volta a cada 5 s para trocar só este bloco, sem misturar projetos.
  const extras = apelido ? [] : grupos.filter((g) => g?.dados?.tarefas?.length)
  const principal = corpoGrupo(dados, { apelido, esperando, titulo: extras.length ? 'PainelRobô' : '' })
  if (!principal && !extras.length) {
    // Nada pendente mas há tarefas concluídas: mostra o bloco assim mesmo ("tudo pronto"), em vez de sumir da tela.
    const feitas = Number(dados?.concluidas) || 0
    if (!feitas && chave && !apelido) return `<section id="andamento" class="card anx-bloco" data-p="${esc(chave)}" data-esp="${esperando ?? ''}" aria-label="Andamento"><h2>Andamento · nada informado</h2><p class="nota">Este projeto ainda não tem lista de andamento. Ela aparece aqui sozinha quando existir <code>local/progresso/painel.json</code> na pasta dele.</p></section>`
    if (!dados?.existe || !feitas || apelido) return ''
    const g = Number.isFinite(dados.geral) ? dados.geral : 100
    return `<section id="andamento" class="card anx-bloco" data-p="${esc(chave)}" data-esp="${esperando ?? ''}" aria-label="Andamento"><h2>Andamento · tudo pronto</h2><div class="anx-geral"><div class="anx-trilho" role="progressbar" aria-label="Andamento geral" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${g}"><i style="width:${g}%"></i></div><span class="anx-sub">geral ${g}% · ${feitas} ${feitas === 1 ? 'tarefa concluída' : 'tarefas concluídas'} · nada na fila${(Number(esperando) || 0) ? ` · <span class="anx-esp">${esperando} esperando você</span>` : ''}</span></div></section>`
  }
  const partes = [principal, ...extras.map((g) => `<div class="anx-grupo">${corpoGrupo(g.dados, { titulo: g.nome })}</div>`)].join('')
  const total = (dados?.tarefas || []).filter((t) => !apelido || t.projeto === apelido).length + extras.reduce((s, g) => s + g.dados.tarefas.length, 0)
  return `<section id="andamento" class="card anx-bloco" data-p="${esc(chave || apelido)}" data-esp="${esperando ?? ''}" aria-label="Andamento"><h2>Andamento · ${total} ${total === 1 ? 'tarefa' : 'tarefas'}</h2>${partes}</section>`
}
