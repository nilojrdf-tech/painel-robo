// Porta TCP livre em 127.0.0.1, escolhida pelo sistema: os testes não colidem com nada que já esteja rodando.
import net from "node:net";
export const portaLivre = () => new Promise((ok, erro) => {
  const s = net.createServer().once("error", erro).listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); });
});
