# Abrir o painel por uma rede privada (Tailscale)

Por padrão o painel só abre no próprio computador (127.0.0.1). Para abrir de outro aparelho seu (por exemplo o celular), sem abrir nada para a internet, use o Tailscale:

1. Instale o Tailscale no computador do painel e no outro aparelho, na mesma conta.
2. Descubra o endereço do computador do painel no Tailscale (começa com 100.): `tailscale ip -4`.
3. Ligue o painel com essa variável:
   - Linux ou Mac: `PAINEL_TAILSCALE_IP=100.x.y.z node iniciar.mjs`
   - Windows (PowerShell): `$env:PAINEL_TAILSCALE_IP = '100.x.y.z'; node iniciar.mjs`
4. No outro aparelho, abra `http://100.x.y.z:8766/`.

Regras de segurança:
- Só vale IPv4 da faixa do Tailscale (100.64.0.0 a 100.127.255.255). Qualquer outro valor (0.0.0.0, IP público, nome) é ignorado e o painel continua só local.
- O painel confere o cabeçalho Host e a origem dos formulários também para esse endereço; qualquer outro endereço leva 403.
- A tela do robô (porta 8770) continua só local.
- Sem a variável, nada muda.
