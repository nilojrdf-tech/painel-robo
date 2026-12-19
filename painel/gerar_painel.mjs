#!/usr/bin/env node
/*
 * Gera o painel ÚTIL ("o que fazer agora") de UM projeto do projetos.json, a partir do estado real.
 * Ninguém o escreve à mão. Também gera a visão geral (todos os projetos) e a aba do robô.
 * O painel BONITO de cada projeto (o "painelBonito", com gráficos) é servido por implantacao.mjs.
 *
 *   node painel/painel-servidor.mjs          serve tudo, gerando a cada abertura (porta PAINEL_PORTA)
 *   node painel/gerar_painel.mjs <apelido>   grava painel/saida/<apelido>.html (fora do git)
 *
 * O que ele lê, a cada execução, na pasta do projeto:
 *   - git worktree list e, em cada pasta: branch, git status, merge/rebase em andamento, conflitos,
 *     commits ainda não enviados e data do último commit;
 *   - gh pr list (abertos e juntados) com CI e conflito com a main (só se o projeto tem "github");
 *   - os últimos commits da branch principal (origin/main; sem remoto, a main local);
 *   - as fases do plano ("plano" do projetos.json: títulos "### Fase N — ..."), da origin/main quando
 *     o arquivo está dentro do projeto;
 *   - as listas FASES e DECISOES da página bonita ("painelBonito"), lidas do texto, sem rodar nada;
 *   - as seções "Esperando por <nome>", "Trabalhando agora" e "Já decidido" do CONTROLE.md ("controle");
 *   - o progresso que cada subagente grava em <pasta de progresso>\<Pasta>.txt ("etapa 3 de 7 | ...");
 *   - sinal de vida de cada pasta: o arquivo mexido mais recentemente entre os que o git status lista;
 *   - processos de teste (pytest) e bancos de teste (docker ps) ligados neste computador;
 *   - execuções de CI em andamento no GitHub (gh run list / gh run view);
 *   - o Painel Robô, serviço separado (robo.mjs: só lê os arquivos do robô; não roda nada): na página do
 *     projeto, só as tarefas cujas pastas são dele;
 *   - a atividade das sessões do Claude (atividade.mjs: só lê os eventos gravados pelos ganchos).
 *
 * SÓ LÊ. Todo comando passa por leitura.mjs, que só deixa rodar comandos de leitura (e o
 * "git fetch origin --quiet", que o servidor roda a cada 5 min). Nada que vem do navegador vira
 * parâmetro de comando.
 */
import { scriptParcial } from './atualizar_parcial.mjs'
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rodar as rodarLista, git as gitLista, gh, pastaSegura, ARGS_PYTEST, ARGS_DOCKER } from './leitura.mjs'
import { lerPagina, lerFasesEDecisoes, principal } from './implantacao.mjs'
import { lerLigacoes, chaveLinha } from './ligacao.mjs'
import { lerProjetos, relativoAoProjeto, absolutoNoProjeto } from './projetos.mjs'
import { lerEstadoFases, percentualFase, classePct, textoPct, detalhePct, NOTA_REGRA } from './fases_percentual.mjs'
import { lerRobo } from './robo.mjs'
import { resumoCI, ROTULO_CI } from './ci_main.mjs'
import { blocoGastoHtml, CSS_GASTO } from './modelos.mjs'
import { lerTrabalhoDoDia, HORA_GERENTE, PASTA_GERENTE } from './gerente_rodada.mjs'
import { perguntasPendentes, trabalhoPendente } from './pergunta_feita.mjs'
import { comAuto, blocoPiloto } from './gerente_auto.mjs'
import { textosAgenda } from './gerente_agenda.mjs'
import { ordensHtml } from './ordens.mjs'
import { avaliarAviso, tarefaDeOutroDia, chaveAviso, lerResolvidos } from './avisos.mjs'
import { CSS_TEMA, ICONE_ABA, marcaTopo, marcaSozinha, ehOKit, SCRIPT_TEMA, BOTAO_TEMA } from './marca/tema.mjs'
import { semPrefixo, simplificar, frasePronto, ehAtualizacaoAutomatica, juntarDecisoes, tarefaParada, situacaoSimples, fraseAcao } from './simples.mjs'
import { estadoRobo, tituloAba, barraEstadoHtml, CSS_ESTADO } from './estado_robo.mjs'
import { configAtividade, lerAtividade, filtrar, doProjeto, itensAprovacao, itensAlerta, blocoSessoes, situacaoTarefa, MIN_PARADO, CSS_ATIVIDADE } from './atividade.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
// Onde cada subagente grava o próprio progresso (um arquivo por pasta). O painel só lê.
// Pasta do progresso dos subagentes: "atividade.progresso" do projetos.json, PAINEL_PROGRESSO ou local/progresso.
const pastaProgresso = () => configAtividade().progresso
// Seção do CONTROLE.md com o que espera uma decisão humana: "## Esperando por você", "## Esperando pelo <nome>"...
const SECAO_ESPERA = 'Esperando\\s+p(?:or|elo|ela)\\s+[^\\n]+?'
const MIN_SEM_NOVIDADE = 15
const DIAS_PARADA = 3
const DIAS_PRONTO = 7

/* ---------------- leitura (sempre só leitura, sempre por leitura.mjs) ---------------- */
/* Projeto da página que está sendo gerada: P().pasta, P().github e P().ref (branch principal de leitura).
   gerarPainel() roda tudo dentro de contexto.run(projeto), então duas páginas ao mesmo tempo não se misturam. */
const contexto = new AsyncLocalStorage()
const P = () => contexto.getStore()
const git = (args, cwd = P().pasta) => gitLista(args, cwd)
const rodar = (cmd, args, cwd, ms) => rodarLista(cmd, args, pastaSegura(cwd), ms)
const REF = () => P().ref || 'origin/main'
/* Pasta particular ("buscarNovidades": false): não é o mesmo repositório do "github" (o público). A página
   mostra os PRs e o CI de lá, mas não os compara com a pasta local (branch x PR, "já na main", envio). */
export const particular = (p = P()) => p?.buscarNovidades === false
const NOTA_PARTICULAR = 'PRs e CI do repositório público; a pasta local é particular e não é comparada com ele.'
const TXT_SEM_BUSCA = 'pasta particular: sem busca de novidades (por decisão do dono)'

async function lerWorktrees() {
  const r = await git(['worktree', 'list', '--porcelain'])
  if (!r.ok) return { erro: r.erro, lista: [] }
  const lista = []
  let atual = null
  for (const l of r.saida.split('\n')) {
    if (l.startsWith('worktree ')) { atual = { pasta: l.slice(9) }; lista.push(atual) }
    else if (l.startsWith('HEAD ')) atual.head = l.slice(5)
    else if (l.startsWith('branch ')) atual.branch = l.slice(7).replace('refs/heads/', '')
    else if (l === 'detached') atual.solto = true
    else if (l.startsWith('prunable')) atual.sumiu = true
    else if (l.startsWith('locked')) atual.travada = true
  }
  await Promise.all(lista.map(lerUmaWorktree))
  return { lista }
}

async function lerUmaWorktree(w) {
  if (w.sumiu || !existsSync(w.pasta)) { w.sumiu = true; return }
  const c = w.pasta
  const [st, gd, ult, up] = await Promise.all([
    git(['status', '--porcelain=v1', '--untracked-files=normal'], c),
    git(['rev-parse', '--absolute-git-dir'], c),
    git(['log', '-1', '--format=%ct%x09%s'], c),
    git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], c),
  ])
  const linhas = st.ok ? st.saida.split('\n').filter(Boolean) : []
  w.conflitos = linhas.filter((l) => /^(DD|AU|UD|UA|DU|AA|UU)/.test(l)).map((l) => l.slice(3))
  w.soltos = linhas.filter((l) => l.startsWith('??')).map((l) => l.slice(3))
  w.alterados = linhas.filter((l) => !l.startsWith('??') && !w.conflitos.includes(l.slice(3))).map((l) => l.slice(3))
  const gdir = gd.ok ? gd.saida : null
  const tem = (n) => gdir && existsSync(join(gdir, n))
  w.emMerge = tem('MERGE_HEAD')
  w.emRebase = tem('rebase-merge') || tem('rebase-apply')
  w.emCherry = tem('CHERRY_PICK_HEAD')
  if (ult.ok && ult.saida) { const [t, ...s] = ult.saida.split('\t'); w.ultimoCommit = { quando: Number(t) * 1000, assunto: s.join('\t') } }
  w.upstream = up.ok ? up.saida : null
  // "Enviado" só conta se a branch tem remota própria. Upstream = a principal não é envio da branch.
  const propria = w.upstream && w.upstream !== REF() && w.upstream.startsWith('origin/')
  const [aFrente, naMain] = await Promise.all([
    git(['rev-list', '--count', propria ? '@{u}..HEAD' : `${REF()}..HEAD`], c),
    git(['merge-base', '--is-ancestor', 'HEAD', REF()], c),
  ])
  w.remotaPropria = !!propria
  w.naoEnviados = aFrente.ok ? Number(aFrente.saida) : null
  w.temCommitProprio = w.naoEnviados !== 0 || !naMain.ok   // depois de naoEnviados (antes lia o valor ainda vazio)
  w.jaNaMain = naMain.ok
}

