/*
 * Chat com o robô, ETAPA 2 de 3: AGIR.
 * O Claude devolve, junto da resposta, até 5 "ações". Aqui elas são conferidas, classificadas e executadas
 * SÓ pelas peças que já existem (fila do robô, ordens com validade, pausa, CONTROLE.md, mensagem pronta):
 *   classificar(acao, projeto, pessoas)  ->  "agir" | "cartao" | "recusar" (com o motivo)
 *   agir     o painel executa e avisa o resultado no chat;
 *   cartao   vira um cartão com "Confirmar" e "Cancelar" (valem 24 h; só o botão confirma, nunca texto digitado);
 *   recusar  não faz e explica (ex.: mensagem para alguém que não está na lista de pessoas).
 * Tudo vai para local/chat/registro.jsonl com o motivo; tarefas postas vão também para local/gerente/decisoes.jsonl.
 * Tipos de ação: fila, ordem, pausar, retomar, responder, mensagem. Qualquer outro é ignorado e registrado.
 * Pessoas (para mensagens prontas): chave de topo "pessoas" do local/projetos.json (fora do git):
 *   [{ "nome", "projeto", "papel", "assuntos": [...] }]. A mensagem só é PREPARADA; o dono envia.
 * Dependências injetáveis (testes): ctx.fila { ativa(), tarefas(), pastas(projeto), caminhoDe(pasta), adicionar(d) },
 * ctx.pasta (local/chat), ctx.pastaGerente, ctx.pastaEmpurrador, ctx.arqProjetos, ctx.agora.
 */
import { existsSync, readFileSync, appendFileSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { guardarMensagem, registrar, pastaChat, lerCartoes, gravarCartao, estadoDoCartao, VALIDADE_CARTAO_MS } from './chat.mjs'
import { achaSensivel, podeSozinho, MAX_POR_DIA, TIPOS, pastaParaTarefa, arquivosFaltando, registrarDecisao, postasHoje, arquivoPausa, acrescentarDecidido, bate, semAcento, lerPessoas, perguntasPendentes, casaComPendente, respondidasHoje, MAX_RESPOSTAS_DIA, chavePergunta, ARQ_RESPONDIDAS, lerJson, gravarAtomico } from './gerente_auto.mjs'
import { PASTA_GERENTE, descricaoParaFila, lerTrabalhoDoDia } from './gerente_rodada.mjs'
import { trabalhoPendente } from './pergunta_feita.mjs'
import { absolutoNoProjeto, ARQ_PROJETOS, lerProjetos } from './projetos.mjs'
import { pastasRobo } from './robo.mjs'
import { gravarOrdem, encerrarOrdens, horaDe } from './ordens.mjs'
import { PASTA_DADOS as pastaEmpurradorPadrao } from '../ganchos/empurrador.mjs'

export const MAX_ACOES = 5
/** Teto de respostas automáticas (gravadas como decisão) por projeto e por dia: o mesmo do gerente, contado junto. */
export const MAX_RESPOSTAS_CHAT = MAX_RESPOSTAS_DIA
export const LIM = { titulo: 120, item: 200, porque: 300, texto: 600, pergunta: 300, resposta: 600, assunto: 120, mensagem: 1200, nome: 60 }
const PRIORIDADES = ['ALTA', 'MEDIA', 'BAIXA']
const PRECISA_PROJETO = ['fila', 'ordem', 'pausar', 'retomar', 'responder']
/** Mexer no painel em uso (reiniciar, portas 8766/8770): sempre confirmação. */
const PAINEL_EM_USO = /reinici|restart|\b(?:8766|8770)\b|painel em uso|parar o painel|desligar o painel|derrubar o painel/

const corta = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t }
const hojeISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/* ---------------- pessoas ---------------- */

