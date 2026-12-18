/*
 * Chat_IA: perguntas de STATUS que dá para responder só com regras e com os dados do painel.
 * Não chama o Claude (custo zero). A resposta sai marcada "respondido sem IA".
 *   "o que está rodando?"      -> estado do robô (fila e gerente)
 *   "o que espera por mim?"    -> itens esperando o dono (controle, fila, perguntas do gerente)
 *   "quanto gastou hoje?"      -> gasto de IA do dia e a meta
 * Só mensagens curtas (até 90 letras) que sejam claramente uma dessas perguntas; o resto vai para o Claude.
 */
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { estadoRobo } from './estado_robo.mjs'
import { tarefasDoProjeto, custoDoDia } from './chat.mjs'
import { lerControle } from './gerente.mjs'
import { absolutoNoProjeto } from './projetos.mjs'
import { gastoPorDia, avisoMeta } from './modelos.mjs'

export const MARCA_SEM_IA = '(respondido sem IA)'
const sa = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim()

/** 'rodando' | 'espera' | 'gasto' | null */
export function reconhecerStatus(texto) {
  const t = sa(texto)
  if (!t || t.length > 90) return null
  if (/quanto (a gente |ja |nos )?(gastou|gastamos|gastei|gasto|custou)|(gasto|custo) (de |do )?hoje|quanto (foi|esta) o gasto/.test(t)) return 'gasto'
  if (/o que (esta |ta )?(esperando|espera|falta)\b.*\b(mim|eu|voce|meu)|(esperando|pendente|pendencias?) (por |pra |para )?(mim|eu)|o que (eu )?(preciso|tenho que) (fazer|decidir|responder)|o que voce precisa de mim/.test(t)) return 'espera'
  if (/^(o que|oque|que) (esta |ta |estao )?(rodando|acontecendo|fazendo)|em que pe (esta|estamos)|^(status|situacao)( agora)?$|o que (voce )?esta fazendo/.test(t)) return 'rodando'
  return null
}

function esperandoDoProjeto(p, dados) {
  let ctl = { esperando: [] }
  try { ctl = lerControle(readFileSync(absolutoNoProjeto(p, p.controle), 'utf8')) } catch { /* sem controle */ }
  const fila = tarefasDoProjeto(p, { dados }).filter((t) => t.status === 'aguardando você' || t.status === 'travou')
  return { controle: ctl.esperando, fila }
}

/** Monta a resposta (texto) ou null se não for pergunta de status. ctx: { lista, dados, pastaGerente, agora, pasta, registro, historico } */
export function respostaSemIA(conversa, texto, ctx = {}) {
  const tipo = reconhecerStatus(texto)
  if (!tipo) return null
  const { lista = [], dados, pastaGerente, agora = new Date() } = ctx
  const projeto = lista.find((p) => p.apelido === conversa)
  const alvos = projeto ? [projeto] : lista
  let corpo
  if (tipo === 'gasto') {
    const a = avisoMeta({ agora, registro: ctx.registro, historico: ctx.historico })
    const d = gastoPorDia({ dias: 1, agora, registro: ctx.registro, historico: ctx.historico })[0]
    const origens = Object.entries(d.porOrigem).map(([o, v]) => `${o}: US$ ${v.toFixed(2)}`).join('; ')
    corpo = `Hoje o robô gastou cerca de US$ ${a.gastoHoje.toFixed(2)} (estimado)${a.meta > 0 ? `; a meta do dia é US$ ${a.meta.toFixed(2)}` : ''}.${origens ? ` De onde veio: ${origens}.` : ''}${a.passou ? ' Atenção: o dia passou da meta.' : ''}`
  } else if (tipo === 'rodando') {
    const est = estadoRobo({ agora, ...(dados ? { dados } : {}), ...(pastaGerente ? { pastaGerente } : {}), ...(lista.length ? { lista } : {}) })
    const filaDoProj = projeto ? tarefasDoProjeto(projeto, { dados }).filter((t) => t.status === 'pendente').length : null
    corpo = est.trabalhando ? `Agora o robô está trabalhando: ${est.agoraTexto}.`
      : est.estado === 'pausado' ? 'Nada está rodando: a fila e o gerente estão pausados.'
      : 'Nada está rodando agora.'
    if (filaDoProj != null) corpo += ` Fila deste projeto: ${filaDoProj} tarefa(s) esperando a vez.`
    if (!est.trabalhando && est.proximaRodadaTexto) corpo += ` Próxima rodada do gerente em ${est.proximaRodadaTexto}.`
  } else {
    const linhas = []
    for (const p of alvos) {
      const e = esperandoDoProjeto(p, dados)
      const itens = [...e.controle.slice(0, 4), ...e.fila.slice(0, 3).map((t) => `${t.id} (${t.status}): ${t.descricao.slice(0, 80)}`)]
      if (itens.length) linhas.push(`${projeto ? '' : p.nome + ': '}${itens.map((i) => String(i).slice(0, 110)).join('; ')}`)
    }
    corpo = linhas.length ? `Esperando por você:\n- ${linhas.join('\n- ')}\nOs detalhes e os botões estão na página do projeto.` : 'Nada esperando por você agora.'
  }
  return `${corpo}\n\n${MARCA_SEM_IA}`
}
