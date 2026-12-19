/*
 * Vigia do painel: procura defeitos do próprio painel e lista no cartão "Alertas do painel".
 * - Uma função PURA por caso (recebem dados já lidos, devolvem [{ tipo, projeto, texto, sugestao, seguro }]).
 * - lerEVigiar() lê tudo (só leitura nos outros projetos; git sempre com execFile e lista de argumentos, com tempo limite)
 *   e grava local/painel/vigia.json (escrita atômica). Correções "seguras" ficam em local/painel/vigia-feito.jsonl.
 * - Nunca apaga pasta, nunca mexe em git, nunca escreve em outro projeto.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { entregaQueCobre } from './pergunta_feita.mjs'
import { achaSensivel } from './gerente_auto.mjs'
import { itemFeito } from './fases_percentual.mjs'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const A = (tipo, projeto, texto, sugestao, seguro = false) => ({ tipo, projeto, texto, sugestao, seguro })
export const MAX_PARADO_MS = 3_600_000
export const MAX_GERENTE_MS = 2 * 3_600_000

/** 1. Trabalhando agora: sem atividade há mais de 1 h, ou já na main. linhas: [{ pasta, paradoQ, pronto, motivoPronto, ultimaAtiv }] */
export function casoTrabalhando(projeto, linhas) {
  const r = []
  for (const l of linhas || []) {
    if (l.pronto) r.push(A('trabalhando-na-main', projeto, `"${l.pasta}" em Trabalhando agora já está na main (${l.motivoPronto || 'juntado'}).`, 'O painel já mostra a linha em Pronto. Nada a fazer.', true))
    else if (l.paradoQ) r.push(A('trabalhando-parado', projeto, `"${l.pasta}" sem atividade há mais de 1 hora (última às ${l.ultimaAtiv || '?'}).`, 'Veja se a sessão ainda está viva; se terminou, peça à sessão do projeto para tirar a linha do CONTROLE.md.'))
  }
  return r
}

/** 2. Pergunta, proposta ou "Esperando" já resolvida. itens: [{ tipo, texto }]; entregas: [{ titulo, quando }]; desde: ms */
export function casoResolvidos(projeto, itens, entregas, desde = 0) {
  const r = []
  for (const i of itens || []) {
    const e = entregaQueCobre(i.texto, entregas || [], desde)
    if (e) r.push(A('resolvido', projeto, `${i.tipo} já resolvida(o) por "${String(e.titulo).slice(0, 80)}": ${String(i.texto).slice(0, 100)}`, i.tipo === 'pergunta' || i.tipo === 'proposta' ? 'O painel já esconde sozinho.' : 'Peça à sessão do projeto para tirar do CONTROLE.md.', i.tipo === 'pergunta' || i.tipo === 'proposta'))
  }
  return r
}

/** Itens do plano marcados "Feito." viram "entregas" (título = texto do item) para casoResolvidos. */
export function entregasDoPlano(textoPlano) {
  return String(textoPlano || '').split(/\r?\n/).filter((l) => /^\s*(?:[-*]|\d+\.)\s/.test(l) && itemFeito(l))
    .map((l) => ({ titulo: l.replace(/^\s*(?:[-*]|\d+\.)\s+(?:\[x\]\s*)?/i, '').replace(/\*\*/g, '').trim(), quando: 0 }))
}
/** Mesmo caso 2, mas nunca para assunto sensível. */
export function casoResolvidosSeguro(projeto, itens, entregas, desde = 0) {
  return casoResolvidos(projeto, (itens || []).filter((i) => !achaSensivel(i.texto)), entregas, desde)
}