/** Pessoas do projetos.json (chave de topo "pessoas"). Entradas sem nome ficam de fora. */
export function lerPessoasChat(arq = ARQ_PROJETOS) {
  try {
    const j = JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, ''))
    return (Array.isArray(j?.pessoas) ? j.pessoas : []).filter((p) => p && typeof p.nome === 'string' && p.nome.trim()).map((p) => ({
      nome: p.nome.trim().slice(0, LIM.nome), projeto: typeof p.projeto === 'string' ? p.projeto.trim() : '', papel: typeof p.papel === 'string' ? p.papel.trim().slice(0, 80) : '',
      assuntos: Array.isArray(p.assuntos) ? p.assuntos.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 60)).slice(0, 20) : [],
    }))
  } catch { return [] }
}
const doProjeto = (p, apelido) => !apelido || !p.projeto || p.projeto === apelido || p.projeto === 'todos'
/** Pessoas que valem na conversa: as do projeto (e as sem projeto); na visão geral, todas. */
export const pessoasDoChat = (conversa, arq) => lerPessoasChat(arq).filter((p) => conversa === 'geral' || doProjeto(p, conversa))
const igual = (a, b) => semAcento(a).trim() === semAcento(b).trim()
export function acharPessoa(para, pessoas, projeto) {
  const t = semAcento(para).trim()
  if (!t) return null
  const ok = (pessoas || []).filter((p) => doProjeto(p, projeto?.apelido))
  return ok.find((p) => igual(p.nome, t)) || (ok.filter((p) => semAcento(p.nome).split(/\s+/)[0] === t).length === 1 ? ok.find((p) => semAcento(p.nome).split(/\s+/)[0] === t) : null) || null
}

/* ---------------- ler as ações do Claude ---------------- */

const txt = (v, n) => corta(v, n)
const txtLongo = (v, n) => String(v ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, n)

/** Confere uma ação bruta. Devolve a ação limpa ou { erro }. */
export function normalizarAcao(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return { erro: 'ação inválida' }
  const tipo = String(a.tipo || '')
  const projeto = txt(a.projeto, 31)
  if (tipo === 'fila') {
    const titulo = txt(a.titulo, LIM.titulo)
    if (!titulo) return { erro: 'fila sem título' }
    const escopo = (Array.isArray(a.escopo) ? a.escopo : a.escopo ? [a.escopo] : []).map((x) => txt(x, 120)).filter(Boolean).slice(0, 8)
    return { tipo, projeto, titulo, item: txt(a.item, LIM.item) || titulo, porque: txt(a.porque, LIM.porque),
      tipoTarefa: TIPOS.includes(a.tipoTarefa) ? a.tipoTarefa : 'outro', mexeNoBanco: a.mexeNoBanco === false ? false : true, escopo,
      maxArquivos: Math.min(Math.max(Math.round(Number(a.maxArquivos)) || 5, 1), 20), prioridade: PRIORIDADES.includes(String(a.prioridade).toUpperCase()) ? String(a.prioridade).toUpperCase() : 'MEDIA' }
  }
  if (tipo === 'ordem') {
    const texto = txt(a.texto, 300)
    const minutos = Math.round(Number(a.minutos))
    if (!texto) return { erro: 'ordem sem texto' }
    if (!Number.isFinite(minutos) || minutos < 1) return { erro: 'ordem sem validade' }
    return { tipo, projeto, texto, minutos: Math.min(minutos, 720) }
  }
  if (tipo === 'pausar' || tipo === 'retomar') return { tipo, projeto }
  if (tipo === 'responder') {
    const pergunta = txt(a.pergunta, LIM.pergunta), resposta = txt(a.resposta, LIM.resposta)
    return pergunta && resposta ? { tipo, projeto, pergunta, resposta, porque: txt(a.porque, LIM.porque) } : { erro: 'resposta sem pergunta ou sem texto' }
  }
  if (tipo === 'mensagem') {
    const para = txt(a.para, LIM.nome), texto = txtLongo(a.texto, LIM.mensagem)
    return para && texto ? { tipo, projeto, para, assunto: txt(a.assunto, LIM.assunto), texto } : { erro: 'mensagem sem destinatário ou sem texto' }
  }
  return { erro: `tipo de ação desconhecido (“${txt(tipo, 30) || 'vazio'}”)` }
}

