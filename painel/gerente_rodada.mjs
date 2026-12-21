/*
 * Gerente de projeto, passo G2: RODADA DE TESTE ("só propõe").
 * Para cada projeto com "gerente": true no projetos.json: lê o plano, o CONTROLE.md e o local/PERGUNTAS.md
 * do projeto, monta um resumo (gerente.mjs), pede ao Claude o trabalho do dia e grava o resultado em
 * local/gerente/AAAA-MM-DD/<apelido>.json (fora do git). O painel só lê esse arquivo.
 *
 * Nada entra na fila, nada é escrito nos projetos, nada é enviado: o Claude roda só com leitura
 * (Read, Grep, Glob), no máximo 16 turnos e 6 minutos (com a lista dos arquivos no pedido, para não gastar voltas procurando). Resposta fora do formato: sem plano do dia
 * para o projeto e um aviso; não tenta de novo sozinho.
 *
 * Uso: node painel/gerente_rodada.mjs [apelido]      (sem apelido: todos os projetos com "gerente": true)
 * Variáveis: PAINEL_GERENTE_DADOS (pasta dos resultados), GERENTE_MODELO (padrão "opus"), CLAUDE_CMD.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, isAbsolute, resolve } from 'node:path'
import { readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resumoGerente } from './gerente.mjs'
import { entregasDoProjeto } from './entregas.mjs'
import { lerProjetos, PASTA_PAINEL, absolutoNoProjeto } from './projetos.mjs'
import { escolher, argsClaude, registrarGasto } from '../robo/modelos.mjs'
import { lerEscopo, relativoReal } from '../robo/escopo.mjs'
import { deveRodarDeNovo, MAX_RODADAS_DIA, impressaoDigital, nadaNovo, lerDigital, gravarDigital, registrarLog, ehErroDeLimite, gastoPassouDe80, marcarIntervalo60 } from './gerente_agenda.mjs'

// A agenda mora em gerente_agenda.mjs (sem importar este arquivo, que roda pela linha de comando).
export { deveRodarDeNovo, MAX_RODADAS_DIA }

export const PASTA_GERENTE = resolve(process.env.PAINEL_GERENTE_DADOS || join(PASTA_PAINEL, 'gerente'))
export const MAX_TAREFAS = 5
const LIMITE_TEXTO = 200 * 1024

const hojeISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function lerTexto(arq) {
  if (!arq || !existsSync(arq)) return ''
  const t = readFileSync(arq, 'utf8').replace(/\r\n/g, '\n')
  return t.length > LIMITE_TEXTO ? t.slice(0, LIMITE_TEXTO) : t
}

/** Lê o que o gerente pode ler de um projeto: plano, controle e local/PERGUNTAS.md. */
export function lerFontes(projeto) {
  return {
    plano: lerTexto(absolutoNoProjeto(projeto, projeto.plano)),
    controle: lerTexto(absolutoNoProjeto(projeto, projeto.controle)),
    perguntas: lerTexto(join(projeto.pasta, 'local', 'PERGUNTAS.md')),
  }
}