/** 3. Gerente: não roda há mais de 2 h em dia útil (8h–19h) ou última rodada com erro. r: resultado do dia ou null. */
export function casoGerente(projeto, r, agora = new Date()) {
  const out = []
  if (r?.ultimaFalha || r?.ok === false) out.push(A('gerente-erro', projeto, `A última rodada do gerente deu erro${r.ultimaFalha?.aviso || r.aviso ? `: ${String(r.ultimaFalha?.aviso || r.aviso).slice(0, 120)}` : ''}.`, 'Rode o gerente de novo pelo painel; se repetir, avise a sessão do PainelRobô.'))
  const dia = agora.getDay(), h = agora.getHours()
  if (dia >= 1 && dia <= 5 && h >= 8 && h < 19) {
    const q = Date.parse(r?.quando || '') || 0
    if (!q || agora.getTime() - q > MAX_GERENTE_MS) out.push(A('gerente-parado', projeto, q ? `O gerente não roda há mais de 2 horas (última às ${new Date(q).toTimeString().slice(0, 5)}).` : 'O gerente ainda não rodou hoje.', 'Rode o gerente pelo painel (botão do Plano do dia).'))
  }
  return out
}

/** 4. Pasta de trabalho (.trabalho/*) cujo trabalho já está na main. pastas: [{ nome, limpa, ancestral, naPonta }] */
export function casoPastas(projeto, pastas) {
  return (pastas || []).filter((p) => p.limpa && p.ancestral && !p.naPonta)
    .map((p) => A('pasta-na-main', projeto, `A pasta de trabalho ".trabalho/${p.nome}" já está na main e sem mudanças soltas.`, `Peça ao coordenador para liberar a pasta ${p.nome} (não apago sozinho).`))
}

/** 5. Tarefa pendente cujo Escopo aponta para arquivo que não existe. tarefas: lerFila().tarefas; existe(rel) => boolean */
export function casoFilaArquivos(projeto, tarefas, existe) {
  const r = []
  for (const t of tarefas || []) {
    if (t.status !== ' ' || (t.projeto && projeto && t.projeto.toLowerCase() !== String(projeto).toLowerCase())) continue
    const falta = (t.escopo || []).map(String).filter((e) => e && !/[*?]/.test(e) && !/\/$/.test(e) && /\.[a-z0-9]+$/i.test(e) && !existe(e))
    if (falta.length) r.push(A('fila-arquivo-falta', projeto, `Tarefa ${t.id} na fila aponta para arquivo que não existe: ${falta.slice(0, 3).join(', ')}.`, 'Corrija o Escopo da tarefa na fila (ou ela vai ser recusada).'))
  }
  return r
}

/** 6. Tarefa travada ([!]) ou recusada (decisoes do dia com "não pôs…"), com o motivo. */
export function casoTravadas(projeto, tarefas, decisoes) {
  const r = []
  for (const t of tarefas || []) {
    if (t.status !== '!' || (t.projeto && projeto && t.projeto.toLowerCase() !== String(projeto).toLowerCase())) continue
    const m = (t.anotacoes || []).filter((a) => a.tipo === 'MOTIVO' || a.tipo === 'NOTA').pop()?.texto
    r.push(A('tarefa-travada', projeto, `Tarefa ${t.id} travou${m ? `: ${String(m).slice(0, 140)}` : ' (sem motivo anotado)'}.`, 'Abra a tarefa na fila: devolva com ajuste ou descarte.'))
  }
  for (const d of decisoes || []) {
    if (d.projeto === projeto && /^não pôs/i.test(d.decisao || '')) r.push(A('tarefa-recusada', projeto, `Tarefa recusada: ${String(d.item).slice(0, 90)} — motivo: ${d.motivo}.`, 'Ponha na fila de novo quando o motivo passar.'))
  }
  return r
}

/** 7. Painel em uso com versão mais velha que a main. v: { emUso (sha), main (sha), mainSegundos?: bool } */
export function casoVersao(v) {
  if (!v?.emUso || !v?.main || v.emUso === v.main || v.emUsoAncestralDaMain === false) return []
  return [A('painel-velho', 'painelrobo', 'O painel em uso está numa versão mais velha que a main.', 'Reinicie o painel quando nada estiver rodando (o coordenador faz isso).')]
}

