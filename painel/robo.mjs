/*
 * Leitura do robô empurrador SEM rodar nada: só lê arquivos de texto da pasta de DADOS do robô —
 * FILA_ATUAL.md, estado/robo_status.json, estado/automatico.json,
 * estado/vigia.jsonl, diario/*.json, a existência de PAUSAR e duas chaves do config.json (porta e
 * painelOrigens; o resto do config não é lido para a tela).
 *
 * Por que não importa o escalonador do robô, como o painel antigo fazia: o módulo do robô também
 * sabe enviar (push) e marcar tarefas. O painel não carrega esse código; refaz aqui só a leitura,
 * com o mesmo formato da fila e as mesmas regras de "motivo" (dependência, área presa, WIP). O que
 * depende de olhar a pasta no git (pasta impedida) fica para a tela do próprio robô.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ARQ_PROJETOS, PASTA_PAINEL } from './projetos.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))

/*
 * Onde está o robô (nenhum caminho desta máquina no código). Duas pastas:
 *   - CÓDIGO: variável PAINEL_ROBO; senão "robo.codigo" do projetos.json; senão a pasta robo/ do PainelRobô;
 *   - DADOS (fila, estado, diário, config.json, PAUSAR): variável PAINEL_ROBO_DADOS; senão "robo.dados"
 *     do projetos.json; senão "dados" dentro de "robo.codigo", se ele foi dado; senão local/robo (o mesmo
 *     padrão do próprio robô, ver robo/caminhos.mjs).
 * Caminho relativo no projetos.json vale a partir da pasta do projetos.json. Lido de novo a cada
 * pedido, como a lista de projetos: trocar a pasta do robô não exige reiniciar o painel.
 */
export function pastasRobo() {
  let cfg = {}
  try { const j = JSON.parse(readFileSync(ARQ_PROJETOS, 'utf8').replace(/^\uFEFF/, '')); if (j?.robo && typeof j.robo === 'object') cfg = j.robo } catch { /* sem projetos.json: padrões */ }
  const doJson = (v) => (typeof v === 'string' && v.trim() ? (isAbsolute(v.trim()) ? resolve(v.trim()) : resolve(PASTA_PAINEL, v.trim())) : null)
  const codigoDado = process.env.PAINEL_ROBO || doJson(cfg.codigo)
  const codigo = resolve(codigoDado || join(aqui, '..', 'robo'))
  const dados = resolve(process.env.PAINEL_ROBO_DADOS || doJson(cfg.dados) || (codigoDado ? join(codigo, 'dados') : join(aqui, '..', 'local', 'robo')))
  return { codigo, dados }
}
const arquivos = (dados) => ({
  fila: join(dados, 'FILA_ATUAL.md'), status: join(dados, 'estado', 'robo_status.json'),
  auto: join(dados, 'estado', 'automatico.json'), vigia: join(dados, 'estado', 'vigia.jsonl'),
  pausar: join(dados, 'PAUSAR'), diario: join(dados, 'diario'), config: join(dados, 'config.json'),
})
const RE_LINHA = /^(\s*- \[)([ x~!])(\]\s*)(.*)$/i
const PESO = { CRITICA: 0, ALTA: 1, MEDIA: 2, NORMAL: 3, BAIXA: 4 }
const ROTULO = { ' ': 'pendente', '~': 'aguardando você', '!': 'travou', x: 'concluída' }