/** Lista bruta -> { acoes, ignoradas: [motivo] }. No máximo 5 ações. */
export function normalizarAcoes(brutas) {
  const acoes = [], ignoradas = []
  const lista = Array.isArray(brutas) ? brutas : []
  for (const b of lista) {
    if (acoes.length >= MAX_ACOES) { ignoradas.push(`passou de ${MAX_ACOES} ações; as outras foram ignoradas`); break }
    const n = normalizarAcao(b)
    if (n.erro) ignoradas.push(n.erro); else acoes.push(n)
  }
  return { acoes, ignoradas }
}

/* ---------------- classificar ---------------- */

const textoDaAcao = (a) => {
  if (a.tipo === 'fila') return [a.titulo, a.item, a.porque, ...a.escopo].join(' \n ')
  if (a.tipo === 'ordem') return a.texto
  if (a.tipo === 'responder') return [a.pergunta, a.resposta, a.porque].join(' \n ')
  if (a.tipo === 'mensagem') return [a.assunto, a.texto].join(' \n ')
  return ''
}

/** Palavra sensível (famílias do gerente + painel em uso) ou null. nomes: pessoas "só do dono" do gerente (não vale em mensagem). */
export function sensivelDaAcao(a, projeto, nomes = []) {
  const t = textoDaAcao(a)
  if (!t) return null
  const s = achaSensivel(t, { bloqueia: projeto?.gerenteBloqueia || [], pessoas: a.tipo === 'mensagem' ? [] : nomes })
  if (s) return s
  const m = PAINEL_EM_USO.exec(semAcento(t))
  return m ? `mexe no painel em uso (“${m[0]}”)` : null
}

const tarefaDe = (a) => ({ titulo: a.titulo, item: a.item, porque: a.porque, tipo: a.tipoTarefa, mexeNoBanco: a.mexeNoBanco, escopo: a.escopo, maxArquivos: a.maxArquivos, prioridade: a.prioridade })

/**
 * Decide o que fazer com uma ação. Função pura.
 * pessoas: lista do projetos.json; opc.nomes: nomes "só do dono" do gerente (projetos.json > gerente.pessoas).
 */
export function classificar(acao, projeto, pessoas = [], { nomes = [] } = {}) {
  if (!acao || !['fila', 'ordem', 'pausar', 'retomar', 'responder', 'mensagem'].includes(acao.tipo)) return { decisao: 'recusar', motivo: 'tipo de ação desconhecido' }
  if (acao.tipo === 'mensagem' && !acharPessoa(acao.para, pessoas, projeto)) return { decisao: 'recusar', motivo: `não sei quem é “${acao.para}” na lista de pessoas deste projeto; preciso saber a quem enviar` }
  const s = sensivelDaAcao(acao, projeto, nomes)
  if (s) return { decisao: 'cartao', motivo: `assunto sensível: ${s}` }
  if (acao.tipo === 'fila') {
    const v = podeSozinho(tarefaDe(acao), projeto || {}, { pessoas: nomes })
    return v.ok ? { decisao: 'agir', motivo: v.motivo } : { decisao: 'cartao', motivo: v.motivo }
  }
  if (acao.tipo === 'mensagem') return { decisao: 'agir', motivo: 'só prepara o texto; o dono envia' }
  if (acao.tipo === 'responder') return { decisao: 'agir', motivo: 'pergunta simples, sem assunto sensível' }
  if (acao.tipo === 'ordem') return { decisao: 'agir', motivo: 'ordem com validade, sem assunto sensível' }
  return { decisao: 'agir', motivo: acao.tipo === 'pausar' ? 'pausar é sempre seguro' : 'retomar o que o dono pausou' }
}