/** 8. CI da main: erro na leitura ou vermelho. ci: d.vivo.ciMain ({ estado, url, falhou, erro, semGithub }) */
export function casoCI(projeto, ci) {
  if (!ci || ci.semGithub) return []
  if (ci.erro) return [A('ci-main-erro', projeto, `Não consegui ler o CI da main no GitHub: ${String(ci.erro).slice(0, 100)}.`, 'Confira o GitHub; o painel mostra "não rodou" enquanto não ler.')]
  if (ci.estado === 'vermelho') return [A('ci-main-vermelho', projeto, `O CI da main está vermelho${ci.falhou?.length ? ` (${ci.falhou.slice(0, 3).join(', ')})` : ''}${ci.url ? `: ${ci.url}` : ''}.`, 'Veja o link e conserte antes de juntar mais coisas.')]
  return []
}

/** 9. Há atividade (pasta .trabalho/* com commit/arquivo mexido nos últimos 15 min) e "Trabalhando agora" mostra 0 linhas. */
export const ATIVA_MS = 15 * 60_000
export function casoAtivoSemLinha(projeto, pastas, linhasMostradas, agora = Date.now()) {
  if (linhasMostradas > 0) return []
  const ativas = (pastas || []).filter((p) => p.ativaEm && agora - p.ativaEm <= ATIVA_MS)
  if (!ativas.length) return []
  return [A('ativo-sem-linha', projeto, `Há atividade em ${ativas.slice(0, 3).map((p) => p.nome).join(', ')} nos últimos 15 minutos, mas "Trabalhando agora" está vazio.`, 'Peça à sessão do projeto para pôr a linha no CONTROLE.md (ou veja se o painel está lendo errado).')]
}

/** Correção sozinha segura (sem apagar nada): só registra quem vai cuidar. */
export function notaCorrecao(a) {
  if (a.tipo === 'gerente-parado') return 'a agenda de 2 h (deveRodarDeNovo) vai rodar o gerente'
  if (a.tipo === 'pasta-na-main') return 'a fila já considera a pasta livre (pastaJaNaMain); nada apagado'
  return null
}

/** Só o que é novo em relação ao vigia.json anterior. */
export function soNovos(itens, anterior) {
  const vistos = new Set((anterior?.corrigidos || []).concat(anterior?.alertas || []).map((c) => `${c.tipo}|${c.projeto}|${c.texto}`))
  return itens.filter((c) => !vistos.has(`${c.tipo}|${c.projeto}|${c.texto}`))
}

/* ---------------- leitura ---------------- */
const git = (cwd, args) => { try { return { ok: true, saida: execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 5000, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } } catch { return { ok: false, saida: '' } } }

/** Momento (ms) do último commit ou do último arquivo mexido (até 40 do git status) da pasta. */
export function atividadeDaPasta(c) {
  let m = 0
  const t = Number(git(c, ['log', '-1', '--format=%ct']).saida); if (t) m = t * 1000
  for (const l of git(c, ['status', '--porcelain']).saida.split('\n').filter(Boolean).slice(0, 40)) {
    try { m = Math.max(m, statSync(join(c, l.slice(3).trim().replace(/^"|"$/g, ''))).mtimeMs) } catch { /* sumiu */ }
  }
  return m
}

export function lerPastas(pastaProjeto) {
  const r = git(pastaProjeto, ['worktree', 'list', '--porcelain'])
  if (!r.ok) return []
  const base = resolve(pastaProjeto, '.trabalho').replace(/\\/g, '/').toLowerCase()
  const caminhos = r.saida.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9).trim())
  const ponta = git(pastaProjeto, ['rev-parse', 'origin/main']).saida
  const out = []
  for (const c of caminhos) {
    const n = c.replace(/\\/g, '/')
    if (!n.toLowerCase().startsWith(base + '/')) continue
    const cabeca = git(c, ['rev-parse', 'HEAD']).saida
    out.push({ nome: n.slice(base.length + 1), ativaEm: atividadeDaPasta(c), limpa: git(c, ['status', '--porcelain']).saida === '' && git(c, ['status', '--porcelain']).ok,
      ancestral: git(c, ['merge-base', '--is-ancestor', 'HEAD', 'origin/main']).ok, naPonta: !cabeca || cabeca === ponta })
  }
  return out
}