const lerJSON = (arq) => { try { return JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, '')) } catch { return null } }
/* O processo existe? (sinal 0 só testa; não mata nada) */
const vivo = (pid) => { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

function lerFila(ARQ) {
  const tarefas = []
  for (const texto of readFileSync(ARQ.fila, 'utf8').split(/\r?\n/)) {
    const m = RE_LINHA.exec(texto)
    if (!m) {
      const a = /^\s+- (MOTIVO|NOTA|AJUSTE):\s*(.+)$/.exec(texto)
      if (a && tarefas.length) tarefas.at(-1).anotacoes.push({ tipo: a[1], texto: a[2] })
      continue
    }
    const partes = m[4].split('|').map((s) => s.trim())
    const campo = (n) => { const p = partes.find((x) => x.toLowerCase().startsWith(n.toLowerCase() + ':')); return p ? p.slice(n.length + 1).trim() : '' }
    const dep = campo('Depende')
    tarefas.push({ id: partes[0], status: m[2].toLowerCase(), prioridade: (partes[1] || 'NORMAL').toUpperCase(), area: campo('Area').toLowerCase() || 'geral',
      depende: !dep || /^nenhuma$/i.test(dep) ? [] : dep.split(/[,\s]+/).filter(Boolean), pasta: campo('Pasta'),
      descricao: partes.filter((p, i) => i > 1 && !/^\w+:/.test(p)).join(' | '), anotacoes: [], indice: tarefas.length })
  }
  for (const t of tarefas) t.devolvida = t.status === ' ' && t.anotacoes.some((a) => a.tipo === 'AJUSTE')
  return tarefas
}

/* Mesmas regras de motivo do escalonador do robô, sem olhar as pastas. */
function avaliar(tarefas, cfg) {
  const porId = Object.fromEntries(tarefas.map((t) => [t.id, t]))
  const teto = Number(cfg.maxAguardandoHumano ?? 3) || 0
  const aguardando = tarefas.filter((t) => t.status === '~').length
  const presa = new Map()
  for (const t of tarefas) if ((t.status === '~' || t.status === '!') && !presa.has(t.area)) presa.set(t.area, t.id)
  const avaliadas = tarefas.map((t) => {
    if (t.status === 'x') return { ...t, situacao: 'feita', motivo: 'concluída' }
    if (t.status === '~') {
      const ult = t.anotacoes.find((a) => a.tipo === 'NOTA')
      const enviada = ult && /^enviada/.test(ult.texto)
      return { ...t, situacao: 'espera_voce', motivo: enviada ? `${ult.texto}; falta o merge do PR` : cfg.permitirEnvio === false ? 'esperando revisão: commit local pronto; quem envia e junta é a revisão (o PainelRobô marca [x] ao ver o merge)' : 'commit pronto; revise e aprove (envia) ou devolva com ajuste' }
    }
    if (t.status === '!') { const u = t.anotacoes.find((a) => a.tipo === 'MOTIVO'); return { ...t, situacao: 'travada', motivo: u ? u.texto : 'travou (sem motivo anotado)' } }
    const faltam = t.depende.filter((d) => porId[d]?.status !== 'x')
    if (faltam.length) return { ...t, situacao: 'aguarda', motivo: `esperando ${faltam.map((d) => porId[d] ? `${d} (${ROTULO[porId[d].status]})` : `${d} (não existe na fila)`).join(', ')}` }
    if (teto && aguardando >= teto && !t.devolvida) return { ...t, situacao: 'wip', motivo: `limite de WIP: ${aguardando} tarefas esperando você (máx. ${teto})` }
    if (presa.has(t.area)) return { ...t, situacao: 'area', motivo: `área "${t.area}" ocupada por ${presa.get(t.area)}` }
    return { ...t, situacao: 'pronta', motivo: 'pronta para rodar (a tela da fila de tarefas confere a pasta)' }
  })
  const proxima = avaliadas.filter((t) => t.situacao === 'pronta').sort((a, b) => (PESO[a.prioridade] ?? 9) - (PESO[b.prioridade] ?? 9) || a.indice - b.indice)[0]
  return { avaliadas, proxima: proxima?.id || null }
}

function ultimosDiarios(ARQ) {
  const mapa = new Map()
  let arqs = []
  try { arqs = readdirSync(ARQ.diario).filter((f) => /^[\w.-]+\.json$/.test(f)).sort() } catch { return mapa }
  for (const f of arqs) { const d = lerJSON(join(ARQ.diario, f)); if (d?.tarefa) mapa.set(d.tarefa, { ...d, arquivo: f }) }
  return mapa
}

function vigiaDesde(ARQ, ms) {
  try {
    return readFileSync(ARQ.vigia, 'utf8').split(/\r?\n/).filter(Boolean)
      .map((l) => { try { return JSON.parse(l) } catch { return null } }).filter((r) => r && r.quando >= ms)
  } catch { return [] }
}

/* Tudo o que o painel mostra do robô. Sem os arquivos do robô: { ausente: true }. */
export function lerRobo() {
  const { codigo, dados } = pastasRobo()
  const ARQ = arquivos(dados)
  if (!existsSync(ARQ.fila) && !existsSync(ARQ.status)) return { ausente: true, pasta: dados, codigo }
  try {
    const c = lerJSON(ARQ.config) || {}
    const cfg = { porta: Number(c.porta) || 8770, painelOrigens: Array.isArray(c.painelOrigens) ? c.painelOrigens.filter((o) => typeof o === 'string') : [],
      permitirEnvio: c.permitirEnvio, maxAguardandoHumano: c.maxAguardandoHumano }
    const temFila = existsSync(ARQ.fila)
    const { avaliadas, proxima } = temFila ? avaliar(lerFila(ARQ), cfg) : { avaliadas: [], proxima: null }
    const status = lerJSON(ARQ.status)
    if (status) { if (status.estado === 'rodando' && !vivo(status.pid)) status.estado = 'morreu'; status.pausaPedida = existsSync(ARQ.pausar) }
    const auto = lerJSON(ARQ.auto)
    return { pasta: dados, codigo, config: ARQ.config, porta: cfg.porta, painelOrigens: cfg.painelOrigens, ativo: !existsSync(ARQ.pausar),
      appVivo: auto ? vivo(auto.pid) : null, fila: ARQ.fila, temFila, avaliadas, proxima, status,
      diarios: ultimosDiarios(ARQ), vigia: vigiaDesde(ARQ, Date.now() - 86_400_000), pausar: ARQ.pausar }
  } catch (e) { return { erro: e.message, pasta: dados, codigo } }
}

/* Lições da memória do robô (só leitura): aprovadas (DESCOBERTAS.md) e em quarentena (estado/descobertas_pendentes.json).
   A aprovação continua só na tela do robô (porta do robô, com token). */
export function lerLicoes() {
  const { dados } = pastasRobo()
  const c = lerJSON(join(dados, 'config.json')) || {}
  const nome = typeof c.arquivoDescobertas === 'string' && /^[\w.-]+$/.test(c.arquivoDescobertas) ? c.arquivoDescobertas : 'DESCOBERTAS.md'
  let aprovadas = []
  try {
    aprovadas = readFileSync(join(dados, nome), 'utf8').split(/\r?\n/).map((linha) => {
      const m = linha.match(/^- (?:\[([\w-]+)\] )?(.+?)(?:\s{2,}\(([^)]*)\))?\s*$/)
      return m ? { area: m[1] || 'global', texto: m[2].trim(), origem: m[3] || '' } : null
    }).filter(Boolean)
  } catch { /* sem arquivo: nenhuma lição */ }
  const l = lerJSON(join(dados, 'estado', 'descobertas_pendentes.json'))
  const pendentes = (Array.isArray(l) ? l : []).filter((p) => p && typeof p.texto === 'string').map((p) => ({ area: String(p.area || 'global'), texto: p.texto, tarefa: String(p.tarefa || ''), quando: p.quando }))
  return { aprovadas, pendentes }
}