/** Texto simples do que a ação faz (para o cartão e os avisos). */
export function descreverAcao(a, projeto) {
  const onde = projeto ? ` no projeto ${projeto.nome}` : ''
  if (a.tipo === 'fila') return `Pôr na fila do robô${onde} a tarefa “${a.titulo}” (${a.tipoTarefa}, até ${a.maxArquivos} arquivo(s)${a.mexeNoBanco === false ? '' : ', pode mexer no banco'}).`
  if (a.tipo === 'ordem') return `Anotar a ordem${onde}: “${a.texto}”, valendo por ${a.minutos} minuto(s); as sessões do projeto seguem sozinhas enquanto valer.`
  if (a.tipo === 'pausar') return `Pausar o gerente e o empurrador${onde}.`
  if (a.tipo === 'retomar') return `Religar o gerente e o empurrador${onde}.`
  if (a.tipo === 'responder') return `Anotar no CONTROLE.md${onde} a resposta à pergunta “${a.pergunta}”: ${a.resposta}`
  if (a.tipo === 'mensagem') return `Preparar uma mensagem para ${a.para}${a.assunto ? ` (assunto: ${a.assunto})` : ''}.`
  return 'Ação desconhecida.'
}

/* ---------------- executar ---------------- */

const areaDoEscopo = (escopo) => (String(escopo?.[0] || 'geral').split(/[\\/]/)[0].toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'geral').slice(0, 30)

/** Os ganchos com a fila de verdade (robo/escalonador.mjs), só quando alguma ação precisa. */
export async function filaPadrao() {
  const E = await import('../robo/escalonador.mjs')
  const { dados } = pastasRobo()
  const arq = join(dados, 'FILA_ATUAL.md')
  return { ativa: () => !existsSync(join(dados, 'PAUSAR')), tarefas: () => E.lerFila(arq).tarefas, pastas: (pj) => E.pastasDoProjeto(pj), caminhoDe: E.caminhoDaPasta, adicionar: (d) => E.adicionarTarefa(arq, d) }
}

const pastasDoCtx = (ctx) => ({
  gerente: ctx.pastaGerente || PASTA_GERENTE,
  empurrador: ctx.pastaEmpurrador || pastaEmpurradorPadrao(),
  chat: ctx.pasta || pastaChat(),
})
const apagarSeExiste = (a) => { try { if (existsSync(a)) { unlinkSync(a); return true } } catch { /* ok */ } return false }

/**
 * Executa UMA ação (já classificada como "agir", ou confirmada num cartão: ctx.forcado = true).
 * Devolve { ok, texto, mensagemPronta? }. Nunca lança: erro vira { ok: false }.
 * Confirmada, a fila ainda respeita a pasta do gerente (.trabalho/gerente-*), a fila pausada, o limite do dia e a duplicata.
 */