/** O pedido ao Claude: o resumo (não o repositório inteiro), as regras e o formato fixo da resposta. */
/** Lista curta dos arquivos do projeto (git ls-files), para o gerente não gastar voltas procurando. */
export function arquivosDoProjeto(pasta, max = 150) {
  if (!pasta || !existsSync(pasta)) return []
  try {
    const r = spawnSync('git', ['-C', pasta, 'ls-files'], { encoding: 'utf8', windowsHide: true, timeout: 10000 })
    if (r.status !== 0) return []
    const todos = r.stdout.split(/\r?\n/).filter((l) => l && !/^(local|\.trabalho|\.arquivo|node_modules)\//.test(l) && !/\.(png|jpe?g|gif|ico|svg|webp|pdf|lock)$/i.test(l))
    return todos.length > max ? [...todos.slice(0, max), `(... e mais ${todos.length - max} arquivos)`] : todos
  } catch { return [] }
}

export function montarPedido(projeto, resumo, perguntasTexto, arquivos = [], entregas = []) {
  const feitos = (resumo.feitos || []).slice(-40).map((x) => `- ${x.texto}`).join('\n') || '- (nada)'
  const juntadas = entregas.slice(0, 30).map((e) => `- ${e.titulo}`).join('\n') || '- (nada encontrado)'
  const pend = resumo.pendentes.slice(0, 40).map((p) => `- (Fase ${p.fase}) ${p.texto}`).join('\n') || '- (nada pendente encontrado)'
  return `Você é o gerente de projeto do PainelRobô para o projeto "${projeto.nome}". Hoje: ${hojeISO()}.
Objetivo: a pessoa não ficar levando mensagens de uma sessão para outra. Você SÓ PROPÕE: não altere nada.
Pode usar Read, Grep e Glob dentro desta pasta só para entender um item. Não leia dados de clientes nem segredos.
LIMITE DE VOLTAS: leia NO MÁXIMO 4 arquivos (prefira os da lista abaixo; não use Glob para listar pastas). Se não tiver certeza de um arquivo, indique a pasta no "escopo". Responda o JSON assim que puder: é melhor propor menos tarefas do que não responder.

ARQUIVOS DO PROJETO:
${arquivos.length ? arquivos.join('\n') : '(lista indisponível)'}

ITENS QUE FALTAM NO PLANO (só proponha tarefas que citem um destes, copiando o texto no campo "item"):
${pend}

JÁ DECIDIDO (respeite):
${resumo.decidido.map((x) => `- ${x}`).join('\n') || '- (nada)'}

ENTREGAS JUNTADAS NOS ÚLTIMOS 3 DIAS (não proponha o que já foi feito):
${juntadas}
ITENS DO PLANO JÁ MARCADOS "Feito." (NÃO repita nem proponha de novo):
${feitos}
Antes de propor qualquer item, confira no código e no plano se ele já está feito; se estiver, não proponha nem pergunte.

TRABALHANDO AGORA (não repita):
${resumo.trabalhando.map((x) => `- ${x}`).join('\n') || '- (nada)'}

ESPERANDO A PESSOA (no controle):
${resumo.perguntas.map((x) => `- ${x}`).join('\n') || '- (nada)'}

PERGUNTAS DAS SESSÕES (local/PERGUNTAS.md):
${perguntasTexto.trim() || '(arquivo vazio ou ausente)'}

Responda SÓ com um JSON, sem texto antes ou depois, neste formato:
{"tarefas":[{"titulo":"","item":"","fase":0,"prioridade":"ALTA|MEDIA|BAIXA","escopo":["pasta/ ou arquivo"],"maxArquivos":5,"tipo":"teste|documentacao|plano|painel|conserto_pequeno|outro","mexeNoBanco":false,"mudar":"o que mudar, concreto (1 a 3 frases)","teste":"como testar (comando ou passo a passo)","porque":"1 linha"}],
 "respostas":[{"pergunta":"","resposta":"","simples":true,"porque":"1 linha"}],
 "perguntas":[{"texto":"","mensagem":"mensagem pronta para copiar","sugestao":""}],
 "riscos":["no máximo 3"]}
Regras: no máximo ${MAX_TAREFAS} tarefas. TODA tarefa diz "mudar" (o que mudar, de forma concreta: quem fizer não pode precisar adivinhar), "escopo" (em quais arquivos ou pastas) e "teste" (como conferir que ficou certo); sem isso ela é descartada. "tipo" classifica a tarefa; use "outro" na dúvida. "mexeNoBanco" é true se a tarefa toca banco de dados, migração ou esquema. "simples" só é true se a resposta for segura e fácil de mudar depois;
NUNCA é simples o que envolve dinheiro, servidor ou produção, dados reais de clientes, senhas ou segredos,
apagar algo sem volta, ou algo que só a pessoa ou a equipe dela sabem. Escreva em português simples, sem jargão.`
}

function extrairJSON(texto) {
  const t = String(texto || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  const i = t.indexOf('{'), j = t.lastIndexOf('}')
  if (i < 0 || j <= i) return null
  try { return JSON.parse(t.slice(i, j + 1)) } catch { return null }
}

const escopoValido = (e) => typeof e === 'string' && e.trim() && !isAbsolute(e) && !/(^|[\\/])\.\.([\\/]|$)/.test(e) && !/^[a-z]:/i.test(e)
/** A fila aceita este escopo? (mesma regra de robo/escopo.mjs: sem espaço nem acento, até 12 padrões.) Recusar aqui
    evita propor uma tarefa que a fila recusaria na hora de entrar. */
const escopoDaFilaOk = (escopo) => { try { return lerEscopo(escopo.join(', ')).length > 0 } catch { return false } }
/** Primeiro caminho do escopo que não existe na pasta do projeto (ou null). Existe o caminho, ou ao menos a pasta onde
    ele fica (arquivo novo). Com * ou ?, só vale a parte antes do primeiro curinga. */
const escopoInexistente = (escopo, raiz) => {
  for (const e of escopo) {
    const parte = e.split(/[*?]/)[0].replace(/\\/g, '/')
    if (!parte) continue
    // Existe E o caminho real fica dentro do projeto (link ou junção para fora conta como inexistente).
    const real = (p) => existsSync(resolve(raiz, p)) && relativoReal(raiz, resolve(raiz, p)).dentro
    if (real(parte)) continue
    const pasta = parte.includes('/') ? parte.slice(0, parte.lastIndexOf('/')) : ''
    if (!pasta || real(pasta)) continue
    return e
  }
  return null
}
const norm = (s) => String(s || '').toLowerCase().replace(/[*`_]/g, '').replace(/\s+/g, ' ').trim()
const PROIBIDO_SIMPLES = /dinheiro|pagamento|compra|assinatura|servidor|produ[çc][ãa]o|deploy|publicar|cliente|senha|segredo|chave|token|\.env|apagar|excluir|deletar/i

/** Confere a resposta do Claude e descarta o que não segue as regras. Devolve { tarefas, respostas, perguntas, riscos, descartes }. */
export function conferirResposta(obj, resumo) {
  const descartes = []
  const pend = resumo.pendentes.map((p) => ({ fase: p.fase, texto: norm(p.texto) })).filter((p) => p.texto)
  const emAndamento = resumo.trabalhando.map(norm)
  const tarefas = []
  for (const t of Array.isArray(obj?.tarefas) ? obj.tarefas : []) {
    const item = norm(t?.item)
    const titulo = String(t?.titulo || '').trim()
    if (!titulo) { descartes.push('tarefa sem título'); continue }
    // O motivo tem de ser um item pendente do plano: o item inteiro, ou um trecho dele com pelo menos 12 letras
    // (um pedaço curto como "e" ou "login" caberia em qualquer item e não diz qual é o motivo).
    const doPlano = item && pend.find((p) => item.includes(p.texto) || (p.texto.includes(item) && item.length >= Math.min(p.texto.length, 12)))
    if (!doPlano) { descartes.push(`"${titulo}": não cita um item do plano`); continue }
    if (emAndamento.some((a) => a.includes(norm(titulo)))) { descartes.push(`"${titulo}": já está em andamento`); continue }
    const escopo = (Array.isArray(t.escopo) ? t.escopo : [t.escopo]).filter(Boolean)
    if (!escopo.length || !escopo.every(escopoValido)) { descartes.push(`"${titulo}": escopo inválido`); continue }
    if (!escopoDaFilaOk(escopo)) { descartes.push(`"${titulo}": escopo que a fila não aceita (use caminhos sem espaço e sem acento, no máximo 12)`); continue }
    const faltando = resumo.raiz ? escopoInexistente(escopo, resumo.raiz) : null
    if (faltando) { descartes.push(`${titulo}: escopo com arquivo que não existe (${faltando})`); continue }
    // Toda tarefa diz o que mudar, em quais arquivos (escopo) e como testar; sem isso quem pega a tarefa trava.
    const mudar = String(t.mudar || '').trim(), teste = String(t.teste || '').trim()
    if (mudar.length < 15) { descartes.push(`"${titulo}": não diz o que mudar`); continue }
    if (teste.length < 8) { descartes.push(`"${titulo}": não diz como testar`); continue }
    if (tarefas.length >= MAX_TAREFAS) { descartes.push(`"${titulo}": passou do limite de ${MAX_TAREFAS} tarefas`); continue }
    tarefas.push({ titulo, item: String(t.item).trim(), fase: doPlano.fase ?? (Number(t.fase) || null),
      prioridade: /^(ALTA|MEDIA|BAIXA)$/.test(t.prioridade) ? t.prioridade : 'MEDIA',
      escopo, maxArquivos: Math.min(Math.max(Number(t.maxArquivos) || 5, 1), 20),
      tipo: ['teste', 'documentacao', 'plano', 'painel', 'conserto_pequeno'].includes(t.tipo) ? t.tipo : 'outro',
      mexeNoBanco: t.mexeNoBanco === false ? false : true, porque: String(t.porque || '').trim(), mudar, teste })
  }
  const respostas = (Array.isArray(obj?.respostas) ? obj.respostas : []).filter((r) => r?.pergunta && r?.resposta).map((r) => {
    const texto = `${r.pergunta} ${r.resposta}`
    const simples = r.simples === true && !PROIBIDO_SIMPLES.test(texto)
    if (r.simples === true && !simples) descartes.push(`resposta "${String(r.pergunta).slice(0, 60)}": tratada como NÃO simples (assunto sensível)`)
    return { pergunta: String(r.pergunta).trim(), resposta: String(r.resposta).trim(), simples, porque: String(r.porque || '').trim() }
  })
  const perguntas = (Array.isArray(obj?.perguntas) ? obj.perguntas : []).filter((p) => p?.texto)
    .map((p) => ({ texto: String(p.texto).trim(), mensagem: String(p.mensagem || '').trim(), sugestao: String(p.sugestao || '').trim() }))
  const riscos = (Array.isArray(obj?.riscos) ? obj.riscos : []).map(String).slice(0, 3)
  return { tarefas, respostas, perguntas, riscos, descartes }
}

/** Chama o Claude só com leitura. Devolve { ok, texto, custoUSD, tokens, erro }. */
export function executarClaude(pedido, cwd, { modelo, esforco, minutos = 5, turnos = 10, tarefa = 'gerente_planejamento', nivel, registrar = true } = {}) {
  const cmd = process.env.CLAUDE_CMD || 'claude'
  // Sem escolha de quem chamou: a regra de economia decide (local/modelos.json). Modelo no ambiente (GERENTE_MODELO) vale por cima.
  const origem = tarefa.startsWith('chat') ? 'chat' : 'gerente'
  const sel = { ...escolher(tarefa), minutos, turnos }
  if (modelo) sel.modelo = modelo
  else if (process.env.GERENTE_MODELO && origem === 'gerente') sel.modelo = process.env.GERENTE_MODELO
  if (esforco) sel.esforco = esforco
  if (nivel) sel.nivel = nivel
  return new Promise((res) => {
    const filho = spawn(`${cmd} -p --output-format json${argsClaude(sel)} --max-turns ${turnos} --permission-mode default --allowedTools "Read Grep Glob" --disallowedTools "Bash PowerShell Edit Write NotebookEdit WebFetch WebSearch"`,
      // PAINELROBO_SEM_EMPURRAO: esta chamada é do próprio PainelRobô (gerente ou chat); o gancho de parada
      // (ganchos/empurrador.mjs) vê a variável e não manda a sessão "continuar com o próximo item".
      { cwd, shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PAINELROBO_SEM_EMPURRAO: '1' } })
    let out = '', err = '', estourou = false
    filho.stdout.setEncoding('utf8').on('data', (d) => { if (out.length < 16e6) out += d })
    filho.stderr.setEncoding('utf8').on('data', (d) => { if (err.length < 1e6) err += d })
    const relogio = setTimeout(() => {
      estourou = true
      if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(filho.pid)], { windowsHide: true, stdio: 'ignore' })
      else filho.kill('SIGKILL')
    }, minutos * 60000)
    filho.on('error', (e) => { clearTimeout(relogio); res({ ok: false, erro: e.message }) })
    filho.on('close', (status) => {
      clearTimeout(relogio)
      if (estourou) return res({ ok: false, erro: `passou de ${minutos} minutos` })
      let j = null
      try { j = JSON.parse(out) } catch {}
      if (!j) return res({ ok: false, erro: `saída do Claude ilegível (código ${status}) ${err.slice(0, 300)}` })
      const u = j.usage || {}
      const tokens = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)
      if (registrar) registrarGasto({ origem, tarefa, nivel: sel.nivel, modelo: sel.modelo, esforco: sel.esforco, custoUSD: Number(j.total_cost_usd) || 0, tokens, ok: !j.is_error })
      res({ ok: !j.is_error, texto: j.result || '', custoUSD: Number(j.total_cost_usd) || 0,
        tokens: (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
        erro: j.is_error ? String(j.result || j.subtype || 'erro').slice(0, 300) : '' })
    })
    // Se o Claude não abrir ou sair antes de ler o pedido, a escrita falha (EPIPE): sem isto o erro derrubava a rodada
    // inteira antes de gravar o resultado. O "close" logo abaixo já devolve a falha.
    filho.stdin.on('error', () => {})
    filho.stdin.end(pedido)
  })
}

/** Uma rodada para um projeto. executar é injetável (os testes usam um Claude falso). */
export async function rodadaProjeto(projeto, opc = {}) {
  // Marcador "rodando agora" (local/gerente/RODANDO-<apelido>, com o PID): a barra de estado do painel e da tela
  // da fila lê daqui. Apagado no fim; se este processo morrer, o PID morto faz o marcador valer nada.
  const pasta = opc.pasta || PASTA_GERENTE
  // Economia: rodada automática só chama o Claude se algo mudou desde a última (digital diferente). Manual sempre roda.
  const agora0 = opc.agora || new Date()
  const filaTexto = opc.filaTexto ?? process.env.GERENTE_FILA ?? ''
  const digital = digitalDoProjeto(projeto, lerFontes(projeto), filaTexto)
  if (opc.origem === 'automatica') {
    const hoje = lerTrabalhoDoDia(projeto.apelido, { pasta, agora: agora0 })
    if (hoje && nadaNovo(lerDigital(projeto.apelido, pasta), digital)) {
      hoje.conferidoEm = agora0.toISOString(); hoje.conferidoSemIA = true; hoje.nadaNovo = (hoje.nadaNovo || 0) + 1
      writeFileSync(join(pasta, hojeISO(agora0), `${projeto.apelido}.json`), JSON.stringify(hoje, null, 2))
      registrarLog(pasta, `${projeto.apelido}: nada novo (sem chamar o Claude)`, agora0)
      return { ...hoje, pulou: true }
    }
  }
  opc = { ...opc, digital }
  const marca = join(pasta, `RODANDO-${projeto.apelido}`)
  try { mkdirSync(pasta, { recursive: true }); writeFileSync(marca, JSON.stringify({ pid: process.pid, desde: Date.now(), texto: 'montando o plano do dia' })) } catch { /* marcador é só informação */ }
  try { return await rodadaProjetoInterna(projeto, opc) } finally { try { rmSync(marca, { force: true }) } catch { /* ok */ } }
}

async function rodadaProjetoInterna(projeto, { executar = executarClaude, pasta = PASTA_GERENTE, agora = new Date(), origem = 'manual', digital = '', modelos, gasto } = {}) {
  const t0 = Date.now()
  const fontes = lerFontes(projeto)
  const resumo = resumoGerente({ plano: fontes.plano, controle: fontes.controle })
  const base = { projeto: projeto.apelido, nome: projeto.nome, quando: agora.toISOString(), modo: 'só propõe', origem }
  // Economia: a 1ª rodada do dia é o planejamento (modelo forte); as extras do mesmo dia rodam no padrão.
  const anterior = lerTrabalhoDoDia(projeto.apelido, { pasta, agora })
  const escolha = escolher(anterior ? 'gerente_repeticao' : 'gerente_planejamento')
  let r
  if (resumo.aviso) r = { ...base, ok: false, aviso: resumo.aviso }
  else {
    const e = await executar(montarPedido(projeto, resumo, fontes.perguntas, arquivosDoProjeto(projeto.pasta), entregasDoProjeto(projeto.pasta, Date.now() - 3 * 86400000)), projeto.pasta, { modelo: process.env.GERENTE_MODELO || escolha.modelo, esforco: escolha.esforco, nivel: escolha.nivel, minutos: escolha.minutos, turnos: escolha.turnos, tarefa: anterior ? 'gerente_repeticao' : 'gerente_planejamento' })
    const obj = e.ok ? extrairJSON(e.texto) : null
    r = obj ? { ...base, ok: true, ...conferirResposta(obj, { ...resumo, raiz: projeto.pasta }) }
      : { ...base, ok: false, aviso: e.ok ? 'a resposta não veio no formato combinado' : `o Claude falhou: ${e.erro}` }
    r.custoUSD = e.custoUSD || 0
    r.nivel = escolha.nivel; r.modelo = process.env.GERENTE_MODELO || escolha.modelo; r.esforco = escolha.esforco
    r.tokens = e.tokens || 0
  }
  // Rodada que falhou não apaga o trabalho bom de antes: o painel continua mostrando as tarefas da última
  // rodada que deu certo, com o aviso da falha ao lado.
  if (!r.ok && anterior?.ok) r = { ...anterior, quando: anterior.quando, origem: r.origem, ultimaFalha: { quando: base.quando, aviso: r.aviso }, custoUSD: r.custoUSD, tokens: r.tokens }
  else if (r.ok) delete r.ultimaFalha
  // Limite de uso: erro de cota ou gasto do dia acima de 80% da meta -> intervalo de 60 min até amanhã, com aviso ao dono.
  const limite = ehErroDeLimite(r.ok ? r.ultimaFalha?.aviso : r.aviso) ? 'o Claude avisou que o limite de uso foi atingido' : (gastoPassouDe80({ agora, ...(modelos ? { modelos } : {}), ...(gasto ? { gasto } : {}) }) ? 'o gasto de hoje passou de 80% da meta diária' : '')
  if (limite) {
    marcarIntervalo60(pasta, limite, agora)
    r.avisoLimite = limite
    r.perguntas = Array.isArray(r.perguntas) ? r.perguntas : []
    const texto = `O gerente passou para o intervalo de 60 minutos até amanhã: ${limite}.`
    if (!r.perguntas.some((p) => p.texto === texto)) r.perguntas.push({ texto, mensagem: '', sugestao: 'Nada a fazer: amanhã volta para 30 minutos. Para mudar a meta, edite local/modelos.json.' })
    registrarLog(pasta, `${projeto.apelido}: intervalo de 60 min (${limite})`, agora)
  }
  if (r.ok && digital) gravarDigital(projeto.apelido, pasta, digital)
  r.conferidoEm = agora.toISOString(); r.conferidoSemIA = false; r.nadaNovo = anterior?.nadaNovo || 0
  r.segundos = Math.round((Date.now() - t0) / 1000)
  // Custo do dia: soma de todas as rodadas do dia (a rodada nova substitui o resultado, não o custo).
  r.rodadas = (anterior?.rodadas || (anterior ? 1 : 0)) + 1
  r.custoDiaUSD = Math.round(((anterior?.custoDiaUSD ?? anterior?.custoUSD ?? 0) + (r.custoUSD || 0)) * 10000) / 10000
  r.automaticaHoje = r.origem === 'automatica' || !!anterior?.automaticaHoje
  const dir = join(pasta, hojeISO(agora))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${projeto.apelido}.json`), JSON.stringify(r, null, 2))
  return r
}

/** Junta o que mudaria o plano do dia (sem IA): commit da main, plano, CONTROLE.md, perguntas e fila. Só leitura. */
export function digitalDoProjeto(projeto, fontes, filaTexto = '') {
  let commit = ''
  try {
    const x = spawnSync('git', ['-C', projeto.pasta, 'rev-parse', 'origin/main'], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
    if (x.status === 0) commit = x.stdout.trim()
  } catch { /* sem git: a digital vale sem o commit */ }
  return impressaoDigital({ commit, plano: fontes.plano, controle: fontes.controle, perguntas: fontes.perguntas, fila: filaTexto })
}

/** O painel lê aqui o resultado mais recente de hoje (ou null). */
export function lerTrabalhoDoDia(apelido, { pasta = PASTA_GERENTE, agora = new Date() } = {}) {
  const arq = join(pasta, hojeISO(agora), `${apelido}.json`)
  if (!existsSync(arq)) return null
  try { return JSON.parse(readFileSync(arq, 'utf8')) } catch { return null }
}

/** Marca uma tarefa proposta hoje: estado "na fila" (com o número na fila) ou "agora não". Só a tela da fila chama. */
export function marcarProposta(apelido, indice, estado, extra = {}, { pasta = PASTA_GERENTE, agora = new Date() } = {}) {
  if (!['na fila', 'agora não'].includes(estado)) throw new Error('estado inválido')
  const r = lerTrabalhoDoDia(apelido, { pasta, agora })
  const tarefa = r?.tarefas?.[indice]
  if (!tarefa) throw new Error('proposta não encontrada (o gerente pode ter rodado de novo; atualize a tela)')
  if (tarefa.estado) throw new Error(`essa proposta já está "${tarefa.estado}"`)
  Object.assign(tarefa, { ...extra, estado, marcadaEm: agora.toISOString() })
  writeFileSync(join(pasta, hojeISO(agora), `${apelido}.json`), JSON.stringify(r, null, 2))
  return tarefa
}

/** Descrição da tarefa para a fila (sem "|", até 800 caracteres). */
export const descricaoParaFila = (t) => `${t.titulo}.${t.mudar ? ` O que mudar: ${t.mudar}.` : ''}${t.escopo?.length ? ` Arquivos: ${[].concat(t.escopo).join(', ')}.` : ''}${t.teste ? ` Como testar: ${t.teste}.` : ''} Motivo (plano): ${t.item}${t.porque ? `. ${t.porque}` : ''}`.replace(/\.\./g, '.').replace(/\|/g, '/').replace(/\s+/g, ' ').trim().slice(0, 800)

/** Custo de cada dia (mais recente primeiro), para o painel. */
export function historicoCusto(apelido, { pasta = PASTA_GERENTE, dias = 7 } = {}) {
  if (!existsSync(pasta)) return []
  return readdirSync(pasta).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse().slice(0, dias).map((d) => {
    const arq = join(pasta, d, `${apelido}.json`)
    if (!existsSync(arq)) return null
    try { const j = JSON.parse(readFileSync(arq, 'utf8')); return { dia: d, custoUSD: j.custoDiaUSD ?? j.custoUSD ?? 0, rodadas: j.rodadas || 1 } } catch { return null }
  }).filter(Boolean)
}

/** Agenda: a rodada automática acontece uma vez por dia útil (seg a sex), a partir da hora combinada
    (GERENTE_HORA, padrão 8) e até 4 horas depois (computador desligado às 8h: roda ao ligar, até o meio-dia). */
export const HORA_GERENTE = Number(process.env.GERENTE_HORA) || 8
export function deveRodarAgora(agora, jaRodouHoje, hora = HORA_GERENTE) {
  const dia = agora.getDay()
  if (dia === 0 || dia === 6) return false
  const h = agora.getHours()
  return h >= hora && h < hora + 4 && !jaRodouHoje
}
export const jaRodouAutomaticaHoje = (apelido, opc = {}) => !!lerTrabalhoDoDia(apelido, opc)?.automaticaHoje

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const so = process.argv.slice(2).find((a) => !a.startsWith('--'))
  const origem = process.argv.includes('--automatica') ? 'automatica' : 'manual'
  const lista = lerProjetos().lista.filter((p) => so ? p.apelido === so : p.gerente === true)
  if (!lista.length) { console.log(so ? `Projeto "${so}" não encontrado.` : 'Nenhum projeto com "gerente": true no projetos.json.'); process.exit(0) }
  for (const p of lista) {
    console.log(`Gerente: ${p.nome}...`)
    const r = await rodadaProjeto(p, { origem })
    console.log(r.ok ? `  ${r.tarefas.length} tarefa(s), ${r.respostas.length} resposta(s), ${r.perguntas.length} pergunta(s); custo US$ ${r.custoUSD.toFixed(2)}; ${r.segundos} s`
      : `  sem plano do dia: ${r.aviso}`)
  }
}
