/*
 * Ligar e desligar os ganchos de atividade do Claude Code pelo painel.
 * ÚNICA EXCEÇÃO à regra "o painel só lê" (ver PLANO_MESTRE.md): sem os ganchos o painel não vê as sessões,
 * e copiar o bloco à mão no settings.json é o passo em que as pessoas mais erram.
 *
 * Cuidados:
 * - Antes de mudar, guarda uma cópia do settings.json do Claude Code em local/ganchos/ (com data e hora).
 * - Ligar só ACRESCENTA os comandos que faltam (ganchos/registrar.mjs e ganchos/empurrador.mjs desta pasta; presença por evento + comando); nada do resto muda.
 * - Desligar volta exatamente como era antes: se o arquivo não mudou desde que o painel ligou, devolve a
 *   cópia byte a byte (ou apaga o arquivo, se ele não existia); se mudou, tira só as entradas do PainelRobô.
 * - settings.json com JSON inválido: recusa e não mexe.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const ARQ_SETTINGS = resolve(process.env.CLAUDE_SETTINGS || join(homedir(), '.claude', 'settings.json'))
export const PASTA_COPIAS = resolve(process.env.PAINEL_GANCHOS_DADOS || join(RAIZ, 'local', 'ganchos'))
const ARQ_ESTADO = () => join(PASTA_COPIAS, 'estado.json')
const PASTA_GANCHOS = join(RAIZ, 'ganchos').replace(/\\/g, '/')
const NOSSOS = ['registrar.mjs', 'empurrador.mjs'].map((n) => `${PASTA_GANCHOS}/${n}`)
const hash = (s) => createHash('sha256').update(s).digest('hex')
const cmd = (h) => (typeof h?.command === 'string' ? h.command.replace(/\\/g, '/') : '')
const ehNosso = (h) => NOSSOS.some((n) => cmd(h).includes(n))
/** O comando (registrar ou empurrador) já está neste evento? Presença é por evento + comando. */
const temComando = (grupos, h) => (grupos || []).some((g) => (g.hooks || []).some((x) => cmd(x) === cmd(h)))

/** O bloco "hooks" do PainelRobô, com o caminho desta pasta. */
export function blocoGanchos() {
  const ex = readFileSync(join(RAIZ, 'ganchos', 'config-usuario.exemplo.json'), 'utf8')
  return JSON.parse(ex.split('CAMINHO/DO/PainelRobo/ganchos').join(PASTA_GANCHOS)).hooks
}

function lerSettings() {
  if (!existsSync(ARQ_SETTINGS)) return { existe: false, bruto: null, json: {} }
  const bruto = readFileSync(ARQ_SETTINGS, 'utf8')
  let json
  try { json = bruto.trim() ? JSON.parse(bruto.replace(/^\uFEFF/, '')) : {} } catch { throw new Error(`o arquivo ${ARQ_SETTINGS} não é um JSON válido; não mexi em nada`) }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error(`o arquivo ${ARQ_SETTINGS} não tem o formato esperado; não mexi em nada`)
  return { existe: true, bruto, json }
}

function gravar(texto) {
  mkdirSync(dirname(ARQ_SETTINGS), { recursive: true })
  const tmp = `${ARQ_SETTINGS}.painelrobo-tmp`
  writeFileSync(tmp, texto)
  renameSync(tmp, ARQ_SETTINGS)
}

/** Estado: { ligados, parcial, erro, settings }. Ligados = todos os pares (evento, comando) do bloco estão presentes. */
export function estadoGanchos() {
  try {
    const { json } = lerSettings()
    const pares = Object.entries(blocoGanchos()).flatMap(([ev, grupos]) => grupos.flatMap((g) => g.hooks.map((h) => temComando(json.hooks?.[ev], h))))
    const com = pares.filter(Boolean).length
    return { ligados: com === pares.length, parcial: com > 0 && com < pares.length, settings: ARQ_SETTINGS }
  } catch (e) { return { ligados: false, parcial: false, erro: e.message, settings: ARQ_SETTINGS } }
}

function guardarCopia(bruto, existe, agora) {
  mkdirSync(PASTA_COPIAS, { recursive: true })
  const nome = `settings-antes-${agora.toISOString().replace(/[:.]/g, '-')}.json`
  writeFileSync(join(PASTA_COPIAS, nome), existe ? bruto : '')
  return nome
}

export function ligarGanchos({ agora = new Date() } = {}) {
  const { existe, bruto, json } = lerSettings()
  if (estadoGanchos().ligados) return { ok: true, texto: 'Os ganchos já estavam ligados.' }
  const copia = guardarCopia(bruto, existe, agora)
  // Ligados só em parte (versão antiga dos ganchos): a cópia de antes JÁ tem entradas do PainelRobô, então ela não serve
  // para "voltar como era"; ao desligar, tiram-se as entradas uma a uma (senão os ganchos antigos voltariam, ainda ligados).
  const copiaComGanchos = Object.values(json.hooks && typeof json.hooks === 'object' ? json.hooks : {}).some((grupos) => Array.isArray(grupos) && grupos.some((g) => (g?.hooks || []).some(ehNosso)))
  const novo = structuredClone(json)
  novo.hooks = novo.hooks && typeof novo.hooks === 'object' ? novo.hooks : {}
  for (const [ev, grupos] of Object.entries(blocoGanchos())) {
    const atual = Array.isArray(novo.hooks[ev]) ? novo.hooks[ev] : []
    const novos = grupos.map((g) => ({ ...g, hooks: g.hooks.filter((h) => !temComando(atual, h)) })).filter((g) => g.hooks.length)
    if (novos.length) novo.hooks[ev] = [...atual, ...novos]
  }
  const texto = JSON.stringify(novo, null, 2) + '\n'
  gravar(texto)
  writeFileSync(ARQ_ESTADO(), JSON.stringify({ ligadoEm: agora.toISOString(), copia, existia: existe, hashDepois: hash(texto), copiaComGanchos }, null, 2))
  return { ok: true, texto: `Ganchos ligados. Cópia do seu settings.json guardada em local/ganchos/${copia}. Valem nas próximas sessões do Claude.` }
}