const gravarAtomico = (arq, obj) => { mkdirSync(dirname(arq), { recursive: true }); const tmp = `${arq}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(obj, null, 2)); renameSync(tmp, arq) }
export const pastaVigia = () => resolve(process.env.PAINEL_VIGIA || join(dirname(fileURLToPath(import.meta.url)), '..', 'local', 'painel'))
export const arqVigia = () => join(pastaVigia(), 'vigia.json')

export function lerVigia() {
  try { return JSON.parse(readFileSync(arqVigia(), 'utf8')) } catch { return null }
}

let emCurso = null
/** Lê tudo e grava vigia.json. `ler` pode ser trocado nos testes. Devolve { quando, alertas, corrigidos }. */
export function vigiar(opc = {}) {
  if (emCurso && !opc.forcar) return emCurso
  emCurso = (async () => {
    const agora = opc.agora || new Date()
    const alertas = []
    const anterior = lerVigia()
    const raizPainel = resolve(dirname(fileURLToPath(import.meta.url)), '..')
    const { lerProjetos } = await import('./projetos.mjs')
    const { lerTrabalhoDoDia, PASTA_GERENTE } = await import('./gerente_rodada.mjs')
    const { lerFila } = await import('../robo/escalonador.mjs')
    const { lerDecisoes } = await import('./gerente_auto.mjs')
    const { dadosProjeto, estadoTarefas } = await import('./gerar_painel.mjs')
    const { entregasDoProjeto } = await import('./pergunta_feita.mjs')
    let fila = null; try { fila = lerFila() } catch { /* sem fila */ }
    let decisoes = []; try { decisoes = lerDecisoes({ pasta: PASTA_GERENTE }).filter((d) => new Date(d.quando).toDateString() === agora.toDateString()) } catch { /* sem decisões */ }
    for (const p of lerProjetos().lista || []) {
      try {
        const g = lerTrabalhoDoDia(p.apelido, { agora })
        if (p.gerente) alertas.push(...casoGerente(p.apelido, g, agora))
        if (p.pasta && existsSync(p.pasta)) {
          const pastas = lerPastas(p.pasta)
          alertas.push(...casoPastas(p.apelido, pastas))
          const desde = Date.parse(g?.quando || '') || agora.getTime() - 86_400_000
          const itens = [...(g?.perguntas || []).map((q) => ({ tipo: 'pergunta', texto: q.texto })), ...(g?.tarefas || []).filter((t) => !t.estado).map((t) => ({ tipo: 'proposta', texto: t.titulo }))]
          try {
            const { dados: d, visao: v } = await dadosProjeto(p)
            const linhas = estadoTarefas(d).filter((x) => !x.antiga)
            alertas.push(...casoCI(p.apelido, d.vivo?.ciMain))
            alertas.push(...casoAtivoSemLinha(p.apelido, pastas, linhas.filter((x) => !x.pronto).length, agora.getTime()))
            alertas.push(...casoTrabalhando(p.apelido, linhas.map((x) => ({ pasta: x.t.pasta, paradoQ: x.paradoQ, pronto: x.pronto, motivoPronto: x.motivoPronto, ultimaAtiv: x.ultimaAtiv }))))
            for (const e of v?.esperando || []) if (e.tipo === 'decisão') itens.push({ tipo: 'Esperando', texto: `${e.titulo || ''}` })
          } catch { /* sem dados do projeto */ }
          alertas.push(...casoResolvidosSeguro(p.apelido, itens, entregasDoProjeto(p.pasta, desde), desde))
          try { const { lerFontes } = await import('./gerente_rodada.mjs'); alertas.push(...casoResolvidosSeguro(p.apelido, itens, entregasDoPlano(lerFontes(p).plano), 0)) } catch { /* sem plano */ }
          if (fila) {
            alertas.push(...casoFilaArquivos(p.apelido, fila.tarefas, (rel) => existsSync(resolve(p.pasta, rel))))
          }
        }
        if (fila) alertas.push(...casoTravadas(p.apelido, fila.tarefas, decisoes))
      } catch { /* um projeto com problema não derruba o vigia */ }
    }
    // painel em uso x main (sem rede)
    try {
      const raiz = raizPainel
      const { VERSAO } = await import('./versao.mjs')
      const main = git(raiz, ['rev-parse', 'origin/main']).saida
      const emUso = VERSAO.commit ? git(raiz, ['rev-parse', VERSAO.commit]).saida : ''
      alertas.push(...casoVersao({ emUso, main, emUsoAncestralDaMain: git(raiz, ['merge-base', '--is-ancestor', emUso || 'x', main || 'x']).ok }))
    } catch { /* sem versão */ }
    const corrigidos = alertas.filter((a) => a.seguro || notaCorrecao(a)).map((a) => ({ tipo: a.tipo, projeto: a.projeto, texto: a.texto, ...(notaCorrecao(a) ? { nota: notaCorrecao(a) } : {}) }))
    const res = { quando: agora.toISOString(), alertas: alertas.filter((a) => !a.seguro), corrigidos }
    const novos = soNovos(corrigidos, anterior)
    try {
      gravarAtomico(arqVigia(), res)
      if (novos.length) {
        const arq = join(pastaVigia(), 'vigia-feito.jsonl')
        let velhas = []; try { velhas = readFileSync(arq, 'utf8').split('\n').filter(Boolean) } catch { /* primeira vez */ }
        const todas = velhas.concat(novos.map((c) => JSON.stringify({ quando: res.quando, ...c, feito: c.nota || 'corrigido sozinho' }))).slice(-500)
        writeFileSync(arq, todas.join('\n') + '\n')
      }
    } catch { /* disco */ }
    return res
  })().finally(() => { setTimeout(() => { emCurso = null }, 0) })
  return emCurso
}

/** Ao abrir uma página: devolve o último resultado e, se tiver mais de 10 min, recalcula em segundo plano. */
let filhoVigia = null
/** Roda o vigiar() num processo à parte: ele chama o git de forma síncrona em todas as pastas de todos os projetos (vários
    segundos) e, no mesmo processo do servidor, congelava todas as telas e o chat. O resultado continua indo para o mesmo arquivo. */
export function vigiarEmFilho() {
  if (filhoVigia) return
  const aqui = import.meta.url
  try {
    filhoVigia = spawn(process.execPath, ['--input-type=module', '-e', `import(${JSON.stringify(aqui)}).then((m) => m.vigiar()).then(() => process.exit(0), () => process.exit(1))`], { stdio: 'ignore', windowsHide: true, env: process.env })
    const solta = () => { filhoVigia = null }
    filhoVigia.on('exit', solta); filhoVigia.on('error', solta)
    setTimeout(() => { try { filhoVigia?.kill() } catch { /* já saiu */ } }, 120_000).unref()
  } catch { filhoVigia = null }
}

export function vigiaParaPagina({ maxMs = 10 * 60_000 } = {}) {
  const u = lerVigia()
  if (!u || Date.now() - Date.parse(u.quando) > maxMs) vigiarEmFilho()
  return u
}

/** Cartão HTML (sem script). projeto: apelido para filtrar, ou null para todos. */
export function cartaoVigiaHtml(res, projeto = null) {
  const lista = (res?.alertas || []).filter((a) => !projeto || a.projeto === projeto)
  if (projeto && res && !lista.length) return ''
  const feitos = (res?.corrigidos || []).filter((a) => !projeto || a.projeto === projeto)
  const hm = res?.quando ? new Date(res.quando).toTimeString().slice(0, 5) : ''
  const corpo = !res ? '<p class="nota">O vigia ainda não rodou; confere em instantes.</p>'
    : `${lista.length ? `<ul>${lista.map((a) => `<li><b>${esc(a.projeto)}</b>: ${esc(a.texto)} <small>${esc(a.sugestao)}</small></li>`).join('')}</ul>` : '<p class="nota">Nenhum alerta.</p>'}${feitos.length ? `<p class="nota"><small>Corrigido sozinho: ${feitos.length} (${esc(feitos.slice(0, 3).map((f) => f.tipo).join(', '))})</small></p>` : ''}`
  return `<section class="card" id="alertas-painel" aria-label="Alertas do painel"><h2>Alertas do painel${lista.length ? ` · ${lista.length}` : ''}</h2>${corpo}${hm ? `<p class="nota tec"><small>conferido às ${esc(hm)}</small></p>` : ''}</section>`
}