export async function executar(a, projeto, ctx = {}) {
  const agora = ctx.agora || new Date()
  const P = pastasDoCtx(ctx)
  try {
    if (a.tipo === 'fila') {
      const fila = ctx.fila || await filaPadrao()
      const opc = { pasta: P.gerente, agora }
      const reg = (decisao, motivo) => registrarDecisao({ projeto: projeto.apelido, decisao, motivo, item: a.titulo }, opc)
      if (!fila.ativa()) { reg('não pôs (chat)', 'fila do robô pausada'); return { ok: false, texto: 'Não pus na fila: a fila do robô está pausada.' } }
      if (postasHoje(projeto.apelido, opc) >= MAX_POR_DIA) { reg('não pôs (chat)', `limite do dia (${MAX_POR_DIA} tarefas)`); return { ok: false, texto: `Não pus na fila: limite do dia (${MAX_POR_DIA} tarefas por projeto).` } }
      const t = tarefaDe(a)
      const faltam = arquivosFaltando(projeto, t.escopo)
      if (faltam.length) { reg('não pôs (chat)', `arquivo que não existe: ${faltam.join(', ')}`); return { ok: false, texto: `Não pus na fila: arquivo que não existe: ${faltam.join(', ')}. Confira o caminho.` } }
      const filaT = fila.tarefas()
      const iguais = filaT.filter((f) => bate(f.descricao, t))
      if (iguais.some((f) => [' ', '~', 'x'].includes(f.status))) { reg('não pôs (chat)', `já está na fila (${iguais[0].id})`); return { ok: false, texto: `Não pus na fila: já existe a tarefa ${iguais[0].id} igual.` } }
      const onde = pastaParaTarefa(fila.pastas(projeto), filaT, { projeto, caminhoDe: fila.caminhoDe })
      const livre = onde?.pasta
      if (!livre) { reg('não pôs (chat)', 'sem pasta de trabalho do gerente livre'); return { ok: false, texto: 'Não pus na fila: não há pasta de trabalho livre do gerente (.trabalho/gerente-1).' } }
      const id = fila.adicionar({ prioridade: t.prioridade, area: areaDoEscopo(t.escopo), pasta: livre, depende: onde.depende, descricao: descricaoParaFila(t), escopo: t.escopo.join(', '), maxArquivos: String(t.maxArquivos || '') })
      reg('pôs na fila (chat)', `${ctx.forcado ? 'confirmado pelo dono' : ctx.motivo || 'liberado pelas regras'}; pasta ${livre}; tarefa ${id}`)
      return { ok: true, texto: `Pus na fila: ${id} — ${a.titulo}${onde.depende.length ? ` (espera a ${onde.depende.join(', ')} liberar a pasta de trabalho)` : ''}.` }
    }
    if (a.tipo === 'ordem') {
      const o = gravarOrdem({ projeto: projeto.apelido, texto: a.texto, minutos: a.minutos }, { pasta: P.chat, agora })
      const pausado = existsSync(join(P.empurrador, `PAUSAR-${projeto.apelido}`)) || existsSync(arquivoPausa(projeto.apelido, P.gerente))
      return { ok: true, texto: `Ordem anotada em ${projeto.nome}, valendo até ${horaDe(o.ate)}: ${o.texto}${pausado ? ' (atenção: o projeto está pausado; diga "pode seguir" para religar)' : ''}` }
    }
    if (a.tipo === 'pausar') {
      mkdirSync(P.gerente, { recursive: true }); mkdirSync(P.empurrador, { recursive: true })
      const marca = `pausado pelo chat em ${agora.toLocaleString('pt-BR')}\n`
      writeFileSync(arquivoPausa(projeto.apelido, P.gerente), marca)
      writeFileSync(join(P.empurrador, `PAUSAR-${projeto.apelido}`), marca)
      const n = encerrarOrdens(projeto.apelido, { pasta: P.chat, agora })
      return { ok: true, texto: `Pausei o gerente e o empurrador de ${projeto.nome}${n ? ` e encerrei ${n} ordem(ns) com validade` : ''}. Para religar: "pode seguir".` }
    }
    if (a.tipo === 'retomar') {
      const g = apagarSeExiste(arquivoPausa(projeto.apelido, P.gerente)), e = apagarSeExiste(join(P.empurrador, `PAUSAR-${projeto.apelido}`))
      return { ok: true, texto: g || e ? `Religuei o gerente e o empurrador de ${projeto.nome}.` : `${projeto.nome} não estava pausado.` }
    }
    if (a.tipo === 'responder') {
      const opc = { pasta: P.gerente, agora }
      const recusa = (motivo, texto) => {
        try { registrarDecisao({ projeto: projeto.apelido, decisao: 'não respondeu (chat)', motivo, item: a.pergunta }, opc) } catch { /* o registro é só informação */ }
        return { ok: false, texto: `Não anotei a resposta (nada foi decidido): ${texto || motivo}` }
      }
      const controle = absolutoNoProjeto(projeto, projeto.controle)
      if (!controle) return { ok: false, texto: 'Não anotei a resposta: este projeto não tem CONTROLE.md configurado.' }
      // 1) assunto sensível: só com a confirmação do dono (cartão).
      if (!ctx.forcado) {
        const s = sensivelDaAcao(a, projeto, lerPessoas(ctx.arqProjetos))
        if (s) return recusa(`assunto sensível: ${s}`, `assunto sensível (${s}); só com a sua confirmação.`)
      }
      // 2) a pergunta tem de estar pendente NESTE projeto (CONTROLE.md, local/PERGUNTAS.md ou trabalho do dia do gerente).
      const doDia = trabalhoPendente(lerTrabalhoDoDia(projeto.apelido, opc), projeto, ctx.entregas ? { entregas: ctx.entregas } : {})
      const pendentes = [...perguntasPendentes(projeto), ...((doDia?.perguntas || []).map((q) => q.texto).filter(Boolean))]
      if (!casaComPendente(a.pergunta, pendentes)) return recusa('a pergunta não está entre as pendentes (CONTROLE.md, local/PERGUNTAS.md ou trabalho do dia)', `essa pergunta não está entre as pendentes de ${projeto.nome}.`)
      // 3) repetida: já respondida (registro do gerente ou linha "→" no CONTROLE.md).
      const chave = chavePergunta(a.pergunta)
      const arqResp = ARQ_RESPONDIDAS(P.gerente)
      const mapa = lerJson(arqResp, {})
      const noControle = existsSync(controle) && readFileSync(controle, 'utf8').split('\n').some((l) => l.includes('→') && chavePergunta(l).includes(chave))
      if (mapa[projeto.apelido]?.[chave] || noControle) return recusa('pergunta já respondida', 'essa pergunta já foi respondida.')
      // 4) limite diário.
      if (respondidasHoje(projeto.apelido, opc) >= MAX_RESPOSTAS_CHAT) return recusa(`limite do dia (${MAX_RESPOSTAS_CHAT} respostas sozinho)`, `limite do dia (${MAX_RESPOSTAS_CHAT} respostas por projeto).`)
      acrescentarDecidido(controle, `${hojeISO(agora)} (decidido pelo gerente, pelo chat): ${a.pergunta} → ${a.resposta}. Motivo: ${(a.porque || ctx.motivo || 'resposta simples').replace(/[.\s]+$/, '')}`)
      ;(mapa[projeto.apelido] ||= {})[chave] = { quando: agora.toISOString() }
      mkdirSync(P.gerente, { recursive: true })
      gravarAtomico(arqResp, JSON.stringify(mapa, null, 2))
      registrarDecisao({ projeto: projeto.apelido, decisao: 'respondeu', motivo: `pelo chat; ${a.porque || ctx.motivo || 'resposta simples'}`, item: a.pergunta }, opc)
      return { ok: true, texto: `Anotei no CONTROLE.md: ${corta(a.pergunta, 120)}` }
    }
    if (a.tipo === 'mensagem') {
      mkdirSync(P.chat, { recursive: true })
      const id = randomBytes(8).toString('hex')
      appendFileSync(join(P.chat, 'mensagens.jsonl'), JSON.stringify({ id, quando: agora.toISOString(), para: a.para, assunto: a.assunto, texto: a.texto, projeto: projeto?.apelido || '' }) + '\n')
      return { ok: true, texto: `Mensagem para ${a.para} preparada. Copie e envie você mesmo.`, mensagemPronta: { id } }
    }
    return { ok: false, texto: 'Ação desconhecida.' }
  } catch (e) { return { ok: false, texto: `Não consegui: ${corta(e.message, 200)}` } }
}