async function lerPRs() {
  const campos = 'number,title,headRefName,headRefOid,mergeable,mergeStateStatus,statusCheckRollup,isDraft,url,updatedAt'
  if (!P().github) return { semGithub: true, abertos: [], juntados: [] }
  const [abertos, juntados] = await Promise.all([
    gh(['pr', 'list', '--state', 'open', '--limit', '50', '--json', campos], P().github),
    gh(['pr', 'list', '--state', 'merged', '--limit', '40', '--json', 'number,title,headRefName,mergedAt,url'], P().github),
  ])
  if (!abertos.ok || !juntados.ok) return { erro: (abertos.erro || juntados.erro).split('\n')[0] || 'gh não respondeu' }
  try {
    const ab = JSON.parse(abertos.saida || '[]').map((p) => {
      const c = p.statusCheckRollup || []
      const ruim = c.filter((x) => (x.conclusion && !['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(x.conclusion)) || ['FAILURE', 'ERROR'].includes(x.state))
      const rodando = c.filter((x) => (x.status && x.status !== 'COMPLETED') || x.state === 'PENDING')
      return { numero: p.number, titulo: p.title, branch: p.headRefName, oid: p.headRefOid, url: p.url, rascunho: p.isDraft,
        conflito: p.mergeable === 'CONFLICTING' ? 'sim' : p.mergeable === 'MERGEABLE' ? 'nao' : 'calculando',
        ci: c.length === 0 ? 'sem' : ruim.length ? 'vermelho' : rodando.length ? 'rodando' : 'verde',
        ciFalhou: ruim.map((x) => x.name || x.context).filter(Boolean) }
    })
    const jt = JSON.parse(juntados.saida || '[]').map((p) => ({ numero: p.number, titulo: p.title, branch: p.headRefName, quando: Date.parse(p.mergedAt), url: p.url }))
    // PR aberto cujo último commit já está na principal: o conteúdo entrou, o GitHub ainda não fechou.
    // O oid vem da resposta do gh e só passa se for um hash. Pasta particular: não compara (outro repositório).
    await Promise.all(ab.map(async (p) => { p.jaNaMain = !particular() && /^[0-9a-f]{40}$/.test(p.oid || '') && (await git(['merge-base', '--is-ancestor', p.oid, REF()])).ok }))
    return { abertos: ab, juntados: jt }
  } catch (e) { return { erro: 'não consegui ler a resposta do gh: ' + e.message } }
}

async function lerMain() {
  const desde = `${DIAS_PRONTO}.days.ago`
  if (!P().ref) return { ok: false, erro: 'o projeto não tem main nem origin/main', atualizadaEm: null, commits: [] }
  const r = await git(['log', REF(), '--first-parent', `--since=${desde}`, '--format=%ct%x09%h%x09%s'])
  let atualizadaEm = null   // quando alguém rodou "git fetch" pela última vez (data do FETCH_HEAD)
  const gd = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'])
  // Cada pasta de trabalho grava o seu FETCH_HEAD (.git/worktrees/<pasta>/); vale o mais recente.
  if (gd.ok) {
    const pastasGit = [gd.saida]
    try { for (const n of readdirSync(join(gd.saida, 'worktrees'))) pastasGit.push(join(gd.saida, 'worktrees', n)) } catch { /* sem worktrees */ }
    for (const p of pastasGit) try { atualizadaEm = Math.max(atualizadaEm || 0, statSync(join(p, 'FETCH_HEAD')).mtimeMs) } catch { /* sem fetch ali */ }
  }
  return { ok: r.ok, erro: r.erro, atualizadaEm,
    commits: r.ok ? r.saida.split('\n').filter(Boolean).map((l) => { const [t, h, ...s] = l.split('\t'); return { quando: Number(t) * 1000, hash: h, assunto: s.join('\t') } }) : [] }
}

/* Lê um arquivo do projeto (só leitura): da branch principal (o que já foi juntado); sem ela, da pasta. */
async function lerArquivoDoProjeto(caminho) {
  const rel = relativoAoProjeto(P(), caminho)
  if (rel && P().ref) { const r = await git(['show', `${REF()}:${rel}`]); if (r.ok) return { texto: r.saida, fonte: `${REF()}:${rel}` } }
  const abs = absolutoNoProjeto(P(), caminho)
  if (existsSync(abs)) return { texto: readFileSync(abs, 'utf8').replace(/\r\n/g, '\n'), fonte: abs }
  return { texto: null, fonte: null }
}

async function lerPlano() {
  if (!P().plano) return { vazio: true, fases: [] }
  const { texto, fonte } = await lerArquivoDoProjeto(P().plano)
  if (!texto) return { erro: `${P().plano} não encontrado`, fases: [] }
  const fases = []
  let f = null
  for (const l of texto.split('\n')) {
    const m = /^###\s+(Fase\s+\d+)\s+[—-]\s+(.+?)\s*$/.exec(l)
    if (m) { f = { n: m[1], titulo: m[2], itens: [], saida: null, nota: [], tecnico: [], emTec: false }; fases.push(f); continue }
    // "#### Detalhes técnicos": o que vem depois só aparece no modo técnico do painel.
    if (f && /^####\s+Detalhes t[ée]cnicos/i.test(l)) { f.emTec = true; continue }
    if (f && f.emTec) { const b = /^\s*[-*]\s+(.*)$/.exec(l); if (b) f.tecnico.push(b[1]); continue }
    if (/^#{1,3}\s/.test(l)) { f = null; continue }
    if (!f) continue
    const item = /^\s*\d+\.\s+(.*)$/.exec(l) || /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/.exec(l)
    const saida = /^\*\*Saída:\*\*\s*(.*)$/.exec(l)
    if (saida) f.saida = saida[1]
    else if (item && !/^(Item|---)/.test(item[1])) f.itens.push(item[2] ? `${item[1]}: ${item[2]}` : item[1])
    else if (l.trim() && !l.startsWith('|') && !f.itens.length) f.nota.push(l.trim())
  }
  // Quanto de cada fase já foi feito (plano > arquivo de estado > "—"). Só leitura.
  const est = P().estado ? await lerArquivoDoProjeto(P().estado) : { texto: null }
  const mapa = lerEstadoFases(est.texto)
  for (const f of fases) f.andamento = percentualFase(f, mapa)
  return { fonte, fases, estado: P().estado || '' }
}

/* Trabalho do dia proposto pelo gerente de projeto (painel/gerente_rodada.mjs), lido de local/gerente/<hoje>/.
   Só aparece nos projetos com "gerente": true. Piloto: só propõe; nada aqui entra na fila. */
function blocoGerente(Pj) {
  if (!Pj.gerente) return ''
  const r = trabalhoPendente(lerTrabalhoDoDia(Pj.apelido), Pj)
  const custo = (x) => x?.custoUSD ? ` · custo desta rodada: US$ ${x.custoUSD.toFixed(2)}` : ''
  // Dias do piloto: custo e resultado de cada dia lado a lado (para decidir se o piloto continua).
  const ta = textosAgenda(lerTrabalhoDoDia(Pj.apelido), PASTA_GERENTE)
  const custos = `${blocoPiloto(Pj, { dias: 7 })}<p class="nota">Roda sozinho a cada 30 minutos, todos os dias. ${esc(ta.ultima)}. ${esc(ta.proxima)}.${ta.limite ? ` <b>${esc(ta.limite)}</b>.` : ''}</p>`
  if (!r) return '<section id="gerente"><h2>Trabalho do dia (gerente)</h2><p class="nota">O gerente ainda não rodou hoje.</p>' + custos + '</section>'
  if (!r.ok) return `<section id="gerente"><h2>Trabalho do dia (gerente)</h2><p class="nota aviso">Sem trabalho do dia: ${esc(r.aviso)}</p><p class="nota">Rodou às ${horaMin(Date.parse(r.quando))}${custo(r)}.</p>${custos}</section>`
  const tarefas = r.tarefas.map((x) => `<li><b>${esc(x.titulo)}</b> <span class="chip">${esc(x.prioridade)}</span>${x.fase ? ` <small>Fase ${esc(x.fase)}</small>` : ''}<br><small>Por quê: ${esc(x.porque || x.item)}</small><small class="tec"> · onde: ${esc(x.escopo.join(', '))} · até ${esc(x.maxArquivos)} arquivos</small></li>`).join('')
  const respostas = r.respostas.map((x) => `<li><b>${esc(x.pergunta)}</b> → ${esc(x.resposta)} <span class="chip ${x.simples ? 'ok' : 'and'}">${x.simples ? 'simples: ele decidiria' : 'precisa de você'}</span>${x.porque ? `<br><small>${esc(x.porque)}</small>` : ''}</li>`).join('')
  const perguntas = r.perguntas.map((x) => `<li><b>${esc(x.texto)}</b>${x.sugestao ? `<br><small>Sugestão: ${esc(x.sugestao)}</small>` : ''}${x.mensagem ? `<br><small>Mensagem pronta: “${esc(x.mensagem)}”</small>` : ''}</li>`).join('')
  return `<section id="gerente"><h2>Trabalho do dia (gerente)</h2>
<p class="acao">Piloto: o gerente só propõe. Nada disto entrou na fila.</p>
${r.resolvidas ? `<p class="nota">${r.resolvidas} já resolvida(s) saíram.</p>` : ''}
${tarefas ? `<p><b>Tarefas propostas (${r.tarefas.length})</b></p><ul>${tarefas}</ul>` : '<p class="nota">Nenhuma tarefa proposta hoje.</p>'}
${respostas ? `<p><b>Respostas às perguntas das sessões</b></p><ul>${respostas}</ul>` : ''}
${perguntas ? `<p><b>Perguntas para você</b></p><ul>${perguntas}</ul>` : ''}
${r.riscos.length ? `<p><b>Riscos</b></p><ul>${r.riscos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
${r.descartes.length ? `<details class="tec"><summary>Descartado pelas regras (${r.descartes.length})</summary><ul>${r.descartes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
<p class="nota">Rodou às ${horaMin(Date.parse(r.quando))} (${r.origem === 'automatica' ? 'automática' : 'manual'}) em ${esc(r.segundos)} s${custo(r)}.</p>${r.ultimaFalha ? `<p class="nota aviso">A rodada das ${horaMin(Date.parse(r.ultimaFalha.quando))} falhou (${esc(r.ultimaFalha.aviso)}); acima, o trabalho da última rodada que deu certo.</p>` : ''}${custos}</section>`
}

/* FASES e DECISOES da página bonita do projeto ("painelBonito", lida da branch principal), lidas
   do texto da página por expressões simples e conferidas (ver implantacao.mjs). Nada da página roda.
   Projeto sem página bonita: { vazio: true } e a tela simplesmente não mostra esses blocos. */
async function lerImplantacao() {
  if (!P().painelBonito) return { vazio: true, fases: [], decisoes: [] }
  const p = await lerPagina(P())
  const nome = P().painelBonito
  if (!p) return { erroFases: `${nome} não encontrado`, erroDecisoes: `${nome} não encontrado`, fases: [], decisoes: [] }
  const r = lerFasesEDecisoes(p.texto)
  const nomes = new Map(r.fases.map((f) => [f.n, f.t]))
  const decisoes = r.decisoes.map((x) => ({ titulo: x.t, texto: x.frase, desde: Date.parse(x.desde + 'T12:00:00'),
    trava: x.trava.map((n) => nomes.has(n) ? `${n} (${nomes.get(n)})` : n) }))
  return { fonte: `${p.fonte}:${p.rel}`, fases: r.fases, decisoes, erroFases: r.erroFases, erroDecisoes: r.erroDecisoes }
}

/* Progresso de cada subagente: <Pasta>.txt na pasta "progresso" do projeto (relativa à pasta dele; ex.:
   local/progresso) e, se não achar, na pasta de progresso geral (atividade.progresso). Arquivo: uma linha "etapa 3 de 7 | o que faz".
   Só lê (arquivo pequeno, nunca executado). Nome de pasta estranho, arquivo grande ou formato
   inválido contam como "sem progresso informado". A data de alteração do arquivo é o "atualizado há". */
function lerProgresso(pasta) {
  if (!/^[\w.-]+$/.test(pasta) || pasta.startsWith('.')) return null
  const doProjeto = P().progresso ? absolutoNoProjeto(P(), P().progresso) : null
  const arq = [doProjeto, pastaProgresso()].filter(Boolean).map((d) => join(d, pasta + '.txt')).find((a) => existsSync(a))
  if (!arq) return null
  try {
    const st = statSync(arq)
    if (!st.isFile() || st.size > 4096) return { invalido: true }
    const linha = readFileSync(arq, 'utf8').replace(/^﻿/, '').split(/\r?\n/)[0]
    const m = /^\s*etapa\s+(\d{1,2})\s+de\s+(\d{1,2})\s*\|\s*(.{1,200}?)\s*$/i.exec(linha)
    if (!m) return { invalido: true, quando: st.mtimeMs }
    const n = Number(m[1]), total = Number(m[2])
    if (n < 1 || total < 1 || total > 50 || n > total) return { invalido: true, quando: st.mtimeMs }
    return { n, total, texto: m[3], quando: st.mtimeMs }
  } catch { return null }
}

/* O Painel Robô é um serviço separado (repositório próprio) que o projeto pode usar. Na página do projeto
   entra só o que toca uma pasta de trabalho dele: as tarefas da fila cujas pastas são deste projeto e o
   status ao vivo só se o robô está numa delas (lidos por robo.mjs, que não roda nada). Robô ausente,
   erro de leitura ou nenhuma tarefa aqui: { ausente: true } e a seção some; o resto fica na aba /robo. */
export function roboDoProjeto(r, worktrees) {
  if (!r || r.ausente || r.erro) return { ausente: true }
  const nomes = new Set(worktrees.filter((w) => !w.sumiu).map((w) => basename(w.pasta).toLowerCase()))
  const avaliadas = r.avaliadas.filter((t) => t.pasta && nomes.has(t.pasta.toLowerCase()))
  const doProjeto = (p) => !!p && nomes.has(String(p).toLowerCase())
  if (!avaliadas.length && !doProjeto(r.status?.pasta)) return { ausente: true }
  return { ...r, avaliadas, proxima: avaliadas.some((t) => t.id === r.proxima) ? r.proxima : null, status: doProjeto(r.status?.pasta) ? r.status : null }
}

/* CONTROLE.md: o caminho do projetos.json; se não existir no disco e for dentro do projeto, o da
   branch principal. Projeto sem "controle": { vazio: true }. */
async function lerControle() {
  if (!P().controle) return { vazio: true, itens: [], decidido: vazioDecidido(), trabalhando: [] }
  let texto = null, fonte = null
  const abs = absolutoNoProjeto(P(), P().controle)
  let mtime = null
  if (existsSync(abs)) { texto = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n'); fonte = abs; try { mtime = statSync(abs).mtimeMs } catch { /* sem data de modificação */ } }
  const rel = relativoAoProjeto(P(), P().controle)
  if (!texto && rel && P().ref) { const r = await git(['show', `${REF()}:${rel}`]); if (r.ok) { texto = r.saida; fonte = `${REF()}:${rel}` } }
  if (!texto) return { erro: `${P().controle} ainda não existe`, itens: [], decidido: vazioDecidido(), trabalhando: [] }
  const decidido = lerDecidido(texto)
  const trabalhando = lerTrabalhando(texto)
  const linhas = secao(texto, SECAO_ESPERA)
  if (!linhas) return { fonte, erro: 'o CONTROLE.md não tem a seção "## Esperando por …" (por exemplo "## Esperando por você")', itens: [], decidido, trabalhando }
  const itens = []
  for (const l of linhas) {
    const m = /^\s*[-*]\s+(.*)$/.exec(l)
    if (!m || /^\s*$/.test(m[1]) || /^\[x\]/i.test(m[1])) continue
    let t = m[1].replace(/^\[ \]\s*/, '')
    const resp = /\s*Resposta esperada:\s*(.+)$/i.exec(t)
    if (resp) t = t.slice(0, resp.index)
    const titulo = /^\*\*(.+?)\*\*\s*[—:-]?\s*(.*)$/.exec(t)
    itens.push({ titulo: titulo ? titulo[1] : t, texto: titulo ? titulo[2] : '', resposta: resp ? resp[1].trim() : null })
  }
  return { fonte, itens, decidido, trabalhando, mtime }
}

/* "## Trabalhando agora": linhas "- Pasta | o que faz | HH:MM" (hora de início, de hoje).
   Hora mais de 6 h no futuro (ex.: começou ontem à noite) conta como de ontem; pouco no futuro (relógios
   diferentes) conta como agora. Linha sem hora ainda aparece. */
function lerTrabalhando(texto) {
  const r = []
  for (const l of secao(texto, 'Trabalhando agora') || []) {
    const m = /^\s*[-*]\s+(.*)$/.exec(l)
    if (!m) continue
    const partes = m[1].split('|').map((x) => x.trim())
    if (partes.length < 2 || !partes[0]) continue
    const hm = /^(\d{1,2})[:h](\d{2})$/.exec(partes[2] || '')
    let inicio = null
    if (hm) {
      const d = new Date(); d.setHours(Number(hm[1]), Number(hm[2]), 0, 0)
      if (d.getTime() > Date.now() + 6 * 3_600_000) d.setDate(d.getDate() - 1)
      inicio = d.getTime()
    }
    r.push({ pasta: partes[0].replace(/`/g, ''), oque: partes[1], hora: hm ? `${hm[1].padStart(2, '0')}:${hm[2]}` : null, inicio })
  }
  return r
}

/* ---------------- "trabalhando agora": sinais de vida, testes, bancos, CI ---------------- */
const IGNORAR = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.vite'])
const MAX_ARQ_PASTA = 3000   // teto de arquivos olhados por pasta de trabalho (para não ficar lento)

/* Sinal de vida de uma pasta. Escolha: olhar só os arquivos que o "git status" já listou (alterados, em
   conflito e novos), não a pasta inteira. Quem está trabalhando mexe justamente nesses; o resto do
   projeto (milhares de arquivos) não muda. Pasta nova sem commit aparece no status como "pasta/"; aí
   entramos nela, pulando .git, node_modules, .venv, __pycache__, dist e .pytest_cache, até 3000 arquivos.
   Limite conhecido: arquivo ignorado pelo .gitignore (log, cache) não conta como sinal de vida. */
function sinalDeVida(w) {
  let melhor = null, vistos = 0
  const olhar = (rel) => {
    if (vistos >= MAX_ARQ_PASTA) return
    const abs = join(w.pasta, rel)
    let st
    try { st = statSync(abs) } catch { return }
    if (st.isDirectory()) {
      const pilha = [rel.replace(/[\\/]+$/, '')]
      while (pilha.length && vistos < MAX_ARQ_PASTA) {
        const d = pilha.pop()
        let itens
        try { itens = readdirSync(join(w.pasta, d), { withFileTypes: true }) } catch { continue }
        for (const it of itens) {
          if (IGNORAR.has(it.name)) continue
          const r = d ? `${d}/${it.name}` : it.name
          if (it.isDirectory()) pilha.push(r)
          else if (it.isFile()) { vistos++; try { const s = statSync(join(w.pasta, r)); if (!melhor || s.mtimeMs > melhor.quando) melhor = { arquivo: r, quando: s.mtimeMs } } catch { /* sumiu */ } }
          if (vistos >= MAX_ARQ_PASTA) break
        }
      }
      return
    }
    vistos++
    if (!melhor || st.mtimeMs > melhor.quando) melhor = { arquivo: rel, quando: st.mtimeMs }
  }
  for (const p of [...(w.conflitos || []), ...(w.alterados || []), ...(w.soltos || [])]) {
    const caminho = p.includes(' -> ') ? p.split(' -> ').pop() : p
    olhar(caminho.replace(/^"(.*)"$/, '$1'))
  }
  return { ...(melhor || {}), vistos, noTeto: vistos >= MAX_ARQ_PASTA }
}

/* Cache em memória para o que é lento (powershell, docker, gh e o git de cada página de projeto).
   Até "ms" o valor guardado vale; de "ms" até "velho" (padrão 60 s) ele é mostrado e, ao mesmo tempo,
   renovado por trás (a página não espera); depois disso, espera o valor novo. Dois pedidos da mesma
   chave ao mesmo tempo esperam a mesma busca. invalidarCache(prefixo) apaga as chaves que começam com
   o prefixo; uma busca que já estava em curso não grava por cima (o resultado dela é de antes). */
const cache = new Map()      // chave -> { em, valor }
const buscando = new Map()   // chave -> { p, g }
const geracao = new Map()    // chave -> número; invalidarCache sobe o número
const VELHO_MAX = 10 * 60_000   // mostra o dado (já lido) na hora e renova por trás: a página não espera o gh/git
export function comCache(chave, ms, fn, velho = VELHO_MAX) {
  const c = cache.get(chave)
  const idade = c ? Date.now() - c.em : Infinity
  if (idade < ms) return Promise.resolve(c.valor)
  const g = geracao.get(chave) || 0
  let b = buscando.get(chave)
  if (!b || b.g !== g) {
    const p = fn()
      .then((valor) => { if ((geracao.get(chave) || 0) === g) cache.set(chave, { em: Date.now(), valor }); return valor })
      .finally(() => { if (buscando.get(chave)?.p === p) buscando.delete(chave) })
    b = { p, g }
    buscando.set(chave, b)
  }
  if (idade < Math.max(ms, velho)) { b.p.catch(() => {}); return Promise.resolve(c.valor) }
  return b.p
}
export function invalidarCache(prefixo) {
  for (const k of new Set([...cache.keys(), ...buscando.keys()]))
    if (k.startsWith(prefixo)) { cache.delete(k); geracao.set(k, (geracao.get(k) || 0) + 1) }
}
/* Página de projeto: o resultado dos comandos de git e gh (≈150 por página) fica guardado PAGINA_MS
   e, até PAGINA_VELHO, é mostrado enquanto se renova por trás. Chave com apelido e pasta: um projeto
   nunca recebe o dado de outro. Invalidado depois de cada "git fetch" e pelo botão "Atualizar". */
const PAGINA_MS = 90_000
const PAGINA_VELHO = 10 * 60_000
const chavePagina = (p) => `pagina|${p.apelido}|${p.pasta}`
export const invalidarPagina = (projeto) => invalidarCache(chavePagina(projeto))
export const paginaGuardada = (projeto) => cache.get(chavePagina(projeto))?.valor || null   // para os testes e para a visão geral da tela nova

/* Testes rodando neste computador: processos python com "pytest" na linha de comando. Comando fixo.
   O Windows não informa a pasta em que o processo está; informamos de qual pasta é o Python usado
   (o .venv), que pode ser compartilhado por várias pastas de trabalho. */
function lerTestesLocais(worktrees) {
  if (process.platform !== 'win32') return Promise.resolve({ erro: 'só sei ler processos no Windows', lista: [] })
  return comCache(`pytest|${P().apelido}`, 10_000, async () => {
    const r = await rodar('powershell.exe', ARGS_PYTEST, null, 8000)
    if (!r.ok) return { erro: (r.erro || 'powershell falhou').split('\n')[0], lista: [] }
    try {
      let procs = r.saida ? JSON.parse(r.saida) : []
      if (!Array.isArray(procs)) procs = [procs]
      const ids = new Set(procs.map((p) => p.id))
      // O python do .venv no Windows abre um segundo python (filho) com a mesma linha: conta uma vez só.
      const raizes = procs.filter((p) => !ids.has(p.pai))
      const pastas = worktrees.filter((w) => !w.sumiu).map((w) => ({ chave: w.pasta.replace(/\//g, '\\').toLowerCase(), nome: basename(w.pasta) })).sort((a, b) => b.chave.length - a.chave.length)
      const lista = raizes.map((p) => {
        const onde = `${p.exe || ''} ${p.cmd || ''}`.toLowerCase()
        const pasta = pastas.find((x) => onde.includes(x.chave + '\\') || onde.includes(x.chave + ' '))
        const args = String(p.cmd || '').replace(/^\s*("[^"]*"|\S+)\s*/, '')
        return { inicio: Date.parse(p.inicio), pasta: pasta ? pasta.nome : null, args }
      }).sort((a, b) => a.inicio - b.inicio)
      return { lista }
    } catch (e) { return { erro: 'resposta do powershell ilegível: ' + e.message, lista: [] } }
  })
}

/* Bancos de teste: docker ps (comando fixo). "Up 8 minutes" vira "ligado há 8 minutos". */
function emPortugues(status) {
  const un = { second: 'segundo', seconds: 'segundos', minute: 'minuto', minutes: 'minutos', hour: 'hora', hours: 'horas', day: 'dia', days: 'dias', week: 'semana', weeks: 'semanas', month: 'mês', months: 'meses', year: 'ano', years: 'anos' }
  let s = String(status || '')
  if (!/^Up\b/.test(s)) return s
  s = s.replace(/^Up\s+/, '').replace(/\(healthy\)/, '(saudável)').replace(/\(unhealthy\)/, '(com problema)').replace(/\(Paused\)/, '(pausado)')
    .replace(/Less than a second/i, 'menos de 1 segundo').replace(/About an? /i, 'cerca de 1 ').replace(/\b(\d+|1) (\w+)/, (_, n, u) => `${n} ${un[u] || u}`)
    .replace(/cerca de 1 (hour|minute)/, (_, u) => `cerca de 1 ${un[u]}`)
  return 'ligado há ' + s
}
function lerBancos(worktrees) {
  return comCache(`docker|${P().apelido}`, 10_000, async () => {
    const r = await rodar('docker', ARGS_DOCKER, null, 6000)
    if (!r.ok) return { erro: (r.erro || 'docker falhou').split('\n')[0], lista: [] }
    const nomes = worktrees.filter((w) => !w.sumiu).map((w) => basename(w.pasta))
    const prefixo = basename(P().pasta).split(/[_-]/)[0].toLowerCase()   // Projeto_conserto_banco -> conserto_banco
    const lista = r.saida.split('\n').filter(Boolean).map((l) => {
      const [nome, status, portas] = l.split('\t')
      const porta = /:(\d+)->/.exec(portas || '')
      // Palpite pelo nome: pg_conserto_banco -> Projeto_conserto_banco.
      const pasta = nomes.find((n) => { const suf = n.toLowerCase().replace(prefixo, '').replace(/^[_-]/, ''); return suf.length > 3 && nome.toLowerCase().includes(suf) }) || null
      return { nome, status: emPortugues(status), porta: porta ? porta[1] : null, pasta }
    })
    return { lista }
  })
}

/* CI em andamento no GitHub: gh run list (comando fixo) e, para cada execução não concluída,
   gh run view <id> --json jobs. O id vem da própria resposta do gh e só passa se for número. */
function lerCIAtivo() {
  if (!P().github) return Promise.resolve({ semGithub: true, lista: [] })
  const repo = P().github
  return comCache(`ci|${repo}`, 15_000, async () => {
    const r = await gh(['run', 'list', '--limit', '30', '--json', 'databaseId,status,headBranch,displayTitle,workflowName,event,startedAt,createdAt,url'], repo, 10000)
    if (!r.ok) return { erro: (r.erro || 'gh falhou').split('\n')[0], lista: [] }
    try {
      const ativos = JSON.parse(r.saida || '[]').filter((x) => x.status !== 'completed' && /^\d+$/.test(String(x.databaseId))).slice(0, 8)
      const lista = await Promise.all(ativos.map(async (x) => {
        const v = await gh(['run', 'view', String(x.databaseId), '--json', 'jobs'], repo, 10000)
        let jobs = []
        try { jobs = v.ok ? JSON.parse(v.saida).jobs || [] : [] } catch { /* sem jobs */ }
        return { id: x.databaseId, fila: x.status !== 'in_progress', branch: x.headBranch, titulo: x.displayTitle, fluxo: x.workflowName, url: x.url,
          inicio: Date.parse(x.startedAt || x.createdAt), total: jobs.length, feitos: jobs.filter((j) => j.status === 'completed').length,
          falhou: jobs.filter((j) => j.conclusion && !['success', 'skipped', 'neutral'].includes(j.conclusion)).map((j) => j.name),
          jobs: jobs.map((j) => ({ nome: j.name, status: j.status, resultado: j.conclusion })) }
      }))
      return { lista }
    } catch (e) { return { erro: 'resposta do gh ilegível: ' + e.message, lista: [] } }
  })
}

/* CI do último commit da main: gh run list --commit <sha> (mesmo leitor só-leitura dos PRs, cache de 15 s). */
function lerCIMain() {
  if (!P().github) return Promise.resolve({ semGithub: true, estado: 'sem' })
  const repo = P().github
  return comCache(`cimain|${repo}`, 15_000, async () => {
    const h = await git(['rev-parse', REF()])
    const sha = (h.saida || '').trim()
    if (!h.ok || !/^[0-9a-f]{40}$/.test(sha)) return { erro: 'não achei o último commit da main', estado: 'sem' }
    const r = await gh(['run', 'list', '--commit', sha, '--limit', '30', '--json', 'name,status,conclusion,url'], repo, 10000)
    if (!r.ok) return { erro: (r.erro || 'gh falhou').split('\n')[0], estado: 'sem' }
    try { return { sha, ...resumoCI(JSON.parse(r.saida || '[]')) } } catch { return { erro: 'resposta do gh ilegível', estado: 'sem' } }
  })
}

/* git fetch origin --quiet: só baixa as novidades do GitHub (refs origin/*). O servidor chama
   buscarOrigem() para cada projeto do projetos.json a cada 5 min; a página não espera. Comando fixo,
   conferido em leitura.mjs. Aqui fica o estado de cada projeto, para a tela dizer quando foi a última vez. */
export const estadoFetch = new Map()   // pasta -> { ultimoInicio, ultimoFim, rodando, ok, erro }
export async function buscarOrigem(projeto) {
  // "buscarNovidades": false (pasta particular): nunca roda fetch ali, nem se alguém chamar direto.
  if (particular(projeto)) return { pulado: true, rodando: false, ok: null, erro: null }
  const e = estadoFetch.get(projeto.pasta) || { ultimoInicio: 0, ultimoFim: 0, rodando: false, ok: null, erro: null }
  if (e.rodando) return e
  estadoFetch.set(projeto.pasta, Object.assign(e, { rodando: true, ultimoInicio: Date.now() }))
  const r = await gitLista(['fetch', 'origin', '--quiet'], projeto.pasta, 120_000)
  // Depois de cada fetch (deu certo ou não), a página guardada deste projeto deixa de valer.
  invalidarCache(chavePagina(projeto))
  return Object.assign(e, { rodando: false, ultimoFim: Date.now(), ok: r.ok, erro: r.ok ? null : (r.erro || '').split('\n')[0] })
}

/* Linhas de uma seção "## <nome>" até o próximo "## " (null se a seção não existir). */
function secao(texto, nome) {
  const ini = texto.search(new RegExp(`^##\\s+${nome}\\s*$`, 'm'))
  if (ini < 0) return null
  const resto = texto.slice(ini).split('\n').slice(1)
  const fim = resto.findIndex((l) => /^##\s/.test(l))
  return fim < 0 ? resto : resto.slice(0, fim)
}

/* "## Já decidido": cada item cita entre crases uma branch ou "PR <n>"; o texto depois do travessão é o motivo.
   O painel não mostra esses itens como pendentes. Sem a seção, nada muda. */
const vazioDecidido = () => ({ branches: new Map(), prs: new Map() })
function lerDecidido(texto) {
  const r = vazioDecidido()
  for (const l of secao(texto, 'Já decidido') || []) {
    const m = /^\s*[-*]\s+(.*)$/.exec(l)
    const alvo = m && /`([^`]+)`/.exec(m[1])
    if (!alvo) continue
    const depois = m[1].slice(alvo.index + alvo[0].length)
    const tr = /^\s*[—–:-]?\s*(.*)$/.exec(depois)
    const motivo = tr[1].trim().replace(/\.$/, '')
    const nome = alvo[1].trim()
    const pr = /^PR\s*#?(\d+)$/i.exec(nome)
    if (pr) r.prs.set(Number(pr[1]), motivo)
    else r.branches.set(nome, motivo)
  }
  return r
}

/* ---------------- montar o que a tela mostra ---------------- */
const nomePasta = (p) => basename(p)
const diasDesde = (ms) => Math.floor((Date.now() - ms) / 86_400_000)

function montar({ wt, prs, main, plano, controle, implantacao, robo, prsJuntadosGit, inicioPainel = Date.now() - process.uptime() * 1000 }) {
  const lista = wt.lista.filter((w) => !w.sumiu)
  // Pasta particular: os PRs são do repositório público; branch local com o mesmo nome não é a mesma coisa.
  const sepa = particular()
  const prPorBranch = new Map(sepa ? [] : (prs.abertos || []).map((p) => [p.branch, p]))
  const juntadoPorBranch = new Map(sepa ? [] : (prs.juntados || []).map((p) => [p.branch, p]))
  const esperando = [], alertas = [], andamento = [], jaDecidido = [], emTeste = [], resolvidosHoje = []
  const dec = controle.decidido || vazioDecidido()
  // Pastas com trabalho em curso: as de "## Trabalhando agora" e a do robô rodando.
  const emCurso = new Set((controle.trabalhando || []).map((t) => t.pasta.toLowerCase()))
  if (robo?.status?.estado === 'rodando' && robo.status.pasta) emCurso.add(robo.status.pasta.toLowerCase())

  /* 1. esperando por você */
  // Decisões do CONTROLE.md e do painel de implantação (DECISOES da página, da mais antiga para a mais
  // nova), juntas: a mesma decisão nas duas fontes aparece uma vez só, com o texto mais completo.
  const daPagina = [...(implantacao?.decisoes || [])].sort((a, b) => a.desde - b.desde)
    .map((x) => ({ titulo: x.titulo, texto: x.texto, parada: diasDesde(x.desde), trava: x.trava, desde: x.desde }))
  // Avisos que já não valem somem da tela (nada é apagado nos arquivos): entrega já juntada, painel reiniciado
  // depois do aviso, ou marcado "Já resolvi" (local/painel/resolvidos.json). Aviso velho ganha "ainda vale?".
  const marcas = lerResolvidos()
  const ctxAviso = { agora: Date.now(), juntados: new Set([...(sepa || prs.erro || prs.semGithub ? [] : (prs.juntados || []).map((p) => p.numero)), ...(prsJuntadosGit || [])]), inicioPainel, mtime: controle.mtime }
  for (const d of juntarDecisoes(controle.itens, daPagina)) {
    const chave = chaveAviso(P().apelido, d.titulo, d.texto || '')
    if (marcas[chave]) { resolvidosHoje.push({ chave, titulo: d.titulo, quando: marcas[chave].quando }); continue }
    const av = avaliarAviso(d, ctxAviso)
    if (av.esconder) continue
    esperando.push({ tipo: 'decisão', chave, velha: av.velha, titulo: d.titulo, texto: d.texto, ...(d.parada != null ? { parada: d.parada, trava: d.trava || [] } : {}), resposta: d.resposta || 'sua decisão' })
  }
  for (const w of sepa ? [] : lista) {   // pasta particular nunca é enviada: sem pedido de push
    if (!w.branch || w.emMerge || w.emRebase || w.conflitos.length || w.jaNaMain) continue
    if (w.naoEnviados > 0 && !w.alterados.length) {
      if (dec.branches.has(w.branch)) { jaDecidido.push({ alvo: w.branch, motivo: dec.branches.get(w.branch) }); continue }
      // Trabalho que ainda está em andamento (tarefa aberta ou commit "wip"): não é pergunta para a pessoa.
      if (emCurso.has(nomePasta(w.pasta).toLowerCase()) || /^\s*wip\b/i.test(w.ultimoCommit?.assunto || '')) {
        emTeste.push({ pasta: nomePasta(w.pasta), branch: w.branch, naoEnviados: w.naoEnviados, assunto: w.ultimoCommit?.assunto || '' }); continue
      }
      const destino = w.remotaPropria ? ` para ${w.upstream}` : ''
      esperando.push({ tipo: 'push', titulo: `${w.naoEnviados} commit(s) prontos em ${w.branch}`,
        texto: `Pasta ${nomePasta(w.pasta)}. ${w.remotaPropria ? `Ainda não enviados${destino}.` : 'Esta branch nunca foi enviada ao GitHub.'} Último: “${w.ultimoCommit?.assunto || '?'}”.`,
        resposta: 'OK para enviar (push), ou “ainda não”' })
    }
  }
  for (const p of prs.abertos || []) if (p.ci === 'verde' && p.conflito === 'nao' && !p.rascunho && !p.jaNaMain)
    if (dec.prs.has(p.numero)) jaDecidido.push({ alvo: `PR ${p.numero}`, motivo: dec.prs.get(p.numero) })
    else esperando.push({ tipo: 'merge', titulo: `PR ${p.numero} pronto para juntar à main`, texto: `“${p.titulo}”. CI verde e sem conflito.`, resposta: 'OK para juntar (merge), ou “ainda não”', url: p.url })
  // Tarefas do Painel Robô (só as das pastas deste projeto) que dependem de você: [~] commit pronto e [!] travou.
  for (const t of robo?.avaliadas || []) {
    const diario = robo.diarios?.get(t.id)
    if (t.situacao === 'espera_voce')
      esperando.push({ tipo: 'robô', classe: 'ac', titulo: `${t.id} pronta pela fila de tarefas${diario?.commit ? `: ${diario.commit}` : ''}`,
        texto: `Pasta ${t.pasta}. ${t.descricao.slice(0, 160)}${t.descricao.length > 160 ? '…' : ''}`,
        resposta: 'revise, envie, abra o PR e junte; o PainelRobô marca [x] sozinho quando vê o merge' })
    if (t.situacao === 'travada')
      esperando.push({ tipo: 'robô', classe: 'blq', titulo: `${t.id} travou na fila de tarefas`, texto: `Pasta ${t.pasta}. Motivo: ${t.motivo}.`,
        resposta: 'corrija ou ajuste a tarefa; depois troque [!] por [ ] na fila de tarefas' })
  }
  // Gerente de projeto (de hoje): as perguntas dele e as respostas que ele não pode dar sozinho.
  const ger = P().gerente ? lerTrabalhoDoDia(P().apelido) : null
  // Pergunta que a sessão do projeto já fez (entrou na main depois da pergunta) sai sozinha (pergunta_feita.mjs).
  for (const q of ger?.ok ? perguntasPendentes(ger.perguntas, P(), ger.quando) : [])
    esperando.push({ tipo: 'gerente', classe: 'and', titulo: q.texto, texto: `${q.sugestao ? `Sugestão do gerente: ${q.sugestao.replace(/[.\s]+$/, "")}. ` : ''}${q.mensagem ? `Mensagem pronta para copiar: “${q.mensagem}”` : ''}`, resposta: 'sua decisão' })
  for (const x of ger?.ok ? (ger.respostas || []).filter((x) => !x.simples) : [])
    esperando.push({ tipo: 'gerente', classe: 'and', titulo: x.pergunta, texto: `Sugestão do gerente: ${x.resposta.replace(/[.\s]+$/, "")}.${x.porque ? ` ${x.porque}` : ''}`, resposta: 'sua decisão' })

  /* 2. alertas */
  if (prs.erro) alertas.push({ grave: true, titulo: 'GitHub indisponível', texto: `O gh falhou (${prs.erro}). PRs, CI e conflitos não aparecem nesta tela; nada antigo é mostrado no lugar.` })
  if (robo?.status?.estado === 'morreu')
    alertas.push({ grave: true, titulo: `A fila de tarefas parou no meio${robo.status.tarefa ? ` da tarefa ${robo.status.tarefa}` : ''}`,
      texto: `O processo ${robo.status.pid} não existe mais, mas a fila de tarefas não registrou o fim. Confira a pasta ${robo.status.pasta || '?'} (pode ter ficado trabalho sem commit) antes de rodar de novo.` })
  const porBranch = new Map()
  for (const w of lista) if (w.branch) porBranch.set(w.branch, [...(porBranch.get(w.branch) || []), w])
  for (const [b, ws] of porBranch) if (ws.length > 1) alertas.push({ grave: true, titulo: `Duas pastas na mesma branch ${b}`, texto: ws.map((w) => nomePasta(w.pasta)).join(' e ') })
  // Pasta listada em "## Trabalhando agora": mesclagem/rebase pela metade e arquivos sem commit são o
  // trabalho em curso, não problema. Aparecem como "em trabalho (normal)", fora da contagem de alertas.
  const emTrabalho = []
  for (const w of lista) {
    const p = nomePasta(w.pasta)
    if (emCurso.has(p.toLowerCase())) {
      const o = []
      if (w.emMerge) o.push(`mesclagem pela metade${w.conflitos.length ? ` (${w.conflitos.length} arquivo(s) em conflito)` : ''}`)
      if (w.emRebase) o.push('rebase pela metade')
      if (w.conflitos.length && !w.emMerge) o.push(`${w.conflitos.length} arquivo(s) em conflito`)
      if (w.alterados.length || w.soltos.length) o.push(`${w.alterados.length} alterado(s), ${w.soltos.length} novo(s) sem commit`)
      const porRobo = robo?.status?.estado === 'rodando' && robo.status.pasta?.toLowerCase() === p.toLowerCase()
      if (o.length) emTrabalho.push({ titulo: `${p} — em trabalho (normal)`, texto: `${o.join('; ')}. ${porRobo ? `A fila de tarefas está nela (tarefa ${robo.status.tarefa}).` : 'Está listada em “Trabalhando agora”.'}` })
      if (w.solto) alertas.push({ grave: false, titulo: `${p} está sem branch (HEAD solto)`, texto: 'Commits feitos aqui podem se perder.' })
      continue
    }
    if (w.emMerge) alertas.push({ grave: true, titulo: `Mesclagem pela metade em ${p}`, texto: `Branch ${w.branch}. ${w.conflitos.length ? w.conflitos.length + ' arquivo(s) ainda em conflito.' : 'Os conflitos foram resolvidos, mas falta concluir a mesclagem (commit).'}` })
    if (w.emRebase) alertas.push({ grave: true, titulo: `Rebase pela metade em ${p}`, texto: `Branch ${w.branch}. Falta continuar ou abortar o rebase.` })
    if (w.emCherry) alertas.push({ grave: true, titulo: `Cherry-pick pela metade em ${p}`, texto: `Branch ${w.branch}.` })
    if (w.conflitos.length && !w.emMerge) alertas.push({ grave: true, titulo: `Conflito em ${p}`, texto: w.conflitos.slice(0, 6).join(', ') })
    if (w.solto) alertas.push({ grave: false, titulo: `${p} está sem branch (HEAD solto)`, texto: 'Commits feitos aqui podem se perder.' })
    if (!w.emMerge && !w.emRebase && (w.soltos.length || w.alterados.length))
      alertas.push({ grave: false, titulo: `Arquivos sem commit em ${p}`, texto: `${w.alterados.length} alterado(s), ${w.soltos.length} novo(s) sem commit: ${[...w.alterados, ...w.soltos].slice(0, 5).join(', ')}${w.alterados.length + w.soltos.length > 5 ? '…' : ''}` })
    if (w.branch && !w.jaNaMain && w.ultimoCommit && diasDesde(w.ultimoCommit.quando) > DIAS_PARADA)
      alertas.push({ grave: false, titulo: `${w.branch} parada há ${diasDesde(w.ultimoCommit.quando)} dias`, texto: `Pasta ${p}, ainda fora da main.` })
  }
  for (const p of prs.abertos || []) {
    if (p.jaNaMain) alertas.push({ grave: false, titulo: `PR ${p.numero} aparece aberto, mas já está na main`, texto: `O último commit de “${p.titulo}” já está na origin/main. Confira no GitHub se ele foi juntado e só falta fechar.`, url: p.url })
    const onde = sepa ? ' (repositório público)' : ''   // o conflito é calculado pelo GitHub, contra a main de lá
    if (p.conflito === 'sim') alertas.push({ grave: true, titulo: `PR ${p.numero} em conflito com a main${onde}`, texto: `“${p.titulo}” (${p.branch}).`, url: p.url })
    if (p.ci === 'vermelho') alertas.push({ grave: true, titulo: `CI vermelho no PR ${p.numero}${onde}`, texto: `“${p.titulo}”. Falhou: ${p.ciFalhou.join(', ') || '?'}.`, url: p.url })
  }

  /* 3. em andamento: uma linha por pasta */
  for (const w of lista) {
    const pr = w.branch && prPorBranch.get(w.branch)
    const jt = w.branch && juntadoPorBranch.get(w.branch)
    const sit = []
    if (w.sumiu) sit.push(['blq', 'pasta não existe mais'])
    if (w.emMerge) sit.push(['blq', 'mesclagem pela metade'])
    if (w.emRebase) sit.push(['blq', 'rebase pela metade'])
    if (w.conflitos.length) sit.push(['blq', `${w.conflitos.length} em conflito`])
    if (w.emMerge) { if (w.alterados.length) sit.push(['pen', `${w.alterados.length} arquivo(s) na mesclagem`]); if (w.soltos.length) sit.push(['and', `${w.soltos.length} novo(s) sem commit`]) }
    else if (w.alterados.length || w.soltos.length) sit.push(['and', `${w.alterados.length + w.soltos.length} arquivo(s) sem commit`])
    if (w.naoEnviados > 0 && !w.jaNaMain && !sepa) sit.push(['and', `${w.naoEnviados} commit(s) não enviados`])
    if (pr) sit.push([pr.conflito === 'sim' || pr.ci === 'vermelho' ? 'blq' : pr.ci === 'verde' ? 'ok' : 'pen',
      `PR ${pr.numero}: ${pr.jaNaMain ? 'já na main (aberto no GitHub)' : pr.conflito === 'sim' ? 'em conflito' : pr.ci === 'verde' ? 'CI verde' : pr.ci === 'vermelho' ? 'CI vermelho' : pr.ci === 'rodando' ? 'CI rodando' : 'sem CI'}`])
    const sujo = w.alterados.length || w.soltos.length
    const comecando = w.jaNaMain && sujo && !pr
    if (comecando) sit.push(['pen', 'trabalho começando: nada commitado ainda'])
    else if (w.jaNaMain && w.branch !== 'main') sit.push(['ok', jt ? `já na main (PR ${jt.numero}); a pasta pode ser removida` : 'tudo já está na main; a pasta pode ser removida'])
    if (!sit.length) sit.push(['ok', 'limpa, nada pendente'])
    andamento.push({ pasta: w.pasta, nome: nomePasta(w.pasta), branch: w.branch || '(sem branch)',
      fazendo: pr ? pr.titulo : comecando ? `(começou da main; último commit da main: ${w.ultimoCommit?.assunto || '?'})` : w.ultimoCommit?.assunto || '', quando: w.ultimoCommit?.quando, situacao: sit, ordem: w.jaNaMain && !comecando && !(pr && !pr.jaNaMain) ? 1 : 0 })
  }
  andamento.sort((a, b) => a.ordem - b.ordem || (b.quando || 0) - (a.quando || 0))

  /* 4. pronto: main nos últimos 7 dias (PRs juntados pelo gh; commits pela origin/main local) */
  const limite = Date.now() - DIAS_PRONTO * 86_400_000
  const prontoPRs = (prs.juntados || []).filter((p) => p.quando >= limite).sort((a, b) => b.quando - a.quando)

  return { esperando, resolvidosHoje, emTeste, jaDecidido, alertas: alertas.sort((a, b) => b.grave - a.grave), emTrabalho, andamento, prontoPRs, prPorBranch, robo }
}

/* ---------------- HTML ---------------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const dataHora = (ms) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const data = (ms) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
const ha = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} dia(s)` }

/* Bloco "Trabalhando agora". Tempos com data-desde são atualizados no navegador a cada segundo. */
const desde = (ms, txt) => `<span data-desde="${Math.round(ms)}">${esc(txt ?? haCurto(ms))}</span>`
/* "14:05" (hora e minuto, horário do computador). */
function horaMin(ms) { const x = new Date(ms); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}` }
function haCurto(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return `há ${s} s`
  const m = Math.floor(s / 60); if (m < 60) return `há ${m} min`
  const h = Math.floor(m / 60); if (h < 48) return `há ${h} h ${m % 60} min`
  return `há ${Math.floor(h / 24)} dias`
}
/* Cada tarefa de "## Trabalhando agora" com o progresso e se está parada (o texto diz "parado" ou o
   progresso não muda há mais de MIN_SEM_NOVIDADE min). Parada não conta como trabalhando e mostra
   "parado desde HH:MM" (hora da última novidade: progresso, arquivo mexido ou último commit). */
export function estadoTarefas(d) {
  const porNome = new Map((d.vivo.sinais || []).map((s) => [s.nome.toLowerCase(), s]))
  return (d.controle.trabalhando || []).map((t) => {
    const s = porNome.get(t.pasta.toLowerCase())
    const p = d.vivo.progresso.get(t.pasta)
    const semNovidade = !!(p?.quando && Date.now() - p.quando > MIN_SEM_NOVIDADE * 60_000)
    const parado = tarefaParada({ oque: t.oque, progressoTexto: p && !p.invalido ? p.texto : '', progressoQuando: p?.quando, minSemNovidade: MIN_SEM_NOVIDADE })
    const ultima = Math.max(p?.quando || 0, s?.quando || 0, s?.ultimoCommit || 0) || t.inicio
    const sit = situacaoTarefa(t, d.atividade)
    const lig = d.vivo.ligacoes?.get(chaveLinha(t)) || null
    const ult = Math.max(sit.ultima || 0, p?.quando || 0, s?.quando || 0, s?.ultimoCommit || 0) || null
    const paradoQ = !parado && ult != null && Date.now() - ult > MIN_PARADO * 60_000
    return { t, s, p, parado: parado || paradoQ, antiga: tarefaDeOutroDia(t), pronto: !!lig?.feito, motivoPronto: lig?.motivo || '', pastaSumiu: lig?.pastaExiste === false, paradoQ, ultimaAtiv: ult ? horaMin(ult) : '?', semNovidade: semNovidade && !parado, paradoDesde: ultima ? horaMin(ultima) : '?' }
  })
}
/* Linhas de "Trabalhando agora" ligadas a PR/branch/pasta que já está na main: saem da lista e entram em "Pronto". */
export function linhasProntas(todas) { return (todas || []).filter((a) => a.pronto && !a.antiga) }
function prontoDeTarefas(todas) {
  const x = linhasProntas(todas)
  if (!x.length) return ''
  return `<details class="terminadas" open><summary>Pronto: saiu de “Trabalhando agora” (${x.length})</summary><ul>${x.map(({ t, motivoPronto }) => `<li class="terminada"><b>${esc(t.pasta)}</b> <span class="mut">— ${esc(t.oque)}</span> <span class="chip ok">pronto · ${esc(motivoPronto)}</span></li>`).join('')}</ul></details>`
}
/* Tarefas do CONTROLE.md de um dia que já passou: não contam como "trabalhando agora"; ficam numa linha recolhida. */
function talvezTerminadas(todas, simples = false) {
  const x = todas.filter((a) => a.antiga)
  if (!x.length) return ''
  const itens = x.map(({ t }) => `<li class="terminada"><b>${esc(simples ? simplificar(t.pasta) : t.pasta)}</b> <span class="mut">— ${esc(simples ? simplificar(t.oque) : t.oque)}</span> <span class="chip pen">terminada?</span>${t.hora ? ` <span class="mut">começou às ${esc(t.hora)} de outro dia</span>` : ''}</li>`).join('')
  return `<details class="terminadas"><summary>Talvez já terminadas (${x.length})</summary><ul>${itens}</ul></details>`
}
/* "Já resolvi": esconde o aviso na tela (grava só em local/painel do PainelRobô). */
function botaoResolvi(e) {
  const P_ = P()
  return `<form method="post" action="/acao/resolvido" class="resolvi"><input type="hidden" name="acao" value="marcar"><input type="hidden" name="apelido" value="${esc(P_.apelido)}"><input type="hidden" name="titulo" value="${esc(e.titulo)}"><input type="hidden" name="texto" value="${esc(e.texto || '')}"><input type="hidden" name="volta" value="/p/${esc(P_.apelido)}"><button type="submit" title="Esconde este aviso da tela. Não muda nenhum arquivo do projeto.">Já resolvi</button></form>`
}
const marcaVelha = (e) => e.velha ? ' <span class="velhoq" title="Aviso com mais de 3 dias">ainda vale?</span>' : ''
function blocoResolvidos(v) {
  if (!v.resolvidosHoje?.length) return ''
  const P_ = P()
  const itens = v.resolvidosHoje.map((r) => `<li><span class="mut">${esc(r.titulo)}</span> <form method="post" action="/acao/resolvido" class="resolvi"><input type="hidden" name="acao" value="desfazer"><input type="hidden" name="chave" value="${esc(r.chave)}"><input type="hidden" name="volta" value="/p/${esc(P_.apelido)}"><button type="submit">Desfazer</button></form></li>`).join('')
  return `<details class="resolvidos tec"><summary>Resolvidos (${v.resolvidosHoje.length})</summary><ul>${itens}</ul></details>`
}
/* Chip do CI da main na linha da pasta que está na main (tela antiga). */
export function chipCIMain(a, c) {
  if (!c || c.semGithub || a.branch !== 'main') return ''
  const [cl, txt] = ROTULO_CI[c.estado] || ROTULO_CI.sem
  const cc = { ok: 'ok', al: 'blq', am: 'and', mut: 'pen' }[cl]
  const t = `CI da main: ${c.erro ? 'não deu para ler' : txt}`
  return ` <span class="chip ${cc}">${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t)}</span>`
}
function blocoTrabalhando(d, v) {
  const { sinais, testes, bancos, ci } = d.vivo
  const vivoTxt = (s) => !s ? '' : s.quando
    ? `<span class="vida${Date.now() - s.quando < 120_000 ? ' vivo' : ''}" data-pulso><i></i>último arquivo mexido ${desde(s.quando)}: <code>${esc(s.arquivo)}</code></span>`
    : `<span class="vida"><i></i>nenhum arquivo alterado${s.ultimoCommit ? `; último commit ${desde(s.ultimoCommit)}` : ''}</span>`

  // 1. tarefas abertas pela sessão de controle
  // Cada tarefa mostra a barra de progresso que o próprio subagente grava (ver lerProgresso);
  // sem arquivo válido, a barra animada de "está rodando, sem progresso informado".
  const todas = estadoTarefas(d)
  const lista = todas.filter((x) => !x.antiga && !x.pronto)
  const tarefas = lista.map(({ t, s, p, parado, paradoQ, semNovidade, paradoDesde, ultimaAtiv }) => {
    const progHtml = p && !p.invalido
      ? `<div class="barra prog"><span style="width:${Math.round((p.n / p.total) * 100)}%"></span></div>
      <div class="lin"><b>etapa ${p.n} de ${p.total}</b> (${Math.round((p.n / p.total) * 100)}%) — ${esc(p.texto)} <span class="mut">· atualizado ${desde(p.quando)}</span></div>`
      : `<div class="indet"><span></span></div><div class="lin mut">sem progresso informado${p?.invalido ? ' (o arquivo de progresso não está no formato “etapa 3 de 7 | o que faz”)' : ''}</div>`
    return `<li class="tarefa${parado ? ' parado' : ''}"><div class="lin"><b>${esc(t.pasta)}</b> <span class="mut">— ${esc(t.oque)}</span></div>
      <div class="lin mut">${paradoQ ? `<span class="chip pen" title="Sem atividade há mais de 1 hora">parado? (última atividade às ${esc(ultimaAtiv)})</span>` : parado ? `<b class="semnov">parado desde ${esc(paradoDesde)}</b>${t.inicio ? ` · começou às ${esc(t.hora)}` : ''}` : t.inicio ? `começou às ${esc(t.hora)} · rodando ${desde(t.inicio)}` : 'hora de início não informada'}${s ? '' : ' · pasta não encontrada no git'}</div>
      ${progHtml}${semNovidade ? `<div class="lin semnov">sem novidade ${desde(p.quando)}</div>` : ''}${vivoTxt(s)}</li>`
  }).join('')
  const nTarefas = lista.filter((x) => !x.parado).length, nParadas = lista.length - nTarefas
  const resumo = `<p class="resumo"><b>${nTarefas}</b> subagente${nTarefas === 1 ? '' : 's'} trabalhando${nParadas ? ` · <b>${nParadas}</b> parado${nParadas === 1 ? '' : 's'}` : ''} · <b>${testes.erro ? '?' : testes.lista.length}</b> teste${testes.lista.length === 1 ? '' : 's'} rodando neste computador · <b>${ci.erro ? '?' : ci.lista.length}</b> no GitHub</p>`
  const tarefasHtml = (tarefas ? `<ul>${tarefas}</ul>` : `<p class="vazio">Nada rodando agora.${d.controle.erro || todas.length ? '' : ' (seção “## Trabalhando agora” do CONTROLE.md vazia ou ausente)'}</p>`) + talvezTerminadas(todas)

  // 2. sinal de vida de todas as pastas
  const linhasVida = [...sinais].sort((a, b) => (b.quando || 0) - (a.quando || 0)).map((s) => `<tr><td><b>${esc(s.nome)}</b><small>${esc(s.branch || '')}</small></td><td>${vivoTxt(s)}${s.noTeto ? ' <small>(olhei só 3000 arquivos)</small>' : ''}</td></tr>`).join('')

  // 3. testes e bancos neste computador
  const tl = testes.erro ? `<p class="nota aviso">Testes neste computador: não deu para ler (${esc(testes.erro)}).</p>`
    : testes.lista.length ? `<ul>${testes.lista.map((t) => `<li><span class="vida vivo"><i></i></span><b>pytest rodando</b> ${desde(t.inicio)}${t.pasta ? ` · Python da pasta ${esc(t.pasta)}` : ''} <small class="mut"><code>${esc(t.args.slice(0, 90))}</code></small></li>`).join('')}</ul>`
      : '<p class="vazio">Nenhum teste (pytest) rodando neste computador.</p>'
  const bl = bancos.erro ? `<p class="nota aviso">Bancos de teste: não deu para ler (${esc(bancos.erro)}).</p>`
    : bancos.lista.length ? `<ul>${bancos.lista.map((b) => `<li><b>${esc(b.nome)}</b> — ${esc(b.status)}${b.porta ? ` · porta ${esc(b.porta)}` : ''}${b.pasta ? ` · parece ser de ${esc(b.pasta)}` : ''}</li>`).join('')}</ul>`
      : '<p class="vazio">Nenhum banco de teste (Docker) ligado.</p>'

  // 4. CI no GitHub
  const cl = ci.semGithub ? '<p class="vazio">Projeto sem GitHub no projetos.json.</p>' : ci.erro ? `<p class="nota aviso">Testes no GitHub: não deu para ler (${esc(ci.erro)}).</p>`
    : ci.lista.length ? `<ul>${ci.lista.map((r) => {
      const pr = v.prPorBranch.get(r.branch)
      const pct = r.total ? Math.round((r.feitos / r.total) * 100) : 0
      return `<li><div class="lin"><b>${esc(r.fluxo || 'CI')}</b> em <code>${esc(r.branch)}</code>${pr ? ` (PR ${pr.numero})` : ''} <span class="mut">— ${esc(r.titulo)}</span> <a href="${esc(r.url)}" target="_blank" rel="noopener">ver</a></div>
        ${r.fila ? '<div class="lin mut">na fila do GitHub, esperando começar</div><div class="indet"><span></span></div>'
        : `<div class="barra${r.falhou.length ? ' ruim' : ''}"><span style="width:${pct}%"></span></div>
        <div class="lin mut">${r.total ? `${r.feitos} de ${r.total} etapas concluídas` : 'etapas ainda não listadas'} · começou ${desde(r.inicio)}${r.falhou.length ? ` · <b class="erro">falhou: ${esc(r.falhou.join(', '))}</b>` : ''}</div>
        <div class="lin mut">${r.jobs.map((j) => `<span class="chip ${j.status !== 'completed' ? 'and' : j.resultado === 'success' || j.resultado === 'skipped' ? 'ok' : 'blq'}">${esc(j.nome)}: ${j.status !== 'completed' ? (j.status === 'in_progress' ? 'rodando' : 'na fila') : j.resultado === 'success' ? 'ok' : esc(j.resultado || '?')}</span>`).join(' ')}</div>`}</li>`
    }).join('')}</ul>` : '<p class="vazio">Nenhum teste rodando no GitHub agora.</p>'

  return `<section id="agora" class="tec"><h2>Trabalhando agora</h2>${resumo}
${blocoSessoes(d.atividade, { comProjeto: false })}
${prontoDeTarefas(todas)}
${v.robo?.status ? blocoRoboAgora(v.robo, 'Fila de tarefas do PainelRobô — numa pasta deste projeto') : ''}
<h3>Tarefas em andamento <span class="n">(do CONTROLE.md)</span></h3>${tarefasHtml}
<div class="cols"><div><h3>Testes rodando neste computador</h3>${tl}<h3>Bancos de teste ligados</h3>${bl}</div>
<div><h3>Testes no GitHub</h3>${cl}</div></div>
<details><summary>Sinal de vida de cada pasta (arquivo mexido mais recentemente)</summary><table><tbody>${linhasVida}</tbody></table>
<p class="nota">Olha só os arquivos que o git lista como alterados ou novos (e, em pastas novas, até 3000 arquivos, sem node_modules, .venv etc.). Ponto verde piscando: mexido há menos de 2 min.</p></details></section>`
}

/* Robô ao vivo (dentro de "Trabalhando agora"): lido de <dados do robô>/estado/robo_status.json. */
const ESTADO_ROBO = { rodando: ['ok', 'rodando'], parado: ['pen', 'parado'], pausado: ['and', 'pausado'], morreu: ['blq', 'parou no meio'] }
function blocoRoboAgora(r, nome = 'Fila de tarefas') {
  if (!r || r.ausente) return ''
  if (r.erro) return `<h3>${esc(nome)}</h3><p class="nota aviso">Não deu para ler a fila de tarefas (${esc(r.erro)}).</p>`
  const s = r.status
  if (!s) return `<h3>${esc(nome)}</h3><p class="vazio">A fila de tarefas ainda não rodou nenhuma vez${r.proxima ? `; a próxima tarefa seria <b>${esc(r.proxima)}</b>` : ''}.</p>`
  // Mesma fonte da tela da fila (porta 8770): ativa ou pausada vem do arquivo PAUSAR (r.ativo); "rodando"
  // ou "sem tarefa agora" vem do estado do último processo. "parado" sozinho confundia com "pausada".
  const [cls, rot] = s.estado === 'rodando' ? ESTADO_ROBO.rodando
    : s.estado === 'morreu' ? ESTADO_ROBO.morreu
    : r.ativo === false ? ['and', 'pausada, sem tarefa agora'] : ['ok', 'ativa, sem tarefa agora']
  const pausa = s.estado === 'rodando' && s.pausaPedida ? ` <span class="chip and">pausa pedida: não abre o próximo ciclo</span>` : ''
  let corpo
  if (s.estado === 'rodando' && s.tarefa) {
    const pct = Math.round(((s.etapa || 1) / 3) * 100)
    const etapaTxt = { 1: 'Claude trabalhando na tarefa', 2: 'conferindo commit e pasta no git', 3: 'registrando o resultado' }[s.etapa] || ''
    const vig = (r.vigia || []).filter((x) => x.quando >= (s.inicioTarefa || 0) && x.pasta?.toLowerCase() === s.pasta?.toLowerCase() && x.resultado === 'barrou').length
    corpo = `<div class="lin"><b>${esc(s.tarefa)}</b> em <b>${esc(s.pasta)}</b> <span class="mut">— ${esc(s.descricao || '')}</span></div>
      <div class="barra prog"><span style="width:${pct}%"></span></div>
      <div class="lin"><b>etapa ${s.etapa || 1} de 3</b> — ${esc(etapaTxt)} <span class="mut">· ciclo ${s.ciclo}/${s.maxCiclos} · tarefa começou ${desde(s.inicioTarefa || s.inicio)}${vig ? ` · <b class="erro">vigia barrou ${vig}x</b>` : ''}</span></div>`
  } else {
    const u = s.ultimoResultado
    corpo = `<div class="lin mut">${esc(s.motivo || '')}${s.fim ? ` · terminou ${desde(s.fim)}` : ''}</div>
      ${u ? `<div class="lin">Último resultado: <b>${esc(u.tarefa)}</b> → <span class="chip ${u.status === '!' ? 'blq' : 'ok'}">${esc({ '~': 'commit pronto, esperando você', '!': 'travou', x: 'concluída' }[u.status] || u.status)}</span>${u.falha ? ` <span class="mut">${esc(u.falha)}</span>` : ''}</div>` : ''}
      ${r.proxima ? `<div class="lin mut">Próxima tarefa liberada na fila: <b>${esc(r.proxima)}</b></div>` : ''}`
  }
  return `<h3>${esc(nome)} <span class="chip ${cls}">${esc(rot)}</span>${pausa} <span class="n">(PID ${esc(s.pid)})</span></h3>
    <div class="tarefa${s.estado === 'morreu' ? ' parado' : ''}">${corpo}</div>`
}

/* Seção "Fila do robô": cada tarefa com o motivo do estado (do escalonador) e o último diário de obra. */
const SITUACAO = { feita: ['ok', 'concluída'], espera_voce: ['ac', 'esperando você'], travada: ['blq', 'travou'], pronta: ['ok', 'pronta'],
  aguarda: ['pen', 'aguarda precedência'], area: ['pen', 'área ocupada'], pasta: ['and', 'pasta impedida'], tentada: ['pen', 'já tentada'] }
const NOTA_ROBO_PROJETO = '<p class="nota">A fila de tarefas é a parte automática do PainelRobô. Aqui entram só as tarefas cujas pastas são deste projeto; a fila inteira, o estado e a tela de controle ficam na aba <a href="/robo">Fila de tarefas</a>.</p>'
function secaoFilaRobo(r, titulo = 'Fila de tarefas', extra = '') {
  if (!r || r.ausente) return ''
  if (r.erro || !r.temFila) return `<section id="fila-robo"><h2>${titulo}</h2><p class="nota aviso">${r.erro ? `Não deu para ler a fila (${esc(r.erro)}).` : `Fila não encontrada em ${esc(r.fila)}.`}</p></section>`
  const linhas = r.avaliadas.map((t) => {
    const [cls, rot] = SITUACAO[t.situacao] || ['pen', t.situacao]
    const d = r.diarios?.get(t.id)
    const diario = d ? `<details><summary>diário: ${esc(d.resultado === 'ok' ? 'ok' : 'travou')} em ${esc(d.minutos)} min · ${dataHora(d.fim)}</summary>
        <div class="lin">${d.commit ? `commit <code>${esc(d.commit)}</code>` : 'sem commit'}${d.vigiaBarrou ? ` · vigia barrou ${esc(d.vigiaBarrou)}x` : ''}${d.falha ? ` · <b class="erro">${esc(d.falha)}</b>` : ''}</div>
        ${d.arquivos?.length ? `<pre>${esc(d.arquivos.join('\n'))}</pre>` : ''}
        ${d.sujeira?.length ? `<div class="lin mut">Sobrou sem commit:</div><pre>${esc(d.sujeira.join('\n'))}</pre>` : ''}
        ${d.respostaFinal?.length ? `<div class="lin mut">Final da resposta do Claude:</div><pre>${esc(d.respostaFinal.join('\n'))}</pre>` : ''}
        <div class="lin mut">${esc(d.arquivo)}</div></details>` : ''
    return `<tr class="${t.situacao === 'feita' ? 'feito' : ''}${t.id === r.proxima ? ' proxima' : ''}">
      <td><b>${esc(t.id)}</b><small>${esc(t.prioridade)}</small></td><td>${esc(t.area)}<small>${esc(t.pasta)}</small></td>
      <td>${esc(t.descricao.slice(0, 140))}${t.descricao.length > 140 ? '…' : ''}${diario}</td>
      <td><span class="chip ${cls}">${esc(rot)}</span>${t.id === r.proxima ? ' <span class="chip ok">próxima</span>' : ''}<small>${esc(t.motivo)}</small></td></tr>`
  }).join('')
  const n = (k) => r.avaliadas.filter((t) => t.situacao === k).length
  return `<section id="fila-robo"><h2>${titulo} <span class="n">(${r.avaliadas.length} tarefas · ${n('feita')} concluídas · ${n('espera_voce')} esperando você · ${n('travada')} travadas)</span></h2>${extra}
<div class="rolar"><table><thead><tr><th>Tarefa</th><th>Área / pasta</th><th>O que é</th><th>Estado e motivo</th></tr></thead><tbody>${linhas || '<tr><td colspan="4" class="vazio">Fila vazia.</td></tr>'}</tbody></table></div>
<p class="nota">Lida de ${esc(r.fila)} com as mesmas regras do escalonador do PainelRobô (sem rodar nada): só roda tarefa cujas dependências estão [x] e cuja área não está presa por [~] ou [!]; entre as liberadas, a de maior prioridade. Para pausar o robô entre um ciclo e outro, crie o arquivo ${esc(r.pausar)}.</p></section>`
}

const SCRIPT = `(function(){function f(ms){var s=Math.max(0,Math.round(ms/1000));if(s<60)return s+' s';var m=Math.floor(s/60);if(m<60)return m+' min';var h=Math.floor(m/60);if(h<48)return h+' h '+(m%60)+' min';return Math.floor(h/24)+' dias'}
function tique(){var n=Date.now();document.querySelectorAll('[data-desde]').forEach(function(e){var d=n-Number(e.getAttribute('data-desde'));e.textContent='há '+f(d);var p=e.closest('[data-pulso]');if(p&&d>120000)p.classList.remove('vivo')});
}
tique();setInterval(tique,1000);window.addEventListener('painel-atualizado',tique);
var b=document.getElementById('modo');if(b){var marca=function(){b.setAttribute('aria-pressed',document.documentElement.classList.contains('tecnico')?'true':'false')};marca();b.addEventListener('click',function(){var h=document.documentElement,tec=!h.classList.contains('tecnico');h.classList.toggle('tecnico',tec);try{localStorage.setItem('painel-modo',tec?'tecnico':'simples')}catch(e){}marca()})}})();${scriptParcial(30)}`
/* Roda no <head>, antes de desenhar: quem escolheu o modo técnico não vê o simples piscar. */
const SCRIPT_MODO_CEDO = `try{if(localStorage.getItem('painel-modo')==='tecnico')document.documentElement.classList.add('tecnico')}catch(e){}`

/* Barra colorida "Fases por estado", com as cores e os nomes da página bonita do projeto (se houver). */
const ROTULO = { ok: 'Concluída', and: 'Em andamento', pen: 'A fazer', blq: 'Depende de decisão' }
function barraFases(imp) {
  if (imp.vazio) return ''
  if (imp.erroFases) return `<section id="fases-estado"><h2>Fases por estado</h2><p class="nota aviso">Não deu para ler as fases da página (${esc(imp.erroFases)}). Veja os gráficos.</p></section>`
  const ordem = ['ok', 'and', 'pen', 'blq'], cont = Object.fromEntries(ordem.map((k) => [k, imp.fases.filter((f) => f.s === k).length]))
  const fatias = ordem.filter((k) => cont[k]).map((k) => `<span class="${k}" style="flex:${cont[k]}" title="${esc(ROTULO[k])}: ${cont[k]}"></span>`).join('')
  const legenda = ordem.map((k) => `<span class="chip ${k}">${esc(ROTULO[k])}: ${cont[k]}</span>`).join(' ')
  return `<section id="fases-estado"><h2>Fases por estado <span class="n">(${imp.fases.length} fases<span class="tec">, da página de gráficos, ${esc(imp.fonte.split(':')[0])}</span>)</span></h2><p class="acao simp">${cont.blq ? `Precisa de você: ${cont.blq} fase${cont.blq === 1 ? '' : 's'} ${cont.blq === 1 ? 'espera' : 'esperam'} uma decisão sua (veja “Esperando por você”).` : 'Nada para você fazer aqui.'}</p><div class="fatias">${fatias}</div><div>${legenda}</div></section>`
}

const CSS_TOPO = `
.topo{display:block;margin:0}
.btn.atual{background:var(--marca);color:var(--card);border-color:var(--marca)}
.linha-topo{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:14px 0}
.seletor{position:relative;border:0;padding:0}.seletor>summary{list-style:none;display:flex;gap:10px;align-items:center;cursor:pointer;padding:5px 12px 5px 10px;border-radius:10px;border:1px solid var(--bd);background:var(--card);font-size:15px;font-weight:600;min-height:40px}
.seletor>summary::-webkit-details-marker{display:none}.seletor>summary::after{content:"▾";color:var(--mut);font-size:13px}
.seletor>summary .inicial{width:28px;height:28px;font-size:14px;border-radius:7px}.seletor>summary img.logo{height:28px;max-width:none}
.corte{display:block;height:28px;overflow:hidden}.seletor .corte img.logo{height:calc(28px / var(--cc,1));max-width:none}
@media(prefers-color-scheme:dark){.seletor .corte img.logo{height:calc(28px / var(--ce,1))}}
.seletor ul{position:absolute;z-index:20;top:calc(100% + 6px);left:0;min-width:max(100%,260px);max-width:calc(100vw - 32px);background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:6px;list-style:none;margin:0}
.seletor li{border:0;padding:0}.seletor li a{display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:8px;color:var(--tx);text-decoration:none;white-space:nowrap}.seletor li a:hover,.seletor li a.atual{background:var(--acbg)}
.logo{height:30px;width:auto;max-width:150px;object-fit:contain;display:block}.logo.mini{height:24px;max-width:110px}.logo.grande{height:44px;max-width:200px}
.inicial{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;color:#fff;font-weight:700}.inicial.mini{width:24px;height:24px;font-size:12px}.inicial.grande{width:44px;height:44px;font-size:20px}
@media not all and (prefers-color-scheme:dark){.nome-logo-claro{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}}
@media(prefers-color-scheme:dark){.nome-logo-escuro{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}}
.btn.tema{min-width:34px;font-size:14px;line-height:1;padding:5px 9px}
.linha-estado{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--mut)}.linha-estado .btn{white-space:nowrap}
@media(max-width:600px){.linha-topo{flex-direction:column;align-items:flex-start}}
${CSS_ESTADO}`
const CSS = `
${CSS_TEMA}
*{box-sizing:border-box}body{margin:0 auto;max-width:1100px;padding:16px;font-size:14px;line-height:1.5;background:var(--bg);color:var(--tx)}
header{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;margin-bottom:12px}h1{font-size:19px;margin:0;color:var(--marca);flex:1}
.atual{font-size:13px;color:var(--mut)}.atual b{color:var(--tx)}
.btn{font:inherit;font-size:12px;font-weight:600;padding:5px 12px;border-radius:99px;border:1px solid var(--bd);background:var(--card);color:var(--tx);cursor:pointer;text-decoration:none}
section{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:12px 16px;margin-bottom:14px}
h2{font-size:15px;margin:0 0 8px;color:var(--marca)}h2 .n{font-size:12px;color:var(--mut);font-weight:500}
#esperando{background:var(--andbg);border-color:transparent}#esperando h2{color:var(--and)}#esperando h2{font-size:18px}
ul{margin:0;padding-left:0;list-style:none}li{padding:7px 0;border-top:1px solid var(--bd)}li:first-child{border-top:0}
.esp{display:flex;gap:10px;align-items:flex-start;font-size:15px}.resp{font-size:13px;color:var(--mut);margin-top:2px}.resp b{color:var(--tx)}
.chip{display:inline-block;font-size:11px;font-weight:650;padding:2px 8px;border-radius:99px;white-space:nowrap;margin:1px 0}
.ok{background:var(--okbg);color:var(--ok)}.and{background:var(--andbg);color:var(--and)}.pen{background:var(--penbg);color:var(--pen)}.blq{background:var(--blqbg);color:var(--blq)}.ac{background:var(--acbg);color:var(--ac)}
#alertas li{padding-left:12px;border-left:4px solid var(--and);margin:6px 0;border-top:0;background:var(--bg);border-radius:0 8px 8px 0;padding:6px 10px}
#alertas li.grave{border-left-color:var(--blq);background:var(--blqbg)}
.vazio{color:var(--mut)}#alertas li.vazio{border-left-color:var(--ok);background:var(--okbg)}
.aviso-topo{background:var(--blqbg);color:var(--blq);border:1px solid var(--blq);border-radius:10px;padding:10px 14px;margin-bottom:14px;font-weight:600}
table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;font-size:11px;color:var(--mut);font-weight:600;padding:4px 6px}
td{padding:7px 6px;border-top:1px solid var(--bd);vertical-align:top}td small{display:block;color:var(--mut);font-size:11px}tr.feito td{opacity:.6}
code{font-size:12px}.quando{display:inline-block;min-width:44px;color:var(--mut);font-size:12px}
.nota{font-size:12px;color:var(--mut);margin:8px 0 0}.nota.aviso{color:var(--and)}
details{border-top:1px solid var(--bd);padding:7px 0}details:first-of-type{border-top:0}summary{cursor:pointer}details ul{list-style:disc;padding-left:20px;margin:6px 0}details li{border:0;padding:2px 0}.saida{margin:4px 0 0;font-size:13px}
a{color:var(--ac)}
h3{font-size:13px;margin:12px 0 4px;color:var(--tx)}h3 .n{font-size:11px;color:var(--mut);font-weight:500}
#agora{border:1px solid var(--bd)}#agora h2{font-size:18px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media(max-width:760px){.cols{grid-template-columns:1fr}}
.lin{margin:1px 0}.mut{color:var(--mut)}.erro{color:var(--blq)}
.indet,.barra{position:relative;height:8px;border-radius:99px;background:var(--penbg);overflow:hidden;margin:5px 0}
.indet span{position:absolute;top:0;bottom:0;width:35%;border-radius:99px;background:var(--ok);animation:vai 1.6s ease-in-out infinite}
@keyframes vai{0%{left:-35%}100%{left:100%}}
.barra span{display:block;height:100%;border-radius:99px;background:var(--ok);transition:width .4s}.barra.ruim span{background:var(--blq)}
.vida{font-size:12px;color:var(--mut)}.vida i{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--pen);margin-right:6px;vertical-align:middle;opacity:.5}
.vida.vivo{color:var(--ok)}.vida.vivo i{background:var(--ok);opacity:1;animation:pulsa 1.2s ease-in-out infinite}
@keyframes pulsa{0%,100%{opacity:1}50%{opacity:.35}}
#alertas li.normal{border-left-color:var(--ok);background:var(--okbg)}
#recarga{font-size:12px;color:var(--mut)}
@media(prefers-reduced-motion:reduce){.indet span,.vida.vivo i{animation:none}}
.fatias{display:flex;height:18px;border-radius:99px;overflow:hidden;margin:4px 0 8px;gap:2px;background:var(--penbg)}.fatias span{display:block}
.fatias .ok{background:var(--ok)}.fatias .and{background:var(--amb)}.fatias .pen{background:var(--mut)}.fatias .blq{background:var(--blq)}
.resumo{margin:0 0 6px;font-size:13px;color:var(--mut)}.resumo b{color:var(--tx);font-size:15px}
.barra.prog{height:10px}.barra.prog span{background:var(--ok)}
li.tarefa.parado{background:var(--andbg);border-radius:8px;padding:7px 10px}.semnov{color:var(--and);font-weight:650;font-size:12px}
.idade{font-weight:650;color:var(--and)}.idade.velha{color:var(--blq)}
.velhoq{font-size:11px;color:var(--mut);border:1px dashed var(--mut);border-radius:99px;padding:0 6px;white-space:nowrap}
form.resolvi{display:inline;margin:0}form.resolvi button{font:inherit;font-size:11px;color:var(--mut);background:none;border:0;padding:2px 4px;cursor:pointer;text-decoration:underline;opacity:.75}form.resolvi button:hover{opacity:1}
li.terminada{opacity:.6}details.terminadas,details.resolvidos{margin-top:8px;font-size:13px;color:var(--mut)}
header .btn{white-space:nowrap}
.rolar{overflow-x:auto}.esp>div{min-width:0;overflow-wrap:anywhere}td code,td small{overflow-wrap:anywhere}
#fila-robo{border:1px solid var(--bd)}tr.proxima td{background:var(--okbg)}
#fila-robo td:nth-child(-n+2){white-space:nowrap}#fila-robo td:nth-child(4){min-width:170px}
td details{border:0;padding:4px 0 0}td details summary{font-size:12px;color:var(--mut)}
pre{font-size:11px;line-height:1.4;background:var(--bg);border:1px solid var(--bd);border-radius:6px;padding:6px 8px;margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto}
#agora .tarefa{padding:4px 0 8px}
${CSS_ATIVIDADE}
${CSS_TOPO}
html:not(.tecnico) .tec{display:none!important}html.tecnico .simp{display:none!important}
.modo-linha{display:flex;justify-content:flex-end;align-items:center;gap:10px;margin:-6px 0 10px;font-size:12px}
.btn.modo{display:inline-flex;padding:2px;gap:2px}.btn.modo .seg{padding:3px 11px;border-radius:99px;color:var(--mut)}
html:not(.tecnico) .btn.modo .seg-simp,html.tecnico .btn.modo .seg-tec{background:var(--marca);color:var(--card)}
.btn.modo:focus-visible{outline:2px solid var(--ac);outline-offset:2px}
.acao{margin:0 0 8px;font-weight:650;font-size:14px}
#esperando-s{background:var(--andbg);border-color:transparent}#esperando-s h2{color:var(--and);font-size:18px}#agora-s h2{font-size:18px}
#alertas-s li{border-left:4px solid var(--and);margin:6px 0;border-top:0;background:var(--bg);border-radius:0 8px 8px 0;padding:6px 10px}
#alertas-s li.grave{border-left-color:var(--blq);background:var(--blqbg)}#alertas-s li.vazio,#alertas-s li.normal{border-left-color:var(--ok);background:var(--okbg)}
#agora-s li.tarefa.parado{background:var(--andbg);border-radius:8px;padding:7px 10px;margin:4px 0;border-top:0}`

/* ---------------- modo simples (o padrão) ---------------- */
/* A página traz as duas versões: o que tem class="simp" aparece no modo simples e o que tem
   class="tec" só no modo técnico (botão "Detalhes técnicos"; a escolha fica no navegador). */
const sEsc = (t) => esc(simplificar(t))
const acao = (txt) => `<p class="acao">${esc(txt)}</p>`
// Textos das sessões do Claude (atividade.mjs) com as palavras do modo simples.
const htmlSimples = (h) => String(h).replace(/, lidas dos ganchos/g, '').replace(/\bsubagentes\b/g, 'ajudantes do Claude').replace(/\bsubagente\b/g, 'ajudante do Claude')
  .replace(/Push\/PR\/merge (feito|tentado) fora da sessão de controle/g, (m, x) => `Envio ao GitHub ${x} fora da sessão de controle`)
  .replace(/Push\/PR\/merge (feito|tentado) pela sessão de outro projeto/g, (m, x) => `Envio ao GitHub ${x} pela sessão de outro projeto`)

function trabalhandoSimples(d) {
  const { testes, bancos, ci } = d.vivo
  const todas = estadoTarefas(d)
  const lista = todas.filter((x) => !x.antiga && !x.pronto)
  const nAtivas = lista.filter((x) => !x.parado).length, nParadas = lista.length - nAtivas
  const itens = lista.map(({ t, p, parado, paradoQ, paradoDesde, ultimaAtiv }) => {
    const prog = p && !p.invalido
      ? `<div class="barra prog"><span style="width:${Math.round((p.n / p.total) * 100)}%"></span></div>
        <div class="lin">Etapa ${p.n} de ${p.total} — ${sEsc(p.texto)}</div>` : ''
    const oque = simplificar(String(t.oque).replace(/^\s*PARAD[OA]\s*(\([^)]*\))?\s*[—–-]\s*/i, ''))
    return `<li class="tarefa${parado ? ' parado' : ''}"><div class="lin"><b>${esc(oque)}</b></div>
      <div class="lin">${parado ? `<span class="chip pen">parado desde ${esc(paradoDesde)}</span>` : `${paradoQ ? `<span class="chip pen" title="Sem atividade há mais de 1 hora">parado? (última atividade às ${esc(ultimaAtiv)})</span>` : '<span class="chip ok">trabalhando</span>'} <span class="mut">${t.inicio ? `há ${desde(t.inicio, haCurto(t.inicio).replace(/^há /, ''))}` : ''}</span>`}</div>${prog}</li>`
  }).join('')
  const nTestes = (testes.erro ? 0 : testes.lista.length) + (ci.erro ? 0 : ci.lista.length)
  const nBancos = bancos.erro ? 0 : bancos.lista.length
  const resumo = `<p class="resumo"><b>${nAtivas}</b> ajudante${nAtivas === 1 ? '' : 's'} do Claude trabalhando${nParadas ? ` · <b>${nParadas}</b> parado${nParadas === 1 ? '' : 's'}` : ''} · testes automáticos: <b>${nTestes}</b> rodando</p>`
  return `<section id="agora-s" class="simp"><h2>Trabalhando agora</h2>${acao('Nada para você fazer aqui.')}${resumo}
${htmlSimples(blocoSessoes(d.atividade, { comProjeto: false }))}
${prontoDeTarefas(todas)}<h3>Tarefas</h3>${itens ? `<ul>${itens}</ul>` : '<p class="vazio">Nenhuma tarefa aberta agora.</p>'}${talvezTerminadas(todas, true)}
<p class="lin mut">Testes automáticos: ${nTestes ? `${nTestes} rodando agora (neste computador ou no GitHub).` : 'nenhum rodando agora.'} Banco de teste: ${nBancos ? `${nBancos} ligado(s).` : 'nenhum ligado.'}</p></section>`
}

function esperandoSimples(v, aprov, nEsperando, numero, link) {
  const rot = { 'decisão': 'Decisão', push: 'Enviar', merge: 'Juntar', 'robô': 'Fila de tarefas', gerente: 'Gerente' }
  const titulo = (e) => {
    if (e.tipo === 'push') return 'Trabalho pronto para enviar ao GitHub'
    if (e.tipo === 'merge') return simplificar(e.titulo.replace(/^PR (\d+) pronto para juntar à main$/, 'Entrega $1 pronta para entrar na versão oficial'))
    return simplificar(e.titulo)
  }
  const texto = (e) => {
    if (e.tipo === 'push') return `Último trabalho: “${frasePronto(/Último: “(.*)”\.?$/.exec(e.texto)?.[1] || '')}”.`
    if (e.tipo === 'merge') return `${frasePronto(/^“(.*)”/.exec(e.texto)?.[1] || e.texto)}. Testes aprovados e sem conflito.`
    return simplificar(e.texto)
  }
  const resposta = (e) => e.tipo === 'push' ? 'OK para enviar, ou “ainda não”' : e.tipo === 'merge' ? 'OK para juntar, ou “ainda não”' : simplificar(e.resposta)
  const itens = aprov.map(htmlSimples).join('') + v.esperando.map((e) => `
    <li class="esp"><span class="chip ${e.classe || (e.tipo === 'decisão' ? 'and' : 'ac')}">${rot[e.tipo]}</span>
      <div><b>${esc(titulo(e))}</b>${marcaVelha(e)}${texto(e) ? ` — ${esc(texto(e))}` : ''}${link(e.url, 'ver')}
      ${e.parada != null ? `<div class="resp"><span class="idade${e.parada >= 7 ? ' velha' : ''}">esperando há ${e.parada} dia${e.parada === 1 ? '' : 's'}</span>${e.trava.length ? ` · segura: ${sEsc(e.trava.join(', '))}` : ''}</div>` : ''}
      ${e.resposta && e.resposta !== 'sua decisão' ? `<div class="resp">O que responder: <b>${esc(resposta(e))}</b></div>` : ''}${e.chave ? botaoResolvi(e) : ''}</div></li>`).join('')
  const emTeste = v.emTeste.length ? `<h3>Ainda em teste — não precisa fazer nada</h3><ul>${v.emTeste.map((x) => `<li class="esp"><span class="chip pen">em teste</span><div>${esc(frasePronto(x.assunto) || 'Trabalho em andamento')}. <span class="mut">Trabalho salvo só neste computador; vai virar pedido de envio quando os testes terminarem.</span></div></li>`).join('')}</ul>` : ''
  return `<section id="esperando-s" class="simp"><h2>${numero}. Esperando por você <span class="n">(${nEsperando})</span></h2>${acao(fraseAcao(nEsperando))}
<ul>${itens || '<li class="vazio">Nada esperando por você agora.</li>'}</ul>${emTeste}</section>`
}

function alertasSimples(v, alertasSessoes, nAlertas, link) {
  const itens = alertasSessoes.map(htmlSimples).join('') + v.alertas.map((a) => `<li class="${a.grave ? 'grave' : 'leve'}"><b>${sEsc(a.titulo)}</b> — ${sEsc(a.texto)}${link(a.url, 'ver')}</li>`).join('')
    + v.emTrabalho.map((a) => `<li class="normal"><b>${sEsc(a.titulo)}</b> — ${sEsc(a.texto)}</li>`).join('')
  return `<section id="alertas-s" class="simp"><h2>2. Alertas <span class="n">(${nAlertas})</span></h2>${acao(nAlertas ? `Precisa de você: ${nAlertas} alerta${nAlertas === 1 ? '' : 's'} para olhar.` : 'Nada para você fazer aqui.')}
<ul>${itens || '<li class="vazio">Nenhum alerta.</li>'}</ul></section>`
}

function andamentoSimples(v, numero) {
  const itens = v.andamento.map((a) => {
    const principal = a.branch === REF().replace(/^origin\//, '') || a.branch === 'main'
    const nome = principal ? 'Pasta principal (versão oficial)' : a.nome
    const fazendo = principal ? '' : frasePronto(a.fazendo.replace(/^\(começou da main; último commit da main: .*\)$/, 'acabou de começar'))
    const sit = principal && a.situacao.length === 1 && /^limpa/.test(a.situacao[0][1]) ? [['ok', 'em dia com o GitHub']] : a.situacao
    return `<li${a.ordem ? ' class="mut"' : ''}><b>${esc(nome)}</b>${fazendo ? ` — ${esc(fazendo)}` : ''}<div>${sit.map(([c, t]) => `<span class="chip ${c}">${esc(situacaoSimples(t))}</span>`).join(' ')}${a.quando ? ` <span class="mut">· mexido ${ha(a.quando)}</span>` : ''}</div></li>`
  }).join('')
  return `<section class="simp"><h2>${numero}. Em andamento <span class="n">(uma linha por mesa de trabalho)</span></h2>${acao('Nada para você fazer aqui.')}<ul>${itens || '<li class="vazio">Nenhuma mesa de trabalho aberta.</li>'}</ul></section>`
}

function prontoSimples(d, v, numero, link) {
  if (d.prs.erro) return `<section class="simp"><h2>${numero}. Pronto</h2><p class="nota aviso">O GitHub não respondeu agora; a lista volta na próxima atualização.</p></section>`
  if (d.prs.semGithub) return ''
  const normais = v.prontoPRs.filter((p) => !ehAtualizacaoAutomatica(p.titulo))
  const auto = v.prontoPRs.length - normais.length
  const itens = normais.map((p) => `<li><span class="quando">${data(p.quando)}</span> ${esc(frasePronto(p.titulo))}${link(p.url, 'ver')}</li>`).join('')
    + (auto ? `<li><span class="quando"></span> ${auto} atualização${auto === 1 ? '' : 'ões'} automática${auto === 1 ? '' : 's'} de segurança</li>` : '')
  return `<section class="simp"><h2>${numero}. Pronto <span class="n">(entrou na versão oficial nos últimos ${DIAS_PRONTO} dias)</span></h2>${acao('Nada para você fazer aqui.')}
<ul>${itens || '<li class="vazio">Nada novo nesse período.</li>'}</ul></section>`
}

function html(d, v, geradoEm, opc = {}) {
  opc = { servidor: false, ...opc }
  const Pj = P()
  const base = `/p/${Pj.apelido}`
  const tipoRot = { 'decisão': 'Decisão', push: 'Enviar', merge: 'Juntar', 'robô': 'Fila de tarefas', gerente: 'Gerente' }
  const link = (u, t = 'abrir no GitHub') => u ? ` <a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : ''
  const aprov = itensAprovacao(d.atividade, { comProjeto: false })
  const nEsperando = aprov.length + v.esperando.length
  const esperando = aprov.join('') + (v.esperando.length ? v.esperando.map((e) => `
    <li class="esp"><span class="chip ${e.classe || (e.tipo === 'decisão' ? 'and' : 'ac')}">${tipoRot[e.tipo]}</span>
      <div><b>${esc(e.titulo)}</b>${marcaVelha(e)}${e.texto ? ` — ${esc(e.texto)}` : ''}${link(e.url)}
      ${e.parada != null ? `<div class="resp"><span class="idade${e.parada >= 7 ? ' velha' : ''}">parada há ${e.parada} dia${e.parada === 1 ? '' : 's'}</span> · ${e.trava.length ? `trava: ${esc(e.trava.join(', '))}` : 'não trava nenhuma fase'}</div>` : ''}
      <div class="resp">Resposta esperada: <b>${esc(e.resposta)}</b></div>${e.chave ? botaoResolvi(e) : ''}</div></li>`).join('')
    : aprov.length ? '' : '<li class="vazio">Nada esperando por você agora.</li>')
  const imp = d.implantacao
  const controleNota = (d.controle.vazio
    ? '<p class="nota">Este projeto não tem CONTROLE.md no projetos.json (campo “controle”): decisões escritas à mão não aparecem aqui.</p>'
    : d.controle.erro
    ? `<p class="nota aviso">Atenção: ${esc(d.controle.erro)}, então as decisões escritas à mão não aparecem aqui. A sessão de controle cria e mantém o CONTROLE.md, com a seção “## Esperando por …”.</p>`
    : `<p class="nota">Decisões lidas de ${esc(d.controle.fonte)}.</p>`)
    + (imp.vazio ? '' : imp.erroDecisoes ? `<p class="nota aviso">Não deu para ler as decisões da página do painel de implantação (${esc(imp.erroDecisoes)}).</p>`
      : `<p class="nota">E ${imp.decisoes.length} decisões de ${esc(imp.fonte)} (lista DECISOES), da mais antiga para a mais nova.</p>`)
  const emTesteTec = v.emTeste.length ? `<h3>Ainda em teste (não é pedido de push: a tarefa está aberta ou o commit é “wip”)</h3><ul>${v.emTeste.map((x) => `<li class="esp"><span class="chip pen">em teste</span><div><b>${x.naoEnviados} commit(s) em ${esc(x.branch)}</b> — Pasta ${esc(x.pasta)}. Último: “${esc(x.assunto)}”.</div></li>`).join('')}</ul>` : ''
  const decididoNota = v.jaDecidido.length
    ? `<p class="nota">Já decidido (não pendente): ${v.jaDecidido.map((j) => `${esc(j.alvo)} — ${esc(j.motivo)}`).join('; ')}.</p>` : ''
  const alertasSessoes = itensAlerta(d.atividade, { comProjeto: false })
  const nAlertas = alertasSessoes.length + v.alertas.length
  const alertas = alertasSessoes.join('') + (v.alertas.length ? v.alertas.map((a) => `<li class="${a.grave ? 'grave' : 'leve'}"><b>${esc(a.titulo)}</b> — ${esc(a.texto)}${link(a.url)}</li>`).join('')
    : alertasSessoes.length ? '' : '<li class="vazio">Nenhum alerta.</li>')
  const andamento = v.andamento.map((a) => `<tr${a.ordem ? ' class="feito"' : ''}>
      <td><b>${esc(a.nome)}</b><small>${esc(a.pasta)}</small></td><td><code>${esc(a.branch)}</code></td>
      <td>${esc(a.fazendo)}${a.quando ? `<small>último commit ${ha(a.quando)}</small>` : ''}</td>
      <td>${a.situacao.map(([c, t]) => `<span class="chip ${c}">${esc(t)}</span>`).join(' ')}${chipCIMain(a, d.vivo.ciMain)}</td></tr>`).join('')
  const pronto = (d.prs.erro || d.prs.semGithub ? '' : v.prontoPRs.map((p) => `<li><span class="quando">${data(p.quando)}</span> PR ${p.numero} — ${esc(p.titulo)}${link(p.url, 'ver')}</li>`).join(''))
  const commits = d.main.commits.map((c) => `<li><span class="quando">${data(c.quando)}</span> <code>${esc(c.hash)}</code> ${esc(c.assunto)}</li>`).join('')
  const limpo = (s) => s.replace(/\*\*|`/g, '')
  const fases = d.plano.fases.map((f) => `<details><summary><b>${esc(f.n)}</b> — ${esc(limpo(f.titulo))} <span class="chip ${classePct(f.andamento?.pct)}">${esc(textoPct(f.andamento?.pct))}</span></summary>
      <p class="nota tec">${esc(detalhePct(f.andamento || { fonte: 'nenhuma' }, d.plano.estado))}</p>
      ${f.nota.length ? `<p>${esc(limpo(f.nota.join(' ')))}</p>` : ''}${f.itens.length ? `<ul>${f.itens.map((i) => `<li>${esc(limpo(i))}</li>`).join('')}</ul>` : ''}
      ${f.saida ? `<p class="saida"><b>Pronta quando:</b> ${esc(limpo(f.saida))}</p>` : ''}
      ${f.tecnico?.length ? `<div class="tec"><p><b>Detalhes técnicos</b></p><ul>${f.tecnico.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>` : ''}</details>`).join('')
  const fetchTxt = particular(Pj) ? `Commits da ${REF()} lidos da pasta particular (local).` : d.main.atualizadaEm ? `Dados da main conferidos com o GitHub pela última vez ${ha(d.main.atualizadaEm)} (${dataHora(d.main.atualizadaEm)}).` : 'Não sei quando a main foi conferida com o GitHub pela última vez.'
  const f = estadoFetch.get(Pj.pasta) || {}
  const fetchNota = particular(Pj) ? `${TXT_SEM_BUSCA[0].toUpperCase()}${TXT_SEM_BUSCA.slice(1)}: o servidor não roda “git fetch” aqui.`
    : !opc.servidor
    ? 'Este arquivo foi gerado pela linha de comando, que não roda “git fetch”; o servidor do painel roda.'
    : `O servidor do painel roda “git fetch origin” (só baixa novidades do GitHub; não muda nenhuma pasta de trabalho) a cada 5 min, em todos os projetos (menos nos de pasta particular, com “buscarNovidades”: false).${f.ultimoFim && f.ok ? ` Última vez: ${haCurto(f.ultimoFim)}.` : ''}${f.rodando ? ' Baixando agora.' : f.ok === false ? ` A última tentativa falhou: ${f.erro || '?'}.` : ''}`
  const emTrabalho = v.emTrabalho.map((a) => `<li class="normal"><b>${esc(a.titulo)}</b> — ${esc(a.texto)}</li>`).join('')
  const trabalhando = blocoTrabalhando(d, v)
  // A seção 3 (Painel Robô) só existe quando o robô tem tarefa numa pasta deste projeto; as seguintes se ajustam.
  const num = (i) => (v.robo && !v.robo.ausente ? i + 1 : i)

  const est = estadoRobo()
  const linhaEstado = `<div class="linha-estado" title="Os dados do git e do GitHub ficam guardados em memória e são renovados por trás depois de ${PAGINA_MS / 1000} s; “Atualizar” lê tudo agora."><span>Atualizado às ${horaMin(geradoEm)} · git e GitHub lidos ${d.lidoEm && geradoEm - d.lidoEm >= 1000 ? haCurto(d.lidoEm) : 'agora'} · <span id="recarga">atualiza a cada 30 s</span></span><a class="btn" href="${opc.servidor ? '?atualizar=1' : ''}" title="Lê tudo de novo, sem usar o que estava guardado">Atualizar</a></div>`
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">${ICONE_ABA}
<title>${esc(tituloAba(est))}</title>
<meta name="gerado-por" content="painel/gerar_painel.mjs — não edite: este arquivo é refeito a cada abertura">
<style>${CSS}</style>
<script${opc.nonce ? ` nonce="${esc(opc.nonce)}"` : ''}>${SCRIPT_MODO_CEDO}</script>
<script${opc.nonce ? ` nonce="${esc(opc.nonce)}"` : ''}>${SCRIPT_TEMA}</script>
<noscript><meta http-equiv="refresh" content="30"></noscript></head><body>
${opc.servidor ? barraTopo(opc.projetos, Pj, 'agora', v.roboGeral, linhaEstado, est) : `<div class="linha-topo"><span></span>${linhaEstado}</div>`}
<div class="modo-linha"><button id="modo" class="btn modo" type="button" aria-pressed="false" title="Troca entre o modo simples e os detalhes técnicos"><span class="seg seg-simp">Modo simples</span><span class="seg seg-tec">Detalhes técnicos</span></button></div>
${d.prs.erro ? `<div class="aviso-topo">GitHub indisponível: ${esc(d.prs.erro)}. PRs, CI e conflitos com a main não estão nesta tela. Nada antigo foi mostrado no lugar.</div>` : ''}
${d.prs.semGithub ? '<p class="nota aviso" style="margin:0 0 12px">Este projeto não tem “github” no projetos.json: PRs e CI não aparecem.</p>' : ''}
${particular(Pj) ? `<p class="nota aviso" style="margin:0 0 12px">${esc(Pj.github ? `${NOTA_PARTICULAR} (${Pj.github})` : 'A pasta local é particular e não é comparada com o GitHub.')} ${esc(TXT_SEM_BUSCA[0].toUpperCase() + TXT_SEM_BUSCA.slice(1))}.</p>` : ''}
${d.wt.erro ? `<div class="aviso-topo">Não consegui ler as pastas de trabalho de ${esc(Pj.pasta)}: ${esc(d.wt.erro)}</div>` : ''}

${barraFases(imp)}

${trabalhandoSimples(d)}
${trabalhando}

${esperandoSimples(v, aprov, nEsperando, 1, link)}
<section id="esperando" class="tec"><h2>1. Esperando por você <span class="n">(${nEsperando})</span></h2><ul>${esperando}</ul>${blocoResolvidos(v)}${emTesteTec}${controleNota}${decididoNota}</section>

${alertasSimples(v, alertasSessoes, nAlertas, link)}
<section id="alertas" class="tec"><h2>2. Alertas <span class="n">(${nAlertas})</span></h2><ul>${alertas}${emTrabalho}</ul></section>

${secaoFilaRobo(v.robo, '3. Fila de tarefas do PainelRobô — tarefas deste projeto', NOTA_ROBO_PROJETO)}

${andamentoSimples(v, num(3))}
<section class="tec"><h2>${num(3)}. Em andamento <span class="n">(uma linha por pasta de trabalho)</span></h2>
<div class="rolar"><table><thead><tr><th>Pasta</th><th>Branch</th><th>O que está fazendo</th><th>Situação</th></tr></thead><tbody>${andamento}</tbody></table></div></section>

${prontoSimples(d, v, num(4), link)}
<section class="tec"><h2>${num(4)}. Pronto <span class="n">(entrou na ${esc(REF())} nos últimos ${DIAS_PRONTO} dias)</span></h2>
${d.prs.erro ? '<p class="nota aviso">PRs juntados: indisponível (GitHub fora).</p>' : d.prs.semGithub ? '' : `${particular(Pj) ? `<p class="nota">PRs juntados na main do repositório público (${esc(Pj.github)}), não na pasta local:</p>` : ''}<ul>${pronto || '<li class="vazio">Nenhum PR juntado nesse período.</li>'}</ul>`}
<details><summary>Commits da ${esc(REF())} nesse período (${d.main.commits.length})</summary><ul>${commits}</ul></details>
<p class="nota">${esc(fetchTxt)} ${esc(fetchNota)}</p></section>

${ordensHtml(Pj.apelido, { classe: 'nota ordens' })}${comAuto(Pj, blocoGerente(Pj))}
<section><h2>${num(5)}. Fases do plano <span class="n tec">${d.plano.fonte ? `(de ${esc(d.plano.fonte)})` : ''}</span></h2><p class="acao simp">Nada para você fazer aqui.</p>
${d.plano.vazio ? '<p class="nota">Este projeto não tem plano no projetos.json (campo “plano”).</p>'
    : d.plano.erro ? `<p class="nota aviso">${esc(d.plano.erro)}</p>`
    : d.plano.fases.length ? `<p class="nota tec">${esc(NOTA_REGRA)}</p><details><summary>Ver as ${d.plano.fases.length} fases</summary>${fases}</details>`
    : '<p class="nota">O plano não tem fases no formato “### Fase N — título”.</p>'}</section>

<p class="nota tec" style="text-align:center">Gerado por painel/gerar_painel.mjs a partir do git, do GitHub, do plano, da página de gráficos, do CONTROLE.md, dos arquivos de progresso, da fila de tarefas e da atividade das sessões em ${((opc.ms || 0) / 1000).toFixed(1)} s${d.lidoEm && geradoEm - d.lidoEm >= 1000 ? ` (git e GitHub guardados de ${dataHora(d.lidoEm)}; a leitura levou ${((opc.msComandos || 0) / 1000).toFixed(1)} s)` : ''}. Não edite: é refeito a cada abertura (o git e o GitHub ficam guardados por até ${PAGINA_MS / 1000} s e são lidos de novo depois de cada “git fetch” e pelo botão “Atualizar”). Esta página só mostra; não tem botão que execute comando.</p>
<script${opc.nonce ? ` nonce="${esc(opc.nonce)}"` : ''}>${SCRIPT}</script>
</body></html>`
}

/* ---------------- topo comum: seletor de projeto e abas ---------------- */
/* Logo com versão clara e escura (a escura vem pela media query do navegador, sem script).
   Altura fixa e largura proporcional: logo horizontal aparece inteiro. */
export function logoHtml(p, cls = 'logo') {
  if (!p.logo && ehOKit(p)) return marcaSozinha(cls)
  if (!p.logo) return `<span class="inicial ${cls}" style="background:${esc(p.cor)}">${esc(p.nome.slice(0, 1).toUpperCase())}</span>`
  const claro = `/logo/${p.logo.split('/').map(encodeURIComponent).join('/')}`
  const escuro = `/logo/${(p.logoEscuro || p.logo).split('/').map(encodeURIComponent).join('/')}`
  return `<picture>${escuro !== claro ? `<source srcset="${esc(escuro)}" media="(prefers-color-scheme: dark)">` : ''}<img class="${cls}" src="${esc(claro)}" alt="${esc(p.nome)}"></picture>`
}
/* Nome ao lado do logo: some (fica só para leitor de tela) no tema em que o logo já traz o nome. */
/* Logo do seletor: só a parte principal (o subtítulo pequeno de baixo fica de fora), em cada tema. */
function logoSeletor(p) {
  if (!p.logo) return logoHtml(p)
  const c = p.corte || {}, cc = c.claro || 1, ce = c.escuro || 1
  if (cc === 1 && ce === 1) return logoHtml(p)
  return `<span class="corte" style="--cc:${cc};--ce:${ce}">${logoHtml(p)}</span>`
}
function nomeAoLado(p) {
  const n = p.nomeNoLogo || {}
  const cls = [n.claro && p.logo ? 'nome-logo-claro' : '', n.escuro && p.logo ? 'nome-logo-escuro' : ''].filter(Boolean).join(' ')
  return `<span${cls ? ` class="${cls}"` : ''}>${esc(p.nome)}</span>`
}
/* projetos: lista do projetos.json; atual: projeto da página (ou null na visão geral e no robô). */
function barraTopo(projetos = [], atual, aba, robo, direita = '', est = estadoRobo()) {
  const item = (href, conteudo, ativo) => `<li><a href="${esc(href)}"${ativo ? ' class="atual"' : ''}>${conteudo}</a></li>`
  const geralIcone = '<span class="inicial mini" style="background:var(--marca);color:var(--card)">★</span>'
  const lista = item('/', `${geralIcone}<span>Visão geral</span>`, !atual && aba === 'geral')
    + projetos.map((p) => item(`/p/${p.apelido}`, `${logoHtml(p, 'logo mini')}${nomeAoLado(p)}`, atual?.apelido === p.apelido)).join('')
  const resumo = atual ? `${logoSeletor(atual)}${nomeAoLado(atual)}` : aba === 'robo' ? `${geralIcone}<span>Fila de tarefas</span>` : `${geralIcone}<span>Visão geral</span>`
  const abas = atual
    ? `<a class="btn${aba === 'agora' ? ' atual' : ''}" href="/p/${esc(atual.apelido)}">O que fazer agora</a>`
      + (atual.painelBonito ? `<a class="btn${aba === 'graficos' ? ' atual' : ''}" href="/p/${esc(atual.apelido)}/graficos">Gráficos</a>` : '')
    : `<a class="btn${aba === 'geral' ? ' atual' : ''}" href="/">Todos os projetos</a>`
  const volta = aba === 'robo' ? '/robo' : aba === 'graficos' && atual ? `/p/${atual.apelido}/graficos` : atual ? `/p/${atual.apelido}` : '/'
  const formPausa = (apelido, acao, rotulo, cls) => `<form method="post" action="/acao/gerente"><input type="hidden" name="apelido" value="${esc(apelido)}"><input type="hidden" name="acao" value="${esc(acao)}"><input type="hidden" name="volta" value="${esc(volta)}"><button class="${esc(cls)}">${esc(rotulo)}</button></form>`
  const formFila = (acao, rotulo, cls) => `<form method="post" action="/acao/fila"><input type="hidden" name="acao" value="${esc(acao)}"><input type="hidden" name="volta" value="${esc(volta)}"><button class="${esc(cls)}">${esc(rotulo)}</button></form>`
  return `<nav class="topo">${barraEstadoHtml(est, { pills: `${abas}${botaoRobo(robo, aba === 'robo')}${BOTAO_TEMA}`, formPausa, formFila, hrefVer: '/#esperando', chat: { conversa: atual ? atual.apelido : 'geral', nome: atual ? atual.nome : 'Visão geral', volta } })}</nav>
<div class="linha-topo"><details class="seletor"><summary title="Trocar de projeto">${resumo}</summary><ul>${lista}</ul></details>${direita}</div>`
}

/* ---------------- barra de cima para a página de gráficos (que é do portal do projeto) ---------------- */
/* Põe um prefixo em cada seletor (e troca :root por ele), inclusive dentro de @media. */
export function escoparCss(css, pre) {
  let i = 0, saida = ''
  const bloco = (ini) => { let d = 0, k = ini; for (; k < css.length; k++) { if (css[k] === '{') d++; else if (css[k] === '}' && --d === 0) break } return k }
  while (i < css.length) {
    const a = css.indexOf('{', i)
    if (a < 0) break
    const cab = css.slice(i, a).trim(), fim = bloco(a)
    if (cab.startsWith('@media')) saida += `${cab}{${escoparCss(css.slice(a + 1, fim), pre)}}`
    else if (cab.startsWith('@')) saida += css.slice(i, fim + 1)
    else saida += cab.split(',').map((x) => { x = x.trim(); return x === ':root' ? pre : `${pre} ${x}` }).join(',') + css.slice(a, fim + 1)
    i = fim + 1
  }
  return saida
}
const CSS_BARRA_BASE = `.btn{font:inherit;font-size:12px;font-weight:600;padding:5px 12px;border-radius:99px;border:1px solid var(--bd);background:var(--card);color:var(--tx);cursor:pointer;text-decoration:none;display:inline-block}
a{color:var(--ac)}.chip{display:inline-block;font-size:11px;font-weight:650;padding:2px 8px;border-radius:99px;white-space:nowrap;margin:1px 0}
.ok{background:var(--okbg);color:var(--ok)}.and{background:var(--andbg);color:var(--and)}.pen{background:var(--penbg);color:var(--pen)}.blq{background:var(--blqbg);color:var(--blq)}
.mini.inicial{font-size:12px}summary{cursor:pointer}.marca-topo{display:inline-flex;align-items:center;margin-right:6px}.marca-topo img{height:26px;width:auto;display:block}
.abas{align-items:center}`
/* A barra de cima das outras páginas, pronta para entrar numa página que não é nossa (a do portal do
   projeto): CSS todo com prefixo #painel-barra e "all: revert" nos filhos, para não brigar com o CSS da
   página; as variáveis de cor ficam no próprio elemento. Devolve { estilo, html }; o estilo vai no <head>
   (antes do script de tema, que reescreve as regras de modo escuro) e o html logo depois de <body>. */
export function barraParaPortal(projetos, atual) {
  const pre = '#painel-barra'
  const css = `${pre}{display:block;margin:0 0 14px;font:14px/1.5 Inter,"Segoe UI",system-ui,sans-serif;color:var(--tx);text-align:left}`
    + `${pre} :where(*){all:revert}` + escoparCss(CORES_BARRA() + CSS_BARRA_BASE + CSS_TOPO, pre)
  const est = estadoRobo()
  return { estilo: `<style>${css}</style>`, titulo: tituloAba(est), html: `<div id="painel-barra">${barraTopo(projetos, atual, 'graficos', lerRobo(), '', est)}</div>` }
}
const CORES_BARRA = () => CSS_TEMA.slice(CSS_TEMA.indexOf(':root{'), CSS_TEMA.indexOf('body{font-family'))

/* ---------------- aba "Robô" ---------------- */
/* Botão do topo: leva à aba do robô e já diz se ele está ativo ou pausado. */
function botaoRobo(r, ativo = false) {
  if (!r || r.ausente || r.erro) return ''
  const rodando = r.status?.estado === 'rodando'
  const txt = r.appVivo === false ? 'app desligado' : rodando ? `rodando ${r.status.tarefa || ''}`.trim() : r.ativo ? 'ativa' : 'pausada'
  const cls = r.appVivo === false ? 'blq' : rodando || r.ativo ? 'ok' : 'and'
  return ` <a class="btn${ativo ? ' atual' : ''}" href="/robo" title="Fila de tarefas: ${esc(txt)}">Fila de tarefas</a>`
}

/* A aba mostra o robô lido dos arquivos dele (estado, fila, diário) e, quando o app do robô aceita
   aparecer dentro deste painel (config "painelOrigens" do robô), a tela do próprio app num iframe:
   o controle (ativar/pausar, revisar) fica num lugar só, o app. O painel não controla nada. */
export async function paginaRobo({ projetos = [], origem = '', nonce = '' } = {}) {
  const r = lerRobo()
  const est = estadoRobo()
  const porta = Number(r.porta) || 8770
  const url = `http://127.0.0.1:${porta}/`
  const aceita = (r.painelOrigens || []).includes(origem)
  const app = r.ausente ? `<p class="nota aviso">Não achei os arquivos da fila de tarefas em ${esc(r.pasta)}. Diga onde ele está no bloco <code>"robo"</code> do projetos.json (ou nas variáveis PAINEL_ROBO e PAINEL_ROBO_DADOS).</p>`
    : r.appVivo === false
      ? `<p class="nota aviso"><b>A tela da fila de tarefas está desligada.</b> Para ligar: <code>node robo/robo_app.mjs</code> na pasta do PainelRobô (ou <code>iniciar.vbs</code> no Windows, <code>iniciar.sh</code> no Mac e no Linux) e atualize esta aba.</p>`
      : aceita ? `<iframe src="${esc(url)}" title="Fila de tarefas"></iframe>`
      : `<p class="nota">A tela de controle da fila de tarefas fica no app dela: <a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>. Para ela aparecer aqui dentro, acrescente <code>${esc(origem)}</code> em <code>painelOrigens</code> no <code>${esc(r.config)}</code> e reinicie o app do robô.</p>`
  const geral = `<section id="agora"><h2>Agora</h2>${blocoRoboAgora(r) || '<p class="vazio">Sem estado da fila de tarefas.</p>'}</section>`
  return { porta, html: `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">${ICONE_ABA}
<title>${esc(tituloAba(est))}</title><style>${CSS}${CSS_GASTO}
iframe{display:block;width:100%;height:80vh;border:1px solid var(--bd);border-radius:12px;background:var(--card)}</style>
<script${nonce ? ` nonce="${esc(nonce)}"` : ''}>${SCRIPT_TEMA}</script>
<noscript><meta http-equiv="refresh" content="30"></noscript></head><body>
${barraTopo(projetos, null, 'robo', r, '', est)}
<header><h1>Fila de tarefas</h1><div class="atual">Atualizado em <b>${dataHora(Date.now())}</b></div><a class="btn" href="">Atualizar</a></header>
${geral}
${blocoGastoHtml()}
${secaoFilaRobo(r)}
<section><h2>Tela de controle da fila de tarefas</h2>${app}</section>
<p class="nota" style="text-align:center">Lido dos arquivos de ${esc(r.pasta || '')} (fila, estado e diário), sem rodar nada. Esta página só mostra.</p>
</body></html>` }
}

/* ---------------- visão geral: todos os projetos ---------------- */
async function resumoProjeto(p) {
  if (!existsSync(p.pasta)) return { p, erro: `pasta não encontrada: ${p.pasta}` }
  const ref = await principal(p)
  const [wt, atualBr, ult, prs] = await Promise.all([
    gitLista(['worktree', 'list', '--porcelain'], p.pasta),
    gitLista(['rev-parse', '--abbrev-ref', 'HEAD'], p.pasta),
    ref ? gitLista(['log', '-1', ref, '--format=%ct%x09%h%x09%s'], p.pasta) : Promise.resolve({ ok: false }),
    p.github ? comCache(`prs-geral|${p.github}`, 60_000, () => gh(['pr', 'list', '--state', 'open', '--limit', '50', '--json', 'number,isDraft,mergeable,statusCheckRollup'], p.github, 15000))
      : Promise.resolve(null),
  ])
  if (!wt.ok) return { p, erro: `não é um repositório git: ${(wt.erro || '').split('\n')[0]}` }
  const pastas = wt.saida.split('\n').filter((l) => l.startsWith('worktree ')).length
  let ultimo = null
  if (ult.ok && ult.saida) { const [t, h, ...s] = ult.saida.split('\t'); ultimo = { quando: Number(t) * 1000, hash: h, assunto: s.join('\t') } }
  let pr = null
  if (prs) {
    if (!prs.ok) pr = { erro: (prs.erro || 'gh falhou').split('\n')[0] }
    else try {
      const l = JSON.parse(prs.saida || '[]')
      const ruim = (x) => (x.statusCheckRollup || []).some((c) => (c.conclusion && !['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(c.conclusion)) || ['FAILURE', 'ERROR'].includes(c.state))
      pr = { abertos: l.length, vermelhos: l.filter(ruim).length, conflito: l.filter((x) => x.mergeable === 'CONFLICTING').length }
    } catch (e) { pr = { erro: 'resposta do gh ilegível' } }
  }
  return { p, ref, branch: atualBr.ok ? atualBr.saida : null, pastas, ultimo, pr, fetch: estadoFetch.get(p.pasta) }
}

/* Visão geral: (a) aprovações em "Esperando por você" e (b)/(c) alertas das sessões, no alto, antes dos cartões. */
function secoesAtividadeGeral(a, est = null) {
  const aprov = itensAprovacao(a), alertas = itensAlerta(a)
  const vazio = a.ausente || a.erro ? 'Sem dados de atividade das sessões.' : 'Nenhuma sessão esperando aprovação.'
  return `<section id="esperando"><h2>Esperando por você <span class="n">(${aprov.length})</span></h2><ul>${aprov.join('') || `<li class="vazio">${vazio}</li>`}</ul>
<p class="nota">Aprovações pedidas pelas sessões do Claude (lidas dos ganchos). As decisões de cada projeto ficam na página dele.</p>${est?.total ? `<p class="nota"><b>O número do logo (${est.esperando} suas, ${est.total} no total)</b>: “suas” = ${est.esperandoPartes.controle} item(ns) “Esperando” do controle dos projetos, ${est.esperandoPartes.perguntas} pergunta(s) do gerente de hoje, ${est.esperandoPartes.cartoes} cartão(ões) do chat e ${est.esperandoPartes.aprovacoes} aprovação(ões) das sessões; “no total” soma ${est.esperandoPartes.revisao} tarefa(s) da fila esperando revisão e ${est.esperandoPartes.travadas} travada(s). Os detalhes estão na página de cada projeto e na <a href="/robo">fila de tarefas</a>.</p>` : ''}</section>
${alertas.length ? `<section id="alertas"><h2>Alertas das sessões <span class="n">(${alertas.length})</span></h2><ul>${alertas.join('')}</ul></section>` : ''}`
}

/* Os DADOS da visão geral (sem HTML), para a página atual e para a tela nova (/novo). Os planos vêm do que já está
   guardado em memória (paginaGuardada); o que ainda não está é lido por trás, sem a página esperar. */
export async function dadosGeral() {
  const t0 = Date.now()
  const { lista, recusados, erro } = lerProjetos()
  const robo = lerRobo()
  const est = estadoRobo()
  const atividade = lerAtividade()
  // guardado 20 s (e mostrado enquanto renova por trás até 5 min): a página abre rápido; o git e o gh não rodam a cada abertura
  const resumos = await comCache(`geral|${lista.map((p) => p.apelido + p.pasta).join("|")}`, 20_000, () => Promise.all(lista.map((p) => resumoProjeto(p))), 5 * 60_000)
  for (const r of resumos) if (!r.erro) { r.plano = paginaGuardada(r.p)?.plano || null; if (!r.plano) aquecerPainel(r.p).catch(() => {}) }
  return { t0, lista, recusados, erro, robo, est, atividade, resumos }
}

export async function paginaGeral(opc = {}) {
  const { t0, lista, recusados, erro, robo, est, atividade, resumos } = await dadosGeral()
  const cartao = (r) => {
    const p = r.p
    const chips = []
    if (r.erro) chips.push(['blq', r.erro])
    else {
      chips.push(['pen', `${r.pastas} pasta${r.pastas === 1 ? '' : 's'} de trabalho`])
      if (!p.github) chips.push(['pen', 'sem GitHub no projetos.json'])
      else if (r.pr?.erro) chips.push(['blq', `GitHub: ${r.pr.erro}`])
      else if (r.pr) {
        chips.push([r.pr.abertos ? 'ac' : 'ok', `${r.pr.abertos} PR${r.pr.abertos === 1 ? '' : 's'} aberto${r.pr.abertos === 1 ? '' : 's'}${particular(p) ? ' no repositório público' : ''}`])
        if (r.pr.vermelhos) chips.push(['blq', `${r.pr.vermelhos} com CI vermelho`])
        if (r.pr.conflito) chips.push(['blq', `${r.pr.conflito} em conflito`])
      }
    }
    const f = r.fetch
    const fetchTxt = particular(p) ? TXT_SEM_BUSCA : !f ? 'GitHub ainda não consultado nesta sessão do painel' : f.rodando ? 'baixando novidades do GitHub agora' : f.ok ? `conferido com o GitHub ${haCurto(f.ultimoFim)}` : `git fetch falhou: ${f.erro || '?'}`
    return `<a class="cartao" href="/p/${esc(p.apelido)}"><div class="cab">${logoHtml(p, 'logo grande')}<div><b>${esc(p.nome)}</b><small>${esc(p.pasta)}</small></div></div>
<div class="lin">${chips.map(([c, t]) => `<span class="chip ${c}">${esc(t)}</span>`).join(' ')}</div>
${r.ultimo ? `<div class="lin mut">Último na ${esc(r.ref)}: <code>${esc(r.ultimo.hash)}</code> ${esc(r.ultimo.assunto)} <span class="quando">· ${ha(r.ultimo.quando)}</span></div>` : ''}
${r.branch ? `<div class="lin mut">Pasta principal na branch <code>${esc(r.branch)}</code></div>` : ''}
<div class="lin mut"><small>${esc(fetchTxt)}</small></div></a>`
  }
  const rec = recusados.length ? `<div class="aviso-topo">Projetos fora do seletor por erro no projetos.json: ${recusados.map((x) => `${esc(x.nome)} (${esc(x.motivo)})`).join('; ')}.</div>` : ''
  const resumoRobo = robo.ausente ? '' : `<section id="agora"><h2>Fila de tarefas</h2>${blocoRoboAgora(robo)}
<p class="nota">${robo.erro ? '' : `Fila: ${robo.avaliadas.length} tarefas · ${robo.avaliadas.filter((t) => t.situacao === 'espera_voce').length} esperando você · ${robo.avaliadas.filter((t) => t.situacao === 'travada').length} travadas.`} Detalhes na aba <a href="/robo">Robô</a>.</p></section>`
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">${ICONE_ABA}
<title>${esc(tituloAba(est))}</title>
<style>${CSS}
.cartoes{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px;margin-bottom:14px}
.cartao{display:block;background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:14px 16px;color:var(--tx);text-decoration:none}.cartao:hover{border-color:var(--ac)}
.cartao .cab{display:flex;gap:12px;align-items:center;margin-bottom:8px}.cartao .cab b{font-size:16px;color:var(--marca)}.cartao .cab small{display:block;color:var(--mut);font-size:11px;overflow-wrap:anywhere}
.cartao .lin{margin:4px 0}</style>
<script${opc.nonce ? ` nonce="${esc(opc.nonce)}"` : ''}>${SCRIPT_TEMA}</script>
<noscript><meta http-equiv="refresh" content="60"></noscript></head><body>
${barraTopo(lista, null, 'geral', robo, `<div class="linha-estado"><span>Atualizado às ${horaMin(t0)} · <span id="recarga">atualiza a cada 30 s</span></span><a class="btn" href="">Atualizar</a></div>`, est)}
${erro ? `<div class="aviso-topo">${esc(erro)}</div>` : ''}${rec}
${secoesAtividadeGeral(atividade, est)}
${ordensHtml(null, { classe: 'aviso-topo ordens' })}
<div class="cartoes">${resumos.map(cartao).join('')}</div>
<section id="sessoes">${blocoSessoes(atividade, { titulo: 'h2' })}</section>
${resumoRobo}
<p class="nota" style="text-align:center">Projetos lidos de ${esc(opc.arquivo || 'projetos.json')} (para acrescentar um, copie o bloco “_exemplo” do arquivo para a lista “projetos”). Atividade das sessões lida dos eventos dos ganchos${atividade.pasta ? ` em ${esc(atividade.pasta)}` : ''}. O servidor roda “git fetch origin” a cada 5 min em cada projeto (só baixa), menos nos marcados com “buscarNovidades”: false (pasta particular). Esta página só mostra; não tem botão que execute comando. Montada em ${((Date.now() - t0) / 1000).toFixed(1)} s.</p>
<script${opc.nonce ? ` nonce="${esc(opc.nonce)}"` : ''}>${SCRIPT}</script>
</body></html>`
}

/* ---------------- entrada ---------------- */
/* O que custa caro numa página de projeto (git em cada pasta de trabalho, gh pr list, plano, página de
   gráficos): lido uma vez e guardado (ver PAGINA_MS). Roda dentro de contexto.run do próprio projeto. */
async function lerComandos() {
  const lidoEm = Date.now()
  const [wt, prs, main, plano, implantacao] = await Promise.all([lerWorktrees(), lerPRs(), lerMain(), lerPlano(), lerImplantacao()])
  return { lidoEm, ms: Date.now() - lidoEm, wt, prs, main, plano, implantacao }
}

/* Lê e guarda os comandos de um projeto sem montar a página (o servidor chama depois de cada fetch). */
export async function aquecerPainel(projeto) {
  const ref = await principal(projeto)
  return contexto.run({ ...projeto, ref }, () => comCache(chavePagina(projeto), PAGINA_MS, lerComandos, PAGINA_VELHO))
}

/* projeto: um item de lerProjetos().lista. opc: { nonce, servidor, projetos, forcar }.
   forcar: true joga fora o que estava guardado deste projeto e lê tudo de novo. */
async function lerDadosDoContexto(projeto, geradoEm, leve = false) {
    const { lidoEm, ms: msComandos, wt, prs, main, plano, implantacao } = await comCache(chavePagina(projeto), PAGINA_MS, lerComandos, PAGINA_VELHO)
    // Ao vivo a cada página (com cache curto próprio): testes, bancos e CI em andamento; arquivos locais.
    // leve: a tela nova não mostra pytest, bancos Docker nem CI em andamento; pular o powershell (até 8 s), o docker (6 s) e o gh run list.
    const vazio = { lista: [], pulado: true }
    const [ci, testes, bancos, ciMain] = await Promise.all(leve ? [vazio, vazio, vazio, lerCIMain()] : [lerCIAtivo(), lerTestesLocais(wt.lista), lerBancos(wt.lista), lerCIMain()])
    const controle = await lerControle()
    const roboGeral = lerRobo()   // só arquivos; o selo do topo e as tarefas do robô nas pastas deste projeto
    const robo = roboDoProjeto(roboGeral, wt.lista)
    const sinais = wt.lista.filter((w) => !w.sumiu).map((w) => ({ nome: nomePasta(w.pasta), branch: w.branch, ultimoCommit: w.ultimoCommit?.quando, ...sinalDeVida(w) }))
    const progresso = new Map((controle.trabalhando || []).map((t) => [t.pasta, lerProgresso(t.pasta)]))
    const lig = await lerLigacoes(controle.trabalhando, P().pasta, { git: gitLista }).catch(() => ({ porPasta: new Map(), prsJuntados: new Set() }))
    const atividade = filtrar(lerAtividade(), doProjeto(projeto))
    const dados = { lidoEm, wt, prs, main, plano, controle, implantacao, robo, atividade, vivo: { sinais, testes, bancos, ci, ciMain, progresso, ligacoes: lig.porPasta }, prsJuntadosGit: lig.prsJuntados }
    const visao = { ...montar(dados), roboGeral }
    return { dados, visao, geradoEm, msComandos }
}

/* Os DADOS de um projeto (sem HTML): os mesmos que montam a página atual e a tela nova. Devolve
   { dados, visao, geradoEm, msComandos, ref }. opc.forcar: lê tudo de novo. */
export async function dadosProjeto(projeto, opc = {}) {
  if (opc.forcar) invalidarCache(chavePagina(projeto))
  const ref = await principal(projeto)
  return contexto.run({ ...projeto, ref }, async () => ({ ...(await lerDadosDoContexto(projeto, Date.now(), opc.leve !== false)), ref }))
}

export async function gerarPainel(projeto, opc = {}) {
  if (opc.forcar) invalidarCache(chavePagina(projeto))
  const ref = await principal(projeto)
  return contexto.run({ ...projeto, ref }, async () => {
    const geradoEm = Date.now()
    const { dados, visao, msComandos } = await lerDadosDoContexto(projeto, geradoEm)
    const pagina = html(dados, visao, geradoEm, { ...opc, ms: Date.now() - geradoEm, msComandos })
    return { html: pagina, dados, visao }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const t0 = Date.now()
  const { lista } = lerProjetos()
  const projeto = lista.find((p) => p.apelido === process.argv[2]) || lista[0]
  if (!projeto) { console.error('Nenhum projeto no projetos.json.'); process.exit(1) }
  const { html: h, visao } = await gerarPainel(projeto, { projetos: lista })
  console.log(`gerado em ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  const pasta = join(aqui, 'saida'); mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, `${projeto.apelido}.html`), h)
  console.log(`painel/saida/${projeto.apelido}.html gerado: ${visao.esperando.length} esperando, ${visao.alertas.length} alerta(s), ${visao.andamento.length} pasta(s).`)
}
