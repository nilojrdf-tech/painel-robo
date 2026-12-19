import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Andamento } from '../types'

const PANE = 'painel-andamento'
// Arquivo que a sessão atualiza com as tarefas e os percentuais.
// AO INSTALAR: troque PASTA_DO_PROJETO pela pasta do PainelRobô neste computador (barras para a direita: /).
const ARQUIVO = 'PASTA_DO_PROJETO/local/progresso/painel.json'

// Azuis das barras: o brilho alterna nas tarefas em andamento (barra "viva").
const AZUL_FORTE = '#1f6feb'
const AZUL_CLARO = '#58a6ff'
const AZUL_FEITO = '#1f6feb'
const AZUL_OPACO = '#3b5b8a'
const AMBAR = '#d29922'
const TRILHO = '#30363d'

const dados = atom({ plugin: 'painel-andamento', key: 'dados' } as const, null, {
  shape: 'dados-1',
})
const pulso = atom({ plugin: 'painel-andamento', key: 'pulso' } as const, 0, {
  shape: 'pulso-1',
})


// Hora de Brasília (UTC-3) de "referência + minutos", e quanto falta a partir de agora.
function hora(ms: number) {
  const x = new Date(ms - 3 * 3600_000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(x.getUTCDate())}/${p(x.getUTCMonth() + 1)} ${p(x.getUTCHours())}:${p(x.getUTCMinutes())}`
}
function falta(ms: number) {
  const m = Math.round((ms - Date.now()) / 60000)
  if (m <= 0) return 'agora'
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}

async function carregar($: any) {
  try {
    const texto = (await $.fs.read(ARQUIVO)) as string
    const json = JSON.parse(texto.replace(/^\uFEFF/, '')) as Andamento
    await update($, dados, () => json)
  } catch {
    // arquivo ainda não existe ou está sendo gravado: mantém o último
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await carregar($)
    void $.ui.open({ id: PANE, title: 'Andamento — PainelRobô' })
    $.clock.every(5000, () => carregar($))
    $.clock.every(700, () => update($, pulso, n => (n + 1) % 1000))
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const d = await read($, dados)
    const tic = await read($, pulso)
    if (!d || !d.tarefas || d.tarefas.length === 0) {
      return <Text dimColor>Aguardando o arquivo de andamento...</Text>
    }
    const total = Math.round(
      d.tarefas.reduce((s, t) => s + t.percentual, 0) / d.tarefas.length,
    )

    const ehDono = (s?: string) => s === 'dono' || s === 'voce' || (!!d.palavra_dono && s === d.palavra_dono)
    const esperando = d.tarefas.filter(t => t.percentual < 100 && ehDono(t.situacao)).length

    const barra = (p: number, cor: string, altura = 0.5) => (
      <Box backgroundColor={TRILHO} width="100%" height={altura}>
        <Box
          backgroundColor={cor}
          width={`${Math.max(0, Math.min(100, p))}%`}
          height={altura}
        />
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold>Geral: {total}%</Text>
          {barra(total, tic % 2 === 0 ? AZUL_FORTE : AZUL_CLARO, 0.8)}
          <Text dimColor>Atualizado: {d.atualizado}</Text>
          {esperando > 0 && <Text bold color={AMBAR}>⏸ {esperando} esperando você</Text>}
        </Box>
        {d.referencia && d.marcos && d.marcos.length > 0 && (
          <Box flexDirection="column">
            {d.marcos.map(k => {
              const alvo = Date.parse(d.referencia as string) + k.minutos * 60000
              return (
                <Text bold>
                  ⏱ {k.nome}: ~{hora(alvo)} (faltam {falta(alvo)}){k.aviso ? ` · ${k.aviso}` : ''}
                </Text>
              )
            })}
          </Box>
        )}
        {d.tarefas.map(t => {
          // A animação segue o que o serviço está FAZENDO, não o percentual.
          const s0 = t.situacao === 'voce' || (d.palavra_dono && t.situacao === d.palavra_dono) ? 'dono' : t.situacao
          const sit = t.percentual >= 100 ? 'pronto' : (s0 ?? 'esperando')
          const viva = tic % 2 === 0
          const cor =
            sit === 'trabalhando' ? (viva ? AZUL_FORTE : AZUL_CLARO)
            : sit === 'dono' ? AMBAR
            : sit === 'pronto' ? AZUL_FEITO
            : AZUL_OPACO
          const sinal =
            sit === 'trabalhando' ? (viva ? '●' : '○')
            : sit === 'dono' ? '⏸'
            : sit === 'pronto' ? '✔'
            : '·'
          const rotulo =
            sit === 'trabalhando' ? 'TRABALHANDO'
            : sit === 'dono' ? 'PRECISO DE VOCÊ'
            : sit === 'pronto' ? 'PRONTO'
            : 'NA FILA'
          return (
            <Box flexDirection="column">
              <Text>
                {sinal} {t.nome} — {t.percentual}%
              </Text>
              {barra(t.percentual, cor)}
              <Text dimColor>
                {rotulo} · {t.estado}{t.previsao ? ` · ⏱ ${t.previsao}` : ""}
              </Text>
            </Box>
          )
        })}
      </Box>
    )
  })
}
