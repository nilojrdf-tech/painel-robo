import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Andamento } from '../types'

const PANE = 'painel-andamento'
// AO INSTALAR: troque PASTA_DO_PROJETO pela pasta do PainelRobô neste computador (barras para a direita: /).
const ARQUIVO = 'PASTA_DO_PROJETO/local/progresso/painel.json'

const AZUL_FORTE = '#1f6feb'
const AZUL_CLARO = '#58a6ff'
const AZUL_OPACO = '#3b5b8a'
const LARANJA = '#d29922'
const TRILHO = '#30363d'

const dados = atom({ plugin: 'painel-andamento', key: 'dados' } as const, null, {
  shape: 'dados-1',
})
const pulso = atom({ plugin: 'painel-andamento', key: 'pulso' } as const, 0, {
  shape: 'pulso-1',
})

// Hora de Brasília (UTC-3) e quanto falta a partir de agora.
function hora(ms: number) {
  const x = new Date(ms - 3 * 3600_000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(x.getUTCHours())}:${p(x.getUTCMinutes())}`
}
function dia(ms: number) {
  const x = new Date(ms - 3 * 3600_000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(x.getUTCDate())}/${p(x.getUTCMonth() + 1)}`
}
// Uma linha por tarefa: texto longo fica no painel.json.
const corta = (t: string, n = 58) => (t.length > n ? t.slice(0, n - 1) + '…' : t)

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
    const viva = tic % 2 === 0
    // O geral vem do gerador (conta o que já terminou); se faltar, média das tarefas visíveis.
    const total = typeof d.geral === 'number'
      ? Math.round(d.geral)
      : Math.round(d.tarefas.reduce((s, t) => s + t.percentual, 0) / d.tarefas.length)
    const sit = (t: any) =>
      t.percentual >= 100
        ? 'pronto'
        : t.situacao === 'dono' || t.situacao === 'voce' || (!!d.palavra_dono && t.situacao === d.palavra_dono)
          ? 'dono'
          : (t.situacao ?? 'fila')
    const dono = d.tarefas.filter(t => sit(t) === 'dono')
    const confs = dono.filter(t => /^Conferir/i.test(t.nome.replace(/^\d+\.\s*/, '')))
    const decisoes = dono.filter(t => !confs.includes(t))
    const andando = d.tarefas.filter(t => sit(t) === 'trabalhando')
    const fila = d.tarefas.filter(t => sit(t) === 'fila')
    const proximas = fila.slice(0, 3)
    const resto = fila.length - proximas.length

    const barra = (p: number, cor: string, altura = 0.5) => (
      <Box backgroundColor={TRILHO} width="100%" height={altura}>
        <Box
          backgroundColor={cor}
          width={`${Math.max(0, Math.min(100, p))}%`}
          height={altura}
        />
      </Box>
    )

    const marcos = [...(d.marcos ?? [])].sort((a, b) => a.minutos - b.minutos).map(k => ({
      nome: k.nome,
      aviso: k.aviso,
      alvo: Date.parse(d.referencia as string) + k.minutos * 60000,
    }))
    const final = marcos.length > 0 ? marcos[marcos.length - 1] : null
    const outros = marcos.slice(0, -1)

    return (
      <Box flexDirection="column" gap={1}>
        {final && (
          <Box flexDirection="column">
            <Text bold>
              ⏱ TERMINA POR VOLTA DE {hora(final.alvo)} ({dia(final.alvo)}) —
              faltam {falta(final.alvo)}
            </Text>
            <Text dimColor>{corta(final.nome, 70)}</Text>
            {outros.map(k => (
              <Text>
                · {corta(k.nome, 40)}: ~{hora(k.alvo)} (faltam {falta(k.alvo)})
              </Text>
            ))}
            {(final.aviso || d.aviso) && <Text dimColor>{final.aviso || d.aviso}</Text>}
          </Box>
        )}

        <Box flexDirection="column">
          <Text bold>
            Geral {total}% · {dono.length} esperando você · {andando.length}{' '}
            trabalhando · {fila.length} na fila
          </Text>
          {barra(total, viva ? AZUL_FORTE : AZUL_CLARO, 0.8)}
          <Text dimColor>Atualizado: {d.atualizado}</Text>
        </Box>

        {dono.length > 0 && (
          <Box flexDirection="column">
            <Text bold color={LARANJA}>
              ⏸ PRECISO DE VOCÊ ({dono.length})
            </Text>
            {decisoes.map(t => (
              <Text>⏸ {corta(t.nome)}</Text>
            ))}
            {confs.length > 0 && (
              <Text>⏸ {confs.length} {confs.length === 1 ? 'conferência pronta' : 'conferências prontas'}</Text>
            )}
          </Box>
        )}

        {andando.length > 0 && (
          <Box flexDirection="column" gap={1}>
            <Text bold>{viva ? '●' : '○'} TRABALHANDO AGORA ({andando.length})</Text>
            {andando.map(t => (
              <Box flexDirection="column">
                <Text>
                  {corta(t.nome)} — {t.percentual}%
                  {t.previsao ? ` · ⏱ ${t.previsao}` : ''}
                </Text>
                {barra(t.percentual, viva ? AZUL_FORTE : AZUL_CLARO)}
                <Text dimColor>{corta(t.estado ?? '', 70)}</Text>
              </Box>
            ))}
          </Box>
        )}

        {proximas.length > 0 && (
          <Box flexDirection="column">
            <Text bold>PRÓXIMAS</Text>
            {proximas.map(t => (
              <Text>
                · {corta(t.nome)}
                {t.previsao ? ` — ${t.previsao}` : ''}
              </Text>
            ))}
            {resto > 0 && <Text dimColor>+ {resto} na fila</Text>}
          </Box>
        )}
      </Box>
    )
  })
}
