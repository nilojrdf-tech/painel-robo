# PainelRobô

Um conjunto local para quem trabalha com o [Claude Code](https://claude.com/claude-code) em vários projetos
ao mesmo tempo. São três peças num projeto só:

| Peça | Pasta | O que faz |
|---|---|---|
| **Painel** | `painel/` | um seletor com todos os seus projetos; para cada um: o que espera por você, alertas, quem está trabalhando agora, o que está pronto, fases e gráficos. Uma visão geral junta todos |
| **Robô** | `robo/` | toca uma **fila de tarefas**, uma por vez, cada uma num Claude novo (`claude -p`), com escopo, limites e revisão humana. Tem tela própria |
| **Ganchos** | `ganchos/` | registram a atividade das sessões e dos subagentes do Claude Code (início, fim, aprovações pendentes, push, PR e merge) para o painel mostrar |

Node puro, **sem dependências**. Feito e testado no Windows; funciona também no Mac e no Linux
(veja "Ligar"). O plano do projeto está em [PLANO_MESTRE.md](PLANO_MESTRE.md).

## ⚠️ Antes de usar: segurança

**O robô faz o Claude executar comandos no seu computador sozinho**, sem você olhar cada um. Use só em
projetos que você conhece e com uma cópia no git. As travas que existem:

- **Escopo:** cada tarefa diz quais arquivos pode mudar (`Escopo:`). Um gancho barra a edição fora dele na
  hora, e o robô confere o commit no fim.
- **Máximo de arquivos, tempo e turnos** por tarefa (por prioridade). Estourou, a tarefa para com um relatório.
- **Comandos destrutivos barrados** (`guarda_comandos.mjs`): `push --force`, `reset --hard`, `clean -f`,
  `rm -r`, `DROP`... e, no robô, qualquer `git push` e merge de PR.
- **Commit só local:** o robô trabalha numa branch e para. **Nada é enviado sozinho**: push, PR e merge
  são seus. O exemplo de configuração já vem com `"permitirEnvio": false`.
- **Começa pausado:** o `preparar` cria o arquivo `PAUSAR`; o robô só roda depois que você clica em Ativar.
- **O painel só lê:** nunca faz checkout, merge, push, commit nem apaga nada. A única coisa que ele grava
  é o `git fetch` a cada 5 minutos (dá para desligar por projeto).

**Cada pessoa usa a própria conta do Claude.** O PainelRobô não guarda nem repassa credenciais: ele chama
o `claude` que já está instalado e logado na sua máquina, e o custo e os limites são da sua conta.

## Requisitos

- **Node 20** ou mais novo, e **git**.
- **Claude Code** instalado e com login na sua conta (`claude` funcionando no terminal).
- Opcional: **gh** (GitHub CLI) logado, para o painel mostrar PRs e CI. Para o verificador de segredos:
  `npm run baixar-gitleaks` (fica em `local/`, sem Docker), o **gitleaks** instalado ou o **Docker**.

## Instalar

```sh
git clone https://github.com/nilojrdf-tech/painel-robo.git PainelRobo
cd PainelRobo
node ferramentas/preparar.mjs
npm test
```

O `preparar` cria a pasta **`local/`** (fora do git), com cópias dos exemplos, e liga o verificador antes de
cada commit. Ele nunca sobrescreve o que já existe.

No `npm test`, um teste aparece como **pulado** ("gitleaks baixado no projeto acha segredo") até você rodar
`npm run baixar-gitleaks` (veja "Verificador sem Docker"). Os outros precisam passar todos.

## Configurar

Tudo o que é seu fica em `local/` e **nunca vai para o repositório**:

| Em `local/` | Para quê |
|---|---|
| `projetos.json` | os projetos do seletor (o `_leia` dentro dele explica cada campo) |
| `logos/` | os logos dos projetos (PNG, SVG ou JPG; claro e escuro) |
| `robo/config.json` | configuração do robô (`pastaBase` = a pasta que contém os seus projetos) |
| `robo/robo_settings.json` | permissões que o Claude recebe nas tarefas do robô |
| `robo/FILA_ATUAL.md`, `robo/DESCOBERTAS.md`, `robo/estado/`, `robo/diario/` | a fila, as lições aprovadas, o estado e o diário do robô |
| `atividade/` | os eventos gravados pelos ganchos (`eventos.jsonl`) |
| `progresso/` | progresso de cada subagente (uma linha: `etapa 3 de 7 \| o que faz`) |
| `ferramentas/gitleaks/` | o gitleaks baixado por `npm run baixar-gitleaks` (verificador sem Docker) |
| `termos-proibidos.txt` | as palavras que o verificador barra (nomes de clientes, seu usuário...) |
| `ganchos-settings.json` | o bloco de ganchos pronto para o Claude Code, com o caminho desta pasta |

Passos:

1. Em `local/projetos.json`, troque os dois projetos de exemplo pelos seus (`pasta` = caminho absoluto).
   Opcional por projeto: um `CONTROLE.md` (veja `exemplos/CONTROLE.exemplo.md`) e uma página de gráficos
   (veja `exemplos/graficos.exemplo.html`).
2. Em `local/robo/config.json`, ponha em `projetos` cada projeto em que o robô pode trabalhar, com a pasta
   de trabalho (`<projeto>/.trabalho`) e a pasta de progresso (`<projeto>/local/progresso`); veja "O robô e a
   fila". Sem `projetos`, vale o modo antigo: `pastaBase` = a pasta que contém os seus projetos.
3. **Ganchos (opcional):** copie o bloco `"hooks"` de `local/ganchos-settings.json` para o seu
   `~/.claude/settings.json` (no Windows, `%USERPROFILE%\.claude\settings.json`). Guarde antes uma cópia do
   seu settings. Os ganchos nunca gravam conteúdo de arquivo, texto digitado, senha nem comando completo, e
   nunca travam a sessão.

Outros lugares, por variável de ambiente: `PAINEL_PROJETOS`, `PAINEL_PORTA`, `PAINEL_ROBO`,
`PAINEL_ROBO_DADOS`, `PAINEL_ATIVIDADE`, `PAINEL_PROGRESSO`, `ROBO_DADOS`, `ROBO_PORTA`, `ATIVIDADE_DIR`.

## Ligar

Painel em http://127.0.0.1:8765 e robô em http://127.0.0.1:8770 (só escutam no próprio computador).

| Sistema | Ligar agora | Ligar junto com o computador |
|---|---|---|
| **Todos** | `npm start` (os dois juntos; `Ctrl+C` desliga) | — |
| **Windows** | dois cliques em `iniciar.vbs` (sem janela) | `powershell -NoProfile -ExecutionPolicy Bypass -File ferramentas\inicio-windows.ps1` (tarefa agendada que roda logo ao entrar no Windows; `-Remover` desfaz). Um atalho na pasta `shell:startup` também funciona, mas o Windows só o roda depois dos outros programas de inicialização, o que pode levar minutos |
| **Mac** | `sh iniciar.sh` | Ajustes do Sistema → Geral → Itens de Início, ou um LaunchAgent que rode `iniciar.sh` |
| **Linux** | `sh iniciar.sh` | `crontab -e` e a linha `@reboot sh /caminho/do/PainelRobo/iniciar.sh` |

Só um dos dois: `npm run painel` ou `npm run robo`. Portas: `PAINEL_PORTA` e `ROBO_PORTA`.

## Usar

### O painel

- **Visão geral** (`/`): um cartão por projeto, com pendências, PRs, CI e o robô.
- **Projeto** (`/p/<apelido>`): Esperando por você, Alertas, Trabalhando agora (com as sessões e os
  subagentes do Claude), Fila do robô, Em andamento, Pronto e Fases.
- **Gráficos** (`/p/<apelido>/graficos`): a página de gráficos do projeto, se houver.
- **Robô** (`/robo`): o estado do robô e a tela dele.

Mais detalhes em [painel/LEIA-ME.md](painel/LEIA-ME.md).

**Identidade visual:** a marca, as cores, as fontes e as regras de uso estão em
[painel/marca/IDENTIDADE.md](painel/marca/IDENTIDADE.md), com os tokens em `painel/marca/tokens.json`.
- O topo de cada página mostra a marca horizontal (a versão escura no tema escuro).
- Com o robô trabalhando numa tarefa, a marca é a animada; parado ou pausado, a estática. Quem liga
  "reduzir movimento" no computador sempre vê a marca parada.
- As fontes (Inter, Space Grotesk e JetBrains Mono, licença OFL) vêm do próprio painel, sem internet.

### O robô e a fila

A fila fica em `local/robo/FILA_ATUAL.md` (dá para editar pela tela):

```
- [ ] T3 | MEDIA | Area: api | Depende: T2 | Pasta: meu-projeto-tarefa3 | Escopo: src/api/**, tests/** | descrição da tarefa
```

- Estados: `[ ]` pendente · `[~]` commit pronto, esperando revisão · `[!]` travou · `[x]` concluída.
- Prioridade: `CRITICA` > `ALTA` > `MEDIA` > `NORMAL` > `BAIXA`; no empate, vale a ordem da fila.
- `Pasta:` é uma pasta de trabalho (de preferência uma `git worktree`) numa branch própria, fora da main,
  dentro da `pastaBase`.
- **Robô dentro dos projetos (recomendado):** com `projetos` no `config.json` do robô, cada projeto tem a
  sua pasta de trabalho e a sua pasta de progresso:

  ```json
  "projetos": {
    "loja": { "trabalho": "C:/projetos/loja/.trabalho", "progresso": "C:/projetos/loja/local/progresso" }
  }
  ```

  A tarefa diz `Projeto: loja | Pasta: carrinho` e o robô trabalha em `C:/projetos/loja/.trabalho/carrinho`.
  Ele recusa tarefa sem `Projeto:`, projeto que não está na lista, nome de pasta com barra ou `..` e
  atalhos (junção ou link) que apontam para fora do `.trabalho`. O progresso ("etapa N de 3 | ...") vai
  para a pasta `progresso` do projeto, que é a mesma que o painel lê. Sem `projetos`, vale o modo antigo
  (pastas direto na `pastaBase`).
- Opcionais: `Escopo:` (caminhos que podem mudar), `MaxArquivos: N`, `Merge: main`, `Permite: caminho`.

Na tela do robô: **Ativar / Pausar**, criar e reordenar tarefas, ver a prontidão de cada uma, **revisar o
diff** e *devolver com um ajuste*, e aprovar as **lições** que o robô propõe (ficam em quarentena até você
aprovar). Quando o commit de uma tarefa aparece na branch principal, ela é concluída sozinha e libera as
que dependiam dela. Para ver a ordem sem executar nada: `npm run simular`.

Campos do `config.json` do robô: veja `robo/config.mjs` (todos têm padrão). Os principais: `pastaBase`, `projetos`,
`porta`, `tolerancias` (por prioridade: `minutos`, `maxArquivos`, `rodadasVigia`, `maxTurnos`),
`maxAguardandoHumano` (limite de tarefas esperando revisão), `exigencias`, `instrucoesProjeto`,
`permitirEnvio`, `somenteTela` (só mostra, não executa nada) e `detectarMergeMinutos`.

### PainelRobô na nuvem (GitHub Actions) — em construção

Além do PainelRobô local, uma tarefa pode rodar **no próprio GitHub**, sem o seu computador ligado: você abre uma
issue, põe a etiqueta `painelrobo` (Sonnet) ou `painelrobo-opus` (Opus), e o PainelRobô faz a tarefa numa branch
`painelrobo/issue-N` e abre um PR para você revisar. O arquivo é `.github/workflows/painelrobo-nuvem.yml`
(`anthropics/claude-code-action@v1`).

Para ligar (uma vez, pelo dono do repositório):

1. No Claude Code, dentro do repositório: `/install-github-app` (instala o app do Claude no repositório).
2. No terminal: `claude setup-token`. Guarde o resultado como segredo do repositório
   (Settings → Secrets and variables → Actions) com o nome `CLAUDE_CODE_OAUTH_TOKEN`. Ele usa a **sua
   assinatura** do Claude. Se preferir cobrança por uso, crie `ANTHROPIC_API_KEY` e troque a linha de
   autenticação do arquivo. **Nunca** ponha o token num arquivo, numa issue ou num chat.
3. Crie as etiquetas `painelrobo` e `painelrobo-opus` em Issues.
4. Proteja a `main`: PR obrigatório e o check `verificar` verde antes de juntar.

Travas: uma tarefa por vez, 30 minutos no máximo, 40 turnos, só as ferramentas listadas no arquivo (testes,
verificador, git na branch `painelrobo/...` e abrir o PR), nunca envio para a `main`. **Cuidado:** o texto da issue
vira instrução para o Claude. Só quem tem permissão de escrita no repositório consegue ligar o PainelRobô na nuvem, e o
GitHub não entrega o segredo a PRs de forks; mesmo assim, nunca escreva dados de clientes numa issue de
repositório público.

## Desenvolver e enviar com segurança

O repositório é público. O verificador (`ferramentas/verificar.mjs`) roda **antes de cada commit** e **no CI
a cada push e PR**, e barra o commit, dizendo o porquê, quando acha:

- arquivo que é local (qualquer coisa de `local/`, fila, lições, eventos, `projetos.json` de verdade...);
- pasta de usuário (`C:\Users\...`, `/home/...`), CNPJ, CPF ou e-mail;
- qualquer termo do seu `local/termos-proibidos.txt` (no CI: o segredo `TERMOS_PROIBIDOS` do repositório);
- segredos, pelo **gitleaks** (programa instalado ou a imagem Docker `zricethezav/gitleaks`).

### Verificador sem Docker (gitleaks local)

Com o Docker desligado, o verificador não tem como rodar a imagem do gitleaks. Para não depender dele,
baixe o gitleaks uma vez para dentro do projeto:

```sh
npm run baixar-gitleaks
```

- Ele baixa uma versão fixa do GitHub oficial do gitleaks, confere a soma SHA-256 e grava em
  `local/ferramentas/gitleaks/`, que fica fora do git. Não instala nada no sistema e não mexe no PATH.
- Ordem que o verificador usa: o gitleaks de `local/ferramentas/gitleaks/`, depois o `gitleaks` do PATH e,
  por último, o Docker.
- Sem nenhum dos três, ele **não** acusa segredo por engano: barra com "gitleaks indisponível" e diz como
  resolver. Para seguir assim mesmo, uma vez: `VERIFICAR_SEM_GITLEAKS=1 git commit ...`.
- Numa pasta de trabalho (`.trabalho/<tarefa>`, uma git worktree), os termos proibidos e o gitleaks vêm
  do `local/` da pasta principal.

### Passo a passo: fazer uma mudança e enviar (git push)

Tudo acontece dentro da pasta do projeto. A mudança é feita numa pasta de trabalho em `.trabalho/`, e a
pasta principal fica limpa e em uso pelo painel e pelo robô.

1. **Uma vez só, na pasta do projeto:** ligue o gancho do verificador (o `npm run preparar` já faz isso)
   e, se não usa Docker, baixe o gitleaks:

   ```sh
   git config core.hooksPath .githooks
   npm run baixar-gitleaks
   ```

2. **Crie a pasta de trabalho da mudança**, com uma branch nova a partir da main do GitHub:

   ```sh
   git fetch origin
   git worktree add .trabalho/minha-mudanca -b minha-mudanca origin/main
   cd .trabalho/minha-mudanca
   ```

3. **Edite** os arquivos nessa pasta.
4. **Rode os testes:** `npm test`. Tudo precisa passar.
5. **Faça o commit.** O verificador roda sozinho aqui e, se achar dado pessoal ou segredo, barra o commit e diz
   o arquivo e o motivo. Nesse caso, tire o dado e repita o commit; nunca use `--no-verify`.

   ```sh
   git add -A
   git commit -m "o que mudou"
   ```

6. **Envie e abra o PR:**

   ```sh
   git push -u origin minha-mudanca
   ```

   Abra o PR no GitHub. O CI roda o verificador (com o histórico inteiro), o gitleaks e os testes.
   Só junte com tudo verde.
7. **Depois que entrar na main**, atualize a pasta principal e apague a pasta de trabalho:

   ```sh
   cd ../..
   git pull --ff-only
   git worktree remove .trabalho/minha-mudanca
   git branch -d minha-mudanca
   ```

8. Se a mudança for no painel ou no robô, religue o que mudou para valer (veja "Ligar").

Para conferir tudo, inclusive o histórico: `npm run verificar`.

### Como conferir que o verificador barra dado pessoal

Numa pasta de trabalho, crie um arquivo de teste com dados **inventados**: um CPF
(11 números com pontos e traço), um e-mail qualquer de um provedor que não existe e um caminho `C:\Users\<alguém>\...`.
Depois faça `git add` e `git commit`. O resultado esperado é:

```
VERIFICADOR: commit barrado (3 problema(s)):
  - teste-dado-pessoal.txt: pasta de usuário do Windows (C:\U…)
  - teste-dado-pessoal.txt: CPF (123.…)
  - teste-dado-pessoal.txt: e-mail (fula…)
```

O commit não acontece. A mensagem mostra só o começo do dado, para não espalhá-lo de novo. No fim, apague
o arquivo: `git reset teste-dado-pessoal.txt` e depois apague o arquivo.

## Testes

`npm test` roda os testes do robô (repositórios git temporários, portas livres e um Claude falso: não gasta
cota nem mexe nos seus projetos), do painel e dos ganchos.

## Inspirações

Ideias estudadas (só a leitura do código; a implementação aqui é própria):

- o laço "Ralph" (um agente novo por tarefa, com o estado no disco): [frankbria/ralph-claude-code](https://github.com/frankbria/ralph-claude-code) e [snarktank/ralph](https://github.com/snarktank/ralph);
- a captura de lições com `LEARNED:`: [AvivK5498/The-Claude-Protocol](https://github.com/AvivK5498/The-Claude-Protocol);
- gestão de projetos: tolerâncias e relatório de exceção (PRINCE2), limite de WIP (Kanban/TOC),
  prontidão antes de executar (Last Planner) e precedência (PERT/CPM).

## Licença

[MIT](LICENSE).