/* ---------------- fluxo de uma resposta com ações ---------------- */

const projetoDaAcao = (a, conversa, lista) => {
  const apelido = conversa === 'geral' ? a.projeto : conversa
  return lista.find((p) => p.apelido === apelido) || null
}

function novoCartao(conversa, a, projeto, descricao, motivo, ctx) {
  const P = pastasDoCtx(ctx), agora = ctx.agora || new Date()
  const id = randomBytes(8).toString('hex')
  const pronta = a.tipo === 'mensagem' && !motivo
  gravarCartao(id, { id, conversa, projeto: projeto?.apelido || '', acao: a, descricao, motivo: motivo || '', estado: pronta ? 'pronta' : 'aguardando', criado: agora.toISOString(), vence: pronta ? null : new Date(agora.getTime() + VALIDADE_CARTAO_MS).toISOString() }, { pasta: P.chat })
  guardarMensagem(conversa, { tipo: 'cartao', texto: descricao, acoes: [a], cartao: { id } }, { pasta: P.chat, agora })
  return id
}

/**
 * Depois da resposta do robô: confere as ações, executa as que podem agir, avisa o resultado de cada uma
 * e grava os cartões das que precisam de confirmação. Devolve a lista de resultados (para os testes).
 * ctx: { lista, pasta, fila, pastaGerente, pastaEmpurrador, arqProjetos, agora }
 */
