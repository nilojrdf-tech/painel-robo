# Abrir o painel de outro aparelho (rede privada do Tailscale), com senha

Por padrão o painel só abre no próprio computador (127.0.0.1) e **sem senha**: nada muda para quem usa só ali.
Para abrir de outro aparelho seu (por exemplo o celular), sem abrir nada para a internet, use o Tailscale **e a senha de acesso remoto**.

## Como ligar

1. Instale o Tailscale no computador do painel e no outro aparelho, na mesma conta.
2. Descubra o endereço do computador do painel no Tailscale (começa com 100.): `tailscale ip -4`.
3. Ligue o painel com essa variável:
   - Linux ou Mac: `PAINEL_TAILSCALE_IP=100.x.y.z node iniciar.mjs`
   - Windows (PowerShell): `$env:PAINEL_TAILSCALE_IP = '100.x.y.z'; node iniciar.mjs`
4. Na primeira vez o painel **cria uma senha aleatória** em `local/painel/senha-rede.txt` (fora do git) e avisa no terminal onde ela está. Abra esse arquivo no computador do painel e copie a senha.
   - Prefere escolher a sua? Defina `PAINEL_SENHA_REDE` (mínimo 12 caracteres). A variável vale mais que o arquivo.
   - A pasta da senha pode ser trocada com `PAINEL_ACESSO`.
5. No outro aparelho, abra `http://100.x.y.z:8766/`. A página **Entrar** pede a senha uma vez; depois o navegador guarda uma sessão de 12 horas. Para sair: `/sair`.

Trocar a senha (apague `senha-rede.txt` e reinicie, ou mude `PAINEL_SENHA_REDE`) encerra todas as sessões abertas.

## O que a senha protege

- **Tudo** que entra pelo endereço da rede privada exige a senha: as telas, os dados (`/api/...`, `/chat/...json`) e todas as ações (pausar a fila, gerente, chat, propostas, ganchos, cartões). Só o manifesto e os ícones do app instalável ficam abertos (são arquivos fixos, sem dados).
- Scripts podem mandar `Authorization: Bearer <senha>` em cada pedido.
- Senha errada 5 vezes bloqueia aquela origem por 15 minutos (vale também para o Bearer).
- Sem senha válida (por exemplo, menos de 12 caracteres) o endereço da rede privada **não abre** (falha fechada); o uso local continua.
- Pedido que chegue ao 127.0.0.1 trazendo cabeçalho de intermediário (`X-Forwarded-For`, `Forwarded`, `Tailscale-User-Login`...) é tratado como de fora e também exige a senha.
- **Nunca encaminhe a porta 8766 por um repassador de TCP** (`ssh -L`, `netsh portproxy`, `tailscale serve --tcp`): esse tipo de repasse chega ao painel como se fosse local, sem cabeçalho, e **não** pede senha. O jeito suportado é só o `PAINEL_TAILSCALE_IP` acima.
- Estar na rede privada, ter o `Host` certo ou a `Origin` certa **não** identifica ninguém. Esses testes continuam existindo só como proteção contra páginas de outros sites; quem manda é a senha. Os formulários continuam exigindo a `Origin` do próprio painel.

## O que funciona de outro aparelho

| Ação | De outro aparelho |
| --- | --- |
| Ver telas, andamento, fila, atividade | sim |
| Pausar e ligar a fila do robô | sim (botão do painel) |
| Pausar e ligar o gerente de um projeto | sim |
| Pôr na fila ou "Agora não" numa proposta do gerente | sim (botão do painel; o gerente segue as regras dele) |
| Chat_IA, marcar aviso como resolvido, ligar ganchos, cartões | sim |
| Nova tarefa e aprovar lições | **não**: só na tela do robô, no computador do painel |

A tela do robô (porta 8770) tem a própria senha de sessão e **continua só local**: nunca é aberta para a rede. Por isso, de outro aparelho os botões dela ficam ocultos e a tela explica "só no computador do painel".

## Modo "somente tela" do robô

Se o `config.json` do robô tem `"somenteTela": true` (ou está quebrado), o robô não aceita comandos. O painel respeita isso: o botão de pausar/ligar a fila e os botões das propostas ficam trocados pelo aviso "indisponível", e o servidor recusa (409) mesmo se a rota for chamada direto.

## Limites

- O cookie não é `Secure`, porque o endereço da rede privada é `http` (o Tailscale já cifra o caminho). Não use o painel por redes que não sejam a sua rede privada.
- O cookie vale para todas as portas do mesmo endereço da rede privada (cookies não separam portas). Não rode outro serviço HTTP de terceiros nesse endereço.
- Prefira a senha gerada pelo painel: ela é aleatória. Uma senha escolhida à mão deve ser longa; o cookie é derivado dela com scrypt, mas senha fraca continua fraca.
- `/sair` apaga o cookie do aparelho, mas não invalida a sessão no servidor (cookie copiado vale até vencer ou até trocar a senha).
- A senha vale para quem a tiver: trate o arquivo `senha-rede.txt` como segredo.
