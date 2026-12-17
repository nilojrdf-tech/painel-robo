# Painel Robô

Um robô que toca uma **fila de tarefas de software** com o [Claude Code](https://claude.com/claude-code),
**uma tarefa por vez**, cada uma num Claude novo (`claude -p`), e confere no git o que foi entregue.
Vem com uma **tela de controle local** (http://127.0.0.1:8770) para ligar e pausar, montar a fila,
revisar o diff e aprovar as lições que o robô aprende sobre o projeto.

Node puro, **sem dependências**. Feito e testado no Windows; o núcleo (fila, escopo e memória) é
multiplataforma.

> O robô **nunca** faz `git push` nem merge sozinho. Ele trabalha numa branch, faz commit e para: quem
> revisa e envia é você, pela tela ou por fora.

## O que ele faz

- **Fila com precedência e área** (estilo PERT/CPM): só roda uma tarefa cujas dependências estão
  concluídas e cuja área não está presa por outra tarefa esperando revisão ou travada.
- **Um Claude novo por tarefa**, com o prompt montado a partir da fila: objetivo, escopo, ajustes
  pedidos na revisão e as lições aprovadas do projeto.
- **Ganchos de segurança** passados ao Claude:
  - `guarda_comandos.mjs` barra comandos destrutivos (`push --force`, `reset --hard`, `clean -f`,
    `rm -r`, `DROP`...); no robô, barra também `git push`, merge de PR e edição fora do `Escopo`.
  - `vigia_stop.mjs` não deixa o Claude encerrar com teste falhando (para suítes `pytest`).
- **Gestão por exceção**: tolerâncias por prioridade (tempo, arquivos alterados, rodadas do vigia e
  turnos). Estourou, a tarefa vira `[!]` com um relatório de exceção. Nada é desfeito: a pasta fica
  como estava, para você inspecionar.
- **Limite de WIP**: com N tarefas esperando revisão, o robô não abre frente nova.
- **Prontidão antes de gastar cota**: pasta numa branch e limpa, exigências presentes, sem conflito
  previsto com a main (`git merge-tree`), `claude --version` respondendo.
- **Memória do projeto**: o Claude pode propor até 2 lições por tarefa (`APRENDIZADO: ...`). Elas ficam
  em quarentena até você aprovar na tela. Texto com cara de senha ou token é recusado.
- **Detecção de merge**: quando o commit de uma tarefa aparece na branch principal, ela vira `[x]`
  sozinha e libera as tarefas que dependiam dela.

## Instalar

Precisa de **Node 20+**, **git** e do **Claude Code** instalado e com login (`claude` no terminal).
O `gh` (GitHub CLI) é opcional: só serve para achar o PR no envio pela tela.

```powershell
git clone https://github.com/<dono>/painel-robo.git
cd painel-robo
npm test          # roda os testes do robô (não chama o Claude de verdade)
```

## Código e dados

O repositório tem só o **código**. Os **dados** de quem usa ficam numa pasta à parte:

- a da variável de ambiente `ROBO_DADOS`, se existir;
- senão, `dados/` dentro da pasta do robô (está no `.gitignore`).

| Na pasta de dados | Para quê |
|---|---|
| `config.json` | sua configuração (copie de `config.exemplo.json`) |
| `robo_settings.json` | permissões que o Claude recebe (copie de `robo_settings.exemplo.json`); sem ele, vale o exemplo |
| `FILA_ATUAL.md` | a fila |
| `DESCOBERTAS.md` | as lições aprovadas |
| `PAUSAR` | se existir, o robô não começa tarefa nova |
| `estado/` | estado ao vivo, log das execuções, lições em quarentena e o settings efetivo passado ao Claude |
| `diario/` | um JSON por tarefa executada |

Os ganchos de segurança são sempre os deste código: o robô monta o settings efetivo na hora,
juntando as suas permissões com os ganchos, que apontam para onde o código estiver.

## Configurar

```powershell
mkdir dados
copy config.exemplo.json dados\config.json
copy robo_settings.exemplo.json dados\robo_settings.json
```

Campos principais do `config.json` (todos opcionais; os padrões estão em `config.mjs`):

| Campo | Padrão | Para quê |
|---|---|---|
| `pastaBase` | `"../.."` | pasta que contém as pastas citadas em `Pasta:` na fila (relativa à pasta de dados, ou absoluta) |
| `porta` | `8770` | porta da tela (só escuta em 127.0.0.1) |
| `intervaloSegundos` | `60` | de quanto em quanto tempo o modo automático olha a fila |
| `instrucoesProjeto` | — | linhas acrescentadas ao prompt (como rodar os testes do projeto etc.) |
| `exigencias` | `[]` | caminhos que precisam existir antes de rodar (ex.: o Python da venv) |
| `tolerancias` | por prioridade | `minutos`, `maxArquivos`, `rodadasVigia`, `maxTurnos` |
| `maxAguardandoHumano` | `3` | limite de WIP (0 = sem limite) |
| `permitirEnvio` | `true` | `false`: o robô só faz commit local; a tela não envia (a revisão é de outra pessoa) |
| `somenteTela` | `false` | `true`: só mostra a tela; não dispara o Claude, não faz `git fetch` e recusa os comandos (para olhar uma cópia dos dados sem competir com o robô de verdade) |
| `detectarMergeMinutos` | `5` | de quanto em quanto tempo procura o merge das tarefas em revisão (0 = não procura) |
| `branchPrincipal` | `"origin/main"` | para prever conflito e detectar merge |
| `painelOrigens` | `[]` | páginas que podem mostrar a tela dentro de um iframe |

## Usar

```powershell
node robo_app.mjs                        # liga a tela e o modo automático: http://127.0.0.1:8770
node empurrar_claude.mjs --simular       # mostra a ordem da fila sem executar nada
node empurrar_claude.mjs                 # roda a fila uma vez, sem a tela
```

No Windows, `iniciar_robo.vbs` liga a tela em segundo plano, sem janela. Para ligar sozinho no
logon, crie um atalho para ele em `shell:startup`.

### A fila (`FILA_ATUAL.md`)

```
- [ ] T3 | MEDIA | Area: api | Depende: T2 | Pasta: meu-projeto-tarefa3 | Escopo: src/api/**, tests/** | descrição da tarefa
```

- Estados: `[ ]` pendente · `[~]` commit pronto, esperando revisão · `[!]` travou · `[x]` concluída.
- Prioridade: `CRITICA` > `ALTA` > `MEDIA` > `NORMAL` > `BAIXA`; no empate, vale a ordem da fila.
- `Pasta:` é uma pasta de trabalho (de preferência uma `git worktree`) numa branch própria, fora da main.
- Campos opcionais:
  - `Escopo:`: só pode alterar esses caminhos (`**` = qualquer subpasta, `*` = parte do nome,
    `pasta/` = a pasta inteira). O guarda barra a edição fora dele na hora, e o robô confere o commit.
  - `MaxArquivos: N`: muda o teto de arquivos só desta tarefa.
  - `Merge: main`: a tarefa é trazer a main; o que veio dela não conta para escopo nem para o teto.
  - `Permite: caminho`: exceção à regra de não mexer em `docs/`.

### A tela

- **Ativar / Pausar** (cria ou apaga o `PAUSAR`).
- **Fila**: criar tarefa, reordenar, *Tentar de novo* (`[!]` → `[ ]`) e *Liberar* (`[~]` → `[x]`, só
  depois do envio ou com o commit já na branch principal). Cada tarefa mostra a prontidão e o motivo
  do estado.
- **Revisão** de cada tarefa `[~]`: o diff colorido, a resposta final do Claude e duas saídas:
  - *Devolver ao robô* com um ajuste escrito: o próximo Claude recebe o ajuste e parte do commit que já existe;
  - *Aprovar e enviar* (se `permitirEnvio`): `git push` da mesma branch, nunca forçado, nunca da main.
- **Memória**: aprovar (com edição), descartar ou remover lições, e escrever uma à mão.
- **Atividade e log**: diários, atuações do vigia e a saída das execuções.

A tela só escuta em `127.0.0.1`, confere `Host` e `Origin`, exige um token em toda ação e usa CSP com nonce.

## Testes

```powershell
npm test
```

São 6 suítes em `testes/` (123 verificações). Usam repositórios git temporários, portas livres e um Claude falso
(`testes/claude_falso.mjs`), então não gastam cota nem mexem nos seus projetos.

## Inspirações

Ideias estudadas (só a leitura do código; a implementação aqui é própria):

- o laço "Ralph" (um agente novo por tarefa, com o estado no disco): [frankbria/ralph-claude-code](https://github.com/frankbria/ralph-claude-code) e [snarktank/ralph](https://github.com/snarktank/ralph);
- a captura de lições com `LEARNED:`: [AvivK5498/The-Claude-Protocol](https://github.com/AvivK5498/The-Claude-Protocol);
- gestão de projetos: tolerâncias e relatório de exceção (PRINCE2), limite de WIP (Kanban/TOC),
  prontidão antes de executar (Last Planner) e precedência (PERT/CPM).

## Licença

[MIT](LICENSE).
