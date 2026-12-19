/**
 * Endereços extras em que o painel também escuta, além do 127.0.0.1: só da rede privada do Tailscale.
 * Ligado por PAINEL_TAILSCALE_IP (um ou mais, separados por vírgula). Sem isso, nada muda.
 * Só valem IPv4 da faixa do Tailscale (100.64.0.0 a 100.127.255.255). Qualquer outro valor
 * (0.0.0.0, IP público, nome) é ignorado: o painel nunca abre para a internet.
 */
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

export function ipTailscale(valor) {
  const m = IPV4.exec(String(valor || '').trim())
  if (!m) return null
  const [a, b, c, d] = m.slice(1).map(Number)
  if ([a, b, c, d].some((n) => n > 255)) return null
  if (a !== 100 || b < 64 || b > 127) return null
  return `${a}.${b}.${c}.${d}`
}

export function enderecosExtras(texto) {
  const vistos = new Set()
  for (const parte of String(texto || '').split(',')) {
    const ip = ipTailscale(parte)
    if (ip) vistos.add(ip)
  }
  return [...vistos]
}

/** O cabeçalho Host vale se for o 127.0.0.1 ou localhost da porta, ou um dos IPs extras da mesma porta. */
export function hostPermitido(host, porta, extras = []) {
  if (host === `127.0.0.1:${porta}` || host === `localhost:${porta}`) return true
  return extras.some((ip) => host === `${ip}:${porta}`)
}
