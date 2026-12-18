/*
 * Ordens com validade dadas pelo dono no chat ("toque o projeto por 2 horas").
 * Ficam em local/chat/ordens.json (outra pasta: CHAT_DADOS): [{ id, projeto, texto, desde, ate }].
 * Enquanto uma ordem vale, o empurrador trata o projeto como ligado (ganchos/empurrador.mjs).
 * Módulo leve de propósito: o gancho do empurrador roda a cada parada de sessão.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { PASTA_PAINEL } from './projetos.mjs'

export const MAX_MINUTOS = 720   // 12 horas
export const pastaOrdens = () => resolve(process.env.CHAT_DADOS || join(PASTA_PAINEL, 'chat'))
const arquivo = (pasta) => join(pasta || pastaOrdens(), 'ordens.json')
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export function lerOrdens(pasta) {
  try {
    const j = JSON.parse(readFileSync(arquivo(pasta), 'utf8').replace(/^\uFEFF/, ''))
    return Array.isArray(j) ? j.filter((o) => o && typeof o.projeto === 'string' && Number.isFinite(Date.parse(o.ate))) : []
  } catch { return [] }
}

/** Ordens ainda valendo agora (de um projeto, ou de todos se apelido for null). Função pura sobre a lista. */
export const ordensValidas = (apelido, agora = new Date(), ordens = lerOrdens()) =>
  ordens.filter((o) => (apelido == null || o.projeto === apelido) && Date.parse(o.ate) > new Date(agora).getTime())

function gravar(pasta, ordens) {
  const dir = pasta || pastaOrdens()
  mkdirSync(dir, { recursive: true })
  const tmp = `${arquivo(dir)}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(ordens, null, 2))
  renameSync(tmp, arquivo(dir))
}

/** Grava uma ordem (validade de 1 minuto a 12 h) e joga fora as vencidas. */
export function gravarOrdem({ projeto, texto, minutos }, { pasta, agora = new Date() } = {}) {
  const min = Math.min(Math.max(Math.round(Number(minutos)) || 60, 1), MAX_MINUTOS)
  const o = { id: randomBytes(6).toString('hex'), projeto, texto: String(texto).replace(/\s+/g, ' ').trim().slice(0, 300), desde: agora.toISOString(), ate: new Date(agora.getTime() + min * 60000).toISOString() }
  gravar(pasta, [...ordensValidas(null, agora, lerOrdens(pasta)), o])
  return o
}

/** Encerra as ordens de um projeto (ao pausar). Devolve quantas encerrou. */
export function encerrarOrdens(apelido, { pasta, agora = new Date() } = {}) {
  const todas = lerOrdens(pasta)
  const vivas = ordensValidas(null, agora, todas)
  const ficam = vivas.filter((o) => o.projeto !== apelido)
  if (!existsSync(arquivo(pasta)) && !vivas.length) return 0
  if (ficam.length !== todas.length) gravar(pasta, ficam)
  return vivas.length - ficam.length
}

export const horaDe = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

/** Linhas "Valendo até 15:40: texto" (com o projeto na frente quando mostra vários). Vazio sem ordem. */
export function ordensHtml(apelido, { pasta, agora = new Date(), classe = 'ordens' } = {}) {
  const v = ordensValidas(apelido, agora, lerOrdens(pasta))
  if (!v.length) return ''
  return `<div class="${classe}">${v.map((o) => `<p class="ordem">Valendo até ${horaDe(o.ate)}${apelido == null ? ` (${esc(o.projeto)})` : ''}: ${esc(o.texto)}</p>`).join('')}</div>`
}