export function desligarGanchos({ agora = new Date() } = {}) {
  const { existe, bruto, json } = lerSettings()
  let est = null
  try { est = JSON.parse(readFileSync(ARQ_ESTADO(), 'utf8')) } catch {}
  const copiaAgora = guardarCopia(bruto, existe, agora)
  // Arquivo igual ao que o painel gravou ao ligar: devolve a cópia de antes, byte a byte.
  if (est && !est.copiaComGanchos && existe && hash(bruto) === est.hashDepois && existsSync(join(PASTA_COPIAS, est.copia))) {
    if (est.existia) gravar(readFileSync(join(PASTA_COPIAS, est.copia), 'utf8'))
    else unlinkSync(ARQ_SETTINGS)
    unlinkSync(ARQ_ESTADO())
    return { ok: true, texto: 'Ganchos desligados: o settings.json voltou exatamente como era antes de ligar.' }
  }
  // Mudou depois (ou foi ligado à mão): tira só as entradas do PainelRobô.
  if (!existe || !json.hooks) return { ok: true, texto: 'Os ganchos já estavam desligados.' }
  const novo = structuredClone(json)
  for (const ev of Object.keys(novo.hooks)) {
    if (!Array.isArray(novo.hooks[ev])) continue
    novo.hooks[ev] = novo.hooks[ev].map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !ehNosso(h)) })).filter((g) => g.hooks.length)
    if (!novo.hooks[ev].length) delete novo.hooks[ev]
  }
  if (!Object.keys(novo.hooks).length) delete novo.hooks
  gravar(JSON.stringify(novo, null, 2) + '\n')
  try { unlinkSync(ARQ_ESTADO()) } catch {}
  return { ok: true, texto: `Ganchos desligados: tirei só as entradas do PainelRobô (o resto do arquivo mudou depois de ligar, então não devolvi a cópia inteira). Cópia de agora em local/ganchos/${copiaAgora}.` }
}

const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
let ultimaMensagem = null
export const guardarMensagem = (m) => { ultimaMensagem = { ...m, quando: Date.now() } }

const O_QUE_GRAVAM = `<p class="nota">Os ganchos gravam, em <code>local/atividade</code> deste computador: quando cada sessão do Claude começa e termina, em que pasta, quando um ajudante começa e termina, e quando o Claude espera você. <b>Nunca</b> gravam o que você escreve, o conteúdo dos arquivos, senhas ou o comando completo. Nada sai do computador.</p>`

/** Linha de estado e botão (com confirmação na tela) para a seção "Sessões do Claude". volta: página para onde voltar. */
export function htmlGanchos(volta = '/') {
  const e = estadoGanchos()
  const msg = ultimaMensagem && Date.now() - ultimaMensagem.quando < 120000
    ? `<p class="nota ${ultimaMensagem.ok ? '' : 'aviso'}">${escH(ultimaMensagem.texto)}</p>` : ''
  const form = (acao, rotulo) => `<form method="post" action="/acao/ganchos" style="margin:6px 0"><input type="hidden" name="acao" value="${acao}"><input type="hidden" name="volta" value="${escH(volta)}"><button class="btn" type="submit">${rotulo}</button></form>`
  if (e.erro) return `<div class="ganchos">${msg}<p class="nota aviso">Não consegui ler a configuração do Claude Code: ${escH(e.erro)}</p></div>`
  if (e.ligados) return `<div class="ganchos">${msg}<p class="nota">Ganchos ligados.</p>
<details><summary>Desligar</summary><p class="nota">Desligado, o painel deixa de ver as sessões do Claude. Antes de mudar, guardo uma cópia da sua configuração em <code>local/ganchos</code>; o arquivo volta exatamente como era antes de ligar.</p>${form('desligar', 'Confirmar: desligar os ganchos')}</details></div>`
  // Ligados só em parte: o registro das sessões pode estar funcionando (o painel vê as sessões) e faltar só uma parte, como o empurrador.
  const frase = e.parcial ? 'Os ganchos de atividade estão ligados só em parte: falta completar (o painel pode estar vendo só uma parte das sessões).' : 'Os ganchos de atividade estão desligados, por isso o painel não vê as sessões.'
  return `<div class="ganchos">${msg}<p class="nota aviso">${frase}</p>
<details><summary>${e.parcial ? 'Completar os ganchos de atividade' : 'Ligar ganchos de atividade'}</summary>${O_QUE_GRAVAM}<p class="nota">Antes de mudar, guardo uma cópia da sua configuração do Claude Code (<code>${escH(e.settings)}</code>) em <code>local/ganchos</code>. Para desfazer, use "Desligar".</p>${form('ligar', 'Confirmar: ligar os ganchos')}</details></div>`
}