export async function processarAcoes(conversa, brutas, ctx = {}) {
  const lista = ctx.lista || lerProjetos().lista
  const P = pastasDoCtx(ctx), agora = ctx.agora || new Date()
  const aviso = (texto) => guardarMensagem(conversa, { tipo: 'aviso', texto }, { pasta: P.chat, agora })
  const reg = (extra) => registrar(conversa, 'acao', extra, { pasta: P.chat, agora })
  const { acoes, ignoradas } = normalizarAcoes(brutas)
  for (const m of ignoradas) { reg({ tipo: 'ignorada', decisao: 'ignorada', motivo: m }); aviso(`Ignorei uma ação: ${m}.`) }
  const pessoas = lerPessoasChat(ctx.arqProjetos)
  const nomes = lerPessoas(ctx.arqProjetos)
  const resultados = []
  for (const a of acoes) {
    const projeto = projetoDaAcao(a, conversa, lista)
    if (!projeto && PRECISA_PROJETO.includes(a.tipo)) {
      reg({ tipo: a.tipo, decisao: 'recusou', motivo: 'projeto não informado' }); aviso(`Não fiz “${corta(descreverAcao(a, null), 100)}”: de qual projeto você está falando?`)
      resultados.push({ acao: a, decisao: 'recusar' }); continue
    }
    const c = classificar(a, projeto, pessoas, { nomes })
    if (c.decisao === 'recusar') {
      reg({ tipo: a.tipo, decisao: 'recusou', motivo: c.motivo })
      aviso(a.tipo === 'mensagem' ? `Não preparei a mensagem: a quem devo enviar? Não encontrei “${a.para}” na lista de pessoas${pessoas.length ? ` (${pessoas.filter((p) => doProjeto(p, projeto?.apelido)).map((p) => p.nome).join(', ') || 'ninguém deste projeto'})` : ' (a lista está vazia)'}.` : `Não fiz: ${c.motivo}.`)
      resultados.push({ acao: a, ...c }); continue
    }
    if (c.decisao === 'cartao') {
      const id = novoCartao(conversa, a, projeto, `${descreverAcao(a, projeto)} Peço confirmação porque: ${c.motivo}.`, c.motivo, ctx)
      reg({ tipo: a.tipo, decisao: 'cartao', motivo: c.motivo }); resultados.push({ acao: a, ...c, cartao: id }); continue
    }
    const r = await executar(a, projeto, { ...ctx, agora, motivo: c.motivo })
    reg({ tipo: a.tipo, decisao: r.ok ? 'agiu' : 'não agiu', motivo: r.ok ? c.motivo : r.texto })
    aviso(r.texto)
    if (r.ok && a.tipo === 'mensagem') {
      const id = novoCartao(conversa, a, projeto, `Mensagem pronta para ${a.para}`, '', ctx)
      resultados.push({ acao: a, ...c, ...r, cartao: id }); continue
    }
    resultados.push({ acao: a, ...c, ...r })
  }
  return resultados
}

/**
 * Decisão do dono num cartão ("confirmar" ou "cancelar"), vinda SÓ do botão (rota /acao/chat-cartao).
 * Cada cartão só se decide uma vez; vencido (24 h) não executa. Devolve { ok, motivo?, texto? }.
 */
