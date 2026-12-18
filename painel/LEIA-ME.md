# Painel do PainelRobô: todos os seus projetos numa tela

O painel é a parte do PainelRobô que você **vê**: uma tela no navegador, no seu próprio computador, com todos
os projetos listados no `projetos.json` (fora do git; por padrão `local/projetos.json`, na raiz do PainelRobô).
As páginas se atualizam sozinhas. **O painel só lê:** não tem nenhum botão que mude um projeto.

## As páginas

| Endereço | O que mostra |
|---|---|
| **`/`** — visão geral | um cartão por projeto (logo, pastas de trabalho, PRs abertos, CI vermelho, último commit da main, quando foi conferido com o GitHub) e o estado da fila de tarefas |
| **`/p/<apelido>`** — o que fazer agora | tudo de um projeto (veja [O que aparece na página de um projeto](#o-que-aparece-na-página-de-um-projeto)) |
| **`/p/<apelido>/graficos`** — gráficos | a página do campo `graficos`, montada a partir da `origin/main` ([exemplo](../exemplos/graficos.exemplo.html)); só para projetos que têm essa página. `/graficos` leva aos gráficos do primeiro projeto que tiver |
| **`/robo`** — fila de tarefas | estado, fila e diário da fila de tarefas, lidos dos arquivos dela |

No alto de toda página há a barra única: a marca do PainelRobô, o **seletor de projeto** (com os logos, claro e
escuro), os botões e a linha de atualização. O **modo simples** (padrão) mostra tudo em português comum; o
botão **Detalhes técnicos** mostra os nomes de branch, comandos e números.

## Ligar e desligar

O jeito mais simples é o `npm start` na raiz (liga o painel e a fila de tarefas). Só o painel, num terminal
(PowerShell), na pasta do PainelRobô:

```powershell
node painel/painel-servidor.mjs
```

Para desligar, `Ctrl+C`. Em segundo plano:

```powershell
# ligar
Start-Process node -ArgumentList 'painel/painel-servidor.mjs' -WindowStyle Hidden
# desligar (o processo que escuta na porta)
Stop-Process -Id (Get-NetTCPConnection -LocalPort 8766 -State Listen).OwningProcess
```

Precisa do Node 20 ou mais novo, do `git` e, para PRs e CI, do `gh` já logado. Docker é opcional.

**Porta:** padrão 8766. Muda pelo bloco `"painel": { "porta": … }` do `projetos.json` ou pela variável
`PAINEL_PORTA` (que manda mais).

**Outros lugares, por variável de ambiente:** `PAINEL_PROJETOS` (o projetos.json), `PAINEL_ROBO` e
`PAINEL_ROBO_DADOS` (a fila de tarefas), `PAINEL_PROGRESSO` (a pasta dos arquivos de progresso),
`PAINEL_ATIVIDADE` (a pasta dos eventos das sessões) e `PAINEL_PARALELO` (quantos comandos de leitura ao mesmo
tempo; padrão 8).

## Acrescentar um projeto

Abra o `local/projetos.json`, copie um bloco da lista `"projetos"`, troque os valores e salve. O painel lê o
arquivo de novo a cada página: não precisa reiniciar. O `_leia` do próprio arquivo explica cada campo.

- O logo vai para a pasta `logos/` ao lado do projetos.json (PNG, SVG ou JPG); `logoEscuro` é a versão para
  o tema escuro. Sem logo, aparece a inicial na `cor` escolhida.
- Projeto com campo inválido (apelido repetido, logo que não existe, `github` fora do formato
  `dono/repositorio`) não entra no seletor, e a visão geral diz por quê.

### Pasta particular (`"buscarNovidades": false`)

Campo opcional de cada projeto; o padrão é `true`. Com `false`, a pasta local é tratada como **particular**
(por exemplo, uma versão com dados pessoais que nunca vai para o GitHub):

- o servidor **não roda `git fetch`** nela (nem no laço de 5 minutos); a tela mostra "pasta particular: sem
  busca de novidades (por decisão do dono)";
- se o projeto tiver `github` (por exemplo, uma cópia pública e limpa), a página mostra os PRs e o CI **desse
  repositório público**, só com `gh ... -R dono/repositorio` (leitura), e avisa que a pasta local não é
  comparada com ele: não liga branch local a PR pelo nome, não calcula "já na main" com a pasta local e não
  pede envio. O conflito com a main que aparece é o calculado pelo GitHub.

Qualquer valor que não seja `true` ou `false` tira o projeto do seletor, com o motivo na visão geral.

## O que aparece na página de um projeto

**Trabalhando agora** (tarefas do `CONTROLE.md` com a barra de progresso de cada subagente, sessões do
Claude, testes e bancos deste computador, CI no GitHub, sinal de vida de cada pasta), **Esperando por você**,
**Alertas**, **tarefas da fila deste projeto** (some se não houver nenhuma), **Em andamento**, **Pronto** e
**Fases do plano** (títulos `### Fase N — ...` do arquivo do campo `plano`, cada uma com a porcentagem já feita: itens do plano marcados com `[x]`, `Feito.`, `Já feito` ou `Feito em` ÷ itens da fase; se o plano não marcar nada na fase, vale o campo opcional `estado` do projetos.json, um arquivo com listas `feito:[...]` e `falta:[...]` por `n:"Fase N"` (caminho relativo ao projeto ou completo); sem nenhum dos dois, aparece `—`. Só leitura; o modo detalhes mostra como foi contado). Com página de gráficos, também
**Fases por estado**. Campo vazio no projetos.json: o bloco diz que falta, sem erro.

**Conferência sozinha de "Trabalhando agora":** o painel liga cada linha do `CONTROLE.md` a PR citado, pasta de trabalho (`.trabalho/<pasta>`) ou nome da pasta em PR já juntado (só lê o git, sem rede). Ligada e já na main: vai para "Pronto". Sem ligação: nunca some por chute. Sem atividade há mais de 1 hora: "parado? (última atividade às HH:MM)", fora da contagem de trabalhando. O `CONTROLE.md` nunca é alterado.

### Barra de progresso de cada subagente

Cada subagente grava o próprio progresso num arquivo com o nome da pasta em que trabalha, por exemplo
`<pasta do projeto>/local/progresso/minha-tarefa.txt` (campo `progresso` do projeto; se não houver, a pasta
geral `atividade.progresso` ou a variável `PAINEL_PROGRESSO`), com **uma linha só**:

```
etapa 3 de 7 | Rodando os testes
```

O painel mostra a barra, o texto e "atualizado há 40 s"; mais de 15 minutos sem mudar deixa a tarefa
amarela. Só aparece para as pastas listadas em "## Trabalhando agora" do `CONTROLE.md`.

### A fila de tarefas nas páginas de projeto

A fila de tarefas atende vários projetos. A página de um projeto só mostra o que **toca uma pasta de
trabalho dele**:

- a seção das tarefas da fila cujas pastas são deste projeto, com link para a página `/robo`;
- o estado ao vivo da fila em "Trabalhando agora", só quando ela está trabalhando numa pasta deste projeto;
- em "Esperando por você", as tarefas dessas pastas com commit pronto (`[~]`) ou travadas (`[!]`); e o alerta
  de "parou no meio" só se foi numa pasta deste projeto.

Projeto sem tarefa na fila: a seção some (sem aviso) e as seguintes são renumeradas. Erro de leitura e o resto
da fila ficam só na página `/robo`. O selo "ativa/pausada" da barra de cima aparece em todas as páginas.

### Onde o painel acha a fila de tarefas

A fila tem duas pastas: a de **código** (`robo/`) e a de **dados** (`FILA_ATUAL.md`, `estado/`, `diario/`,
`config.json`, `PAUSAR`). O painel procura, nesta ordem:

1. as variáveis `PAINEL_ROBO` (código) e `PAINEL_ROBO_DADOS` (dados);
2. o bloco `"robo"` do projetos.json: `"robo": { "codigo": "...", "dados": "..." }` (caminho relativo vale a
   partir da pasta do projetos.json);
3. o padrão: código em `robo/` e dados em `local/robo/`.

O painel só lê esses arquivos; nunca roda o código da fila. A tela de controle da fila
(http://127.0.0.1:8770) aparece dentro da página `/robo` quando a origem do painel está em `painelOrigens`
no `config.json` da fila; senão, a página mostra o link.

## Atividade das sessões do Claude (ganchos)

Os ganchos das sessões do Claude gravam um evento por linha em `eventos.jsonl` (e `eventos-AAAA-MM-DD.jsonl`,
o de ontem). O painel lê esses arquivos (`painel/atividade.mjs`, só leitura, sem rodar comando) e mostra:

- **Esperando por você:** sessões e subagentes esperando aprovação, no topo (na visão geral e no projeto);
- **Alertas** em vermelho: duas sessões (ou dois subagentes) ativos na mesma pasta; push, PR ou merge
  **feito** por uma sessão que não é a de controle (amarelo quando só tentado);
- **Trabalhando agora → Sessões do Claude:** árvore sessão → subagentes, com a linha de progresso; "sem
  resposta / interrompido" para quem está sem evento há `fantasmaMin` minutos ou ficou para trás numa sessão
  encerrada; e "Terminados hoje", recolhido.

Na página de um projeto só entra o que é dele (campo `projeto` do evento igual ao nome da pasta do projeto, ou
a pasta da sessão dentro da pasta do projeto). Onde estão os eventos: variável `PAINEL_ATIVIDADE`; senão o
bloco `"atividade"` do projetos.json (`pasta`, `fantasmaMin`, `controle` com `session_ids` e/ou `cwdPrefixos`,
e `progresso` opcional); senão `local/atividade/`. Sem arquivo de eventos, o painel funciona igual e mostra
"sem dados de atividade". **Os eventos nunca vão para o git** (valem para todas as sessões e podem ter nome
de cliente): o `.gitignore` barra `local/` e `*.jsonl`.

### Uma sessão de controle por projeto

Por padrão, `atividade.controle` diz qual é a sessão de controle (a que pode enviar e juntar), valendo para
tudo. Para ter uma por projeto, use `atividade.controlePorProjeto`: uma regra por projeto, com `pastas`
(começo do caminho das pastas dele), `repos` (`dono/repo`, para o `gh -R`), `session_ids` e/ou `cwdPrefixos`
(quem é a sessão de controle dele). O gancho grava o **destino** de cada envio (`git -C <pasta>`,
`cd <pasta> &&` ou `gh ... -R dono/repo`; sem isso, a pasta da sessão). Envio para um projeto com regra,
feito pela sessão de **outro projeto** é alerta vermelho; os demais envios fora do controle são alerta amarelo.

**Regra padrão:** a sessão de controle de cada projeto é a que trabalha na pasta dele. Todo projeto do
`projetos.json` ganha essa regra sozinho (as `pastas` de cada regra também valem como `cwdPrefixos`); escreva uma
regra à mão só para acrescentar `repos` ou `session_ids`. Pasta terminada em `_` vale como começo de nome
(pega as pastas irmãs de trabalho). Caminhos do Git Bash (`/d/...`) são entendidos.

## Rapidez: o que fica guardado em memória

Uma página de projeto roda uns 150 comandos de git e gh. Para não esperar 15–20 s a cada abertura, o resultado
(pastas de trabalho, PRs, commits da main, plano, página de gráficos) fica **guardado em memória** no servidor,
por projeto:

- a primeira abertura depois de ligar é lenta; as seguintes saem do guardado (menos de 1 s);
- passados 90 s, a página ainda abre na hora com o guardado e lê de novo por trás; passados 5 min sem ninguém
  abrir, espera a leitura nova;
- depois de cada `git fetch` do laço de 5 min, o guardado daquele projeto é renovado por trás (um projeto por
  vez, com no máximo `PAINEL_PARALELO` comandos ao mesmo tempo);
- o botão **Atualizar** (`/p/<apelido>?atualizar=1`) joga fora o guardado daquele projeto e lê tudo de novo;
- o cabeçalho diz quando a página foi montada e há quanto tempo o git e o GitHub foram lidos;
- cada projeto tem o seu guardado: uma página nunca mostra dado de outro projeto.

Continuam lidos a cada abertura (com cache curto de 10–15 s): testes e bancos deste computador, CI em
andamento, `CONTROLE.md`, progresso dos subagentes, atividade das sessões e a fila de tarefas.

## Segurança: o que o painel faz e não faz

- **Só lê.** Todo comando passa por `painel/leitura.mjs`, que confere comando, subcomando e argumentos numa
  lista fixa e recusa o resto. O painel nunca faz checkout, merge, push, commit, reset, clean, rebase, stash
  nem apaga nada; nada que vem do navegador vira parâmetro de comando.
- **Comandos que o painel roda:**
  - `git worktree list --porcelain`, `git status --porcelain=v1 --untracked-files=normal`, `git rev-parse`
    (`--absolute-git-dir`, `--abbrev-ref`, `--git-common-dir`, `--verify --quiet`), `git log`,
    `git rev-list --count`, `git merge-base --is-ancestor`, `git show <ref>:<arquivo>`;
  - `git fetch origin --quiet`: a única coisa que escreve em `.git` (só baixa as novidades do GitHub para as
    referências `origin/*`), a cada 5 minutos, em cada projeto, menos nos que têm `"buscarNovidades": false`;
  - `gh pr list`, `gh run list` e `gh run view`, sempre com `-R dono/repositorio`;
  - `powershell.exe` com uma consulta fixa de processos `pytest` e `docker ps --format ...`.
- Escuta só em `127.0.0.1`, confere o cabeçalho Host (403 se for outro), só aceita GET nas rotas acima (o
  resto: 404), CSP com nonce em todo script, sem biblioteca externa.
- A cópia da última página de cada projeto fica em `painel/saida/`, fora do git.
