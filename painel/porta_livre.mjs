import net from 'node:net'

/** Para os testes: pede ao sistema uma porta livre agora (evita dois testes em paralelo sortearem a mesma). */
export const portaLivre = () => new Promise((ok, erro) => {
  const s = net.createServer()
  s.once('error', erro)
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) })
})