export async function decidirCartao(conversa, id, decisao, ctx = {}) {
  const lista = ctx.lista || lerProjetos().lista
  const P = pastasDoCtx(ctx), agora = ctx.agora || new Date()
  if (!['confirmar', 'cancelar'].includes(decisao)) return { ok: false, motivo: 'decisão inválida' }
  const c = lerCartoes(P.chat)[String(id)]
  if (!c || c.conversa !== conversa || !c.acao) return { ok: false, motivo: 'cartão não encontrado', naoAchou: true }
  const estado = estadoDoCartao(c, agora)
  if (estado === 'vencido' && c.estado === 'aguardando') { gravarCartao(c.id, { estado: 'vencido' }, { pasta: P.chat }); registrar(conversa, 'acao', { tipo: c.acao.tipo, decisao: 'vencido', motivo: 'passou de 24 horas' }, { pasta: P.chat, agora }); return { ok: false, motivo: 'cartão vencido' } }
  if (c.estado !== 'aguardando') return { ok: false, motivo: `este cartão já foi decidido (${estado})` }
  const aviso = (texto) => guardarMensagem(conversa, { tipo: 'aviso', texto }, { pasta: P.chat, agora })
  gravarCartao(c.id, { estado: decisao === 'confirmar' ? 'confirmado' : 'cancelado', decididoEm: agora.toISOString() }, { pasta: P.chat })   // antes de agir: nunca executa duas vezes
  if (decisao === 'cancelar') {
    registrar(conversa, 'acao', { tipo: c.acao.tipo, decisao: 'cancelado', motivo: 'cancelado pelo dono' }, { pasta: P.chat, agora })
    aviso(`Cancelado: ${corta(c.descricao, 140)}`)
    return { ok: true, texto: 'cancelado' }
  }
  const projeto = lista.find((p) => p.apelido === c.projeto) || null
  if (!projeto && PRECISA_PROJETO.includes(c.acao.tipo)) { aviso('Não consegui executar: o projeto deste cartão não existe mais.'); return { ok: false, motivo: 'projeto desconhecido' } }
  const r = await executar(c.acao, projeto, { ...ctx, agora, forcado: true, motivo: 'confirmado pelo dono' })
  registrar(conversa, 'acao', { tipo: c.acao.tipo, decisao: r.ok ? 'confirmado' : 'confirmado, não agiu', motivo: r.ok ? 'confirmado pelo dono' : r.texto }, { pasta: P.chat, agora })
  aviso(r.ok ? `Confirmado por você. ${r.texto}` : r.texto)
  if (r.ok && c.acao.tipo === 'mensagem') novoCartao(conversa, c.acao, projeto, `Mensagem pronta para ${c.acao.para}`, '', ctx)
  return { ok: r.ok, texto: r.texto }
}

/** "pare" / "pode seguir" (mensagem curta): age na hora, sem chamar o Claude. Na visão geral, vale para todos os projetos. */
export async function comandoRapido(conversa, qual, ctx = {}) {
  const lista = ctx.lista || lerProjetos().lista
  const P = pastasDoCtx(ctx), agora = ctx.agora || new Date()
  const alvos = conversa === 'geral' ? lista.filter((p) => p.gerente || p.empurrador || ordensDe(p, P.chat, agora)) : lista.filter((p) => p.apelido === conversa)
  const saidas = []
  for (const p of alvos) saidas.push((await executar({ tipo: qual }, p, { ...ctx, agora })).texto)
  const texto = saidas.length ? saidas.join('\n') : 'Nenhum projeto com gerente ou empurrador para mexer.'
  guardarMensagem(conversa, { tipo: 'robo', texto, acoes: [{ tipo: qual }] }, { pasta: P.chat, agora })
  registrar(conversa, 'acao', { tipo: qual, decisao: 'agiu', motivo: 'comando curto, sem chamar o Claude' }, { pasta: P.chat, agora })
  return { ok: true, texto }
}
import { ordensValidas, lerOrdens } from './ordens.mjs'
const ordensDe = (p, pasta, agora) => ordensValidas(p.apelido, agora, lerOrdens(pasta)).length > 0
