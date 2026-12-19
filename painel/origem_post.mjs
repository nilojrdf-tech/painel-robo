/**
 * Checagem única dos formulários do painel (POST): só vale clique na própria página do painel.
 * - Origin igual à do painel (127.0.0.1 ou localhost na mesma porta, ou um IP do Tailscale ligado em PAINEL_TAILSCALE_IP) e, se vier, Sec-Fetch-Site "same-origin".
 * - "Origin: null" só é aceito se Sec-Fetch-Site for "same-origin" (navegador que esconde a origem,
 *   por exemplo com uma política de referência mais fechada). Sem Origin válida e sem essa prova: recusa.
 */
export function postDoPainel(headers = {}, porta, extras = []) {
  const origem = headers.origin
  const site = headers['sec-fetch-site']
  if (site && site !== 'same-origin') return false
  if (origem === `http://127.0.0.1:${porta}` || origem === `http://localhost:${porta}`) return true
  if (extras.some((ip) => origem === `http://${ip}:${porta}`)) return true
  return origem === 'null' && site === 'same-origin'
}
