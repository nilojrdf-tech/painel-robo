/* CI do último commit da main: resumo puro das execuções (gh run list --commit <sha>).
   Cada item: { name, status, conclusion, url } (status/conclusion do GitHub, maiúsculas ou minúsculas).
   Devolve { estado: 'sem' | 'rodando' | 'verde' | 'vermelho', url, falhou: [nomes], total }.
   Outro módulo (o vigia) pode usar a mesma função para comparar com o que o painel mostra. */
const BOM = ['success', 'skipped', 'neutral']
const FIM_RUIM = ['failure', 'timed_out', 'cancelled', 'startup_failure', 'action_required', 'stale', 'error']

export function resumoCI(checks) {
  const lista = (Array.isArray(checks) ? checks : []).filter((c) => c && typeof c === 'object')
    .map((c) => ({ ...c, status: String(c.status || '').toLowerCase(), conclusion: String(c.conclusion || '').toLowerCase() }))
    // Ignoradas (skipped) e neutras não contam.
    .filter((c) => !(c.status === 'completed' && ['skipped', 'neutral'].includes(c.conclusion)))
  if (!lista.length) return { estado: 'sem', url: null, falhou: [], total: 0 }
  const ruins = lista.filter((c) => c.status === 'completed' && !BOM.includes(c.conclusion) && (FIM_RUIM.includes(c.conclusion) || c.conclusion))
  const andando = lista.filter((c) => c.status !== 'completed')
  const url = (x) => (x && typeof x.url === 'string' && /^https:\/\//.test(x.url) ? x.url : null)
  if (ruins.length) return { estado: 'vermelho', url: url(ruins[0]) || url(lista[0]), falhou: ruins.map((c) => c.name).filter(Boolean), total: lista.length }
  if (andando.length) return { estado: 'rodando', url: url(andando[0]) || url(lista[0]), falhou: [], total: lista.length }
  return { estado: 'verde', url: url(lista[0]), falhou: [], total: lista.length }
}

/* Selo (classe, texto) usado nas duas telas. */
export const ROTULO_CI = { verde: ['ok', 'verde'], vermelho: ['al', 'vermelho'], rodando: ['am', 'rodando'], sem: ['mut', 'não rodou'] }
