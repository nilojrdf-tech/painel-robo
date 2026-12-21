/**
 * "Pôr na fila" e "Agora não" de uma proposta do gerente, direto pelo painel (funciona também no acesso remoto autenticado,
 * sem abrir a porta do robô). É o mesmo caminho do cartão de confirmação do Chat_IA: o clique do dono vale como confirmação
 * (ctx.forcado), e a ação ainda respeita a pasta do gerente, a fila pausada, o limite do dia, a duplicata e o escopo que existe.
 * A proposta é achada pelo título (a tela mostra só as pendentes, então o número da lista não serve).
 */
import { lerTrabalhoDoDia, marcarProposta } from './gerente_rodada.mjs'
import { executar } from './chat_acoes.mjs'
import { somenteTelaRobo, TEXTO_SOMENTE_TELA } from './estado_robo.mjs'

export async function agirNaProposta({ apelido, titulo, decisao }, { lista, ctx = {}, somenteTela = somenteTelaRobo() } = {}) {
  if (somenteTela) return { ok: false, status: 409, texto: 'Recusado: ' + TEXTO_SOMENTE_TELA }
  if (decisao !== 'fila' && decisao !== 'agora-nao') return { ok: false, status: 400, texto: 'decisão desconhecida' }
  const projeto = (lista || []).find((p) => p.gerente && p.apelido === String(apelido || ''))
  if (!projeto) return { ok: false, status: 400, texto: 'projeto sem gerente ligado' }
  const nome = String(titulo || '').trim()
  if (!nome || nome.length > 400) return { ok: false, status: 400, texto: 'proposta inválida' }
  const r = lerTrabalhoDoDia(projeto.apelido, ctx.agora ? { agora: ctx.agora, pasta: ctx.pastaGerente || undefined } : ctx.pastaGerente ? { pasta: ctx.pastaGerente } : {})
  const indice = (r?.tarefas || []).findIndex((t) => !t.estado && t.titulo === nome)
  if (indice < 0) return { ok: false, status: 409, texto: 'proposta não encontrada ou já usada; atualize a tela' }
  const opc = ctx.pastaGerente ? { pasta: ctx.pastaGerente, ...(ctx.agora ? { agora: ctx.agora } : {}) } : (ctx.agora ? { agora: ctx.agora } : {})
  if (decisao === 'agora-nao') {
    marcarProposta(projeto.apelido, indice, 'agora não', {}, opc)
    return { ok: true, texto: 'Proposta deixada para depois.' }
  }
  const t = r.tarefas[indice]
  const res = await executar({ ...t, tipo: 'fila', tipoTarefa: t.tipo }, projeto, { ...ctx, forcado: true, motivo: 'clique do dono no painel' })
  if (!res.ok) return { ok: false, status: 409, texto: res.texto }
  const filaId = /\b(T\d+)\b/.exec(res.texto || '')?.[1]
  // O gerente pode ter regravado o arquivo do dia durante a ação: acha a proposta de novo pelo título antes de marcar.
  try {
    const de = lerTrabalhoDoDia(projeto.apelido, ctx.pastaGerente ? { pasta: ctx.pastaGerente, ...(ctx.agora ? { agora: ctx.agora } : {}) } : ctx.agora ? { agora: ctx.agora } : {})
    const j = (de?.tarefas || []).findIndex((x) => !x.estado && x.titulo === nome)
    if (j >= 0) marcarProposta(projeto.apelido, j, 'na fila', filaId ? { filaId } : {}, opc)
  } catch { /* a tarefa já está na fila; a marca é só da tela */ }
  return { ok: true, texto: res.texto }
}
