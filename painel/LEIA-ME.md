# Painel do PainelRobô: vários projetos numa tela

Um painel só, no próprio computador, para todos os projetos listados no `projetos.json` (fora do git;
por padrão `local/projetos.json`, na raiz do PainelRobô). As páginas se atualizam sozinhas:

- **/** — **visão geral**: um cartão por projeto (logo, pastas de trabalho, PRs abertos, CI vermelho,
  último commit da main, quando foi conferido com o GitHub) e o robô.
- **/p/&lt;apelido&gt;** — **o que fazer agora** de um projeto (o painel útil de antes, agora por projeto).
- **/p/&lt;apelido&gt;/graficos** — **gráficos** do projeto (a página do campo `graficos`, montada da
  `origin/main`; veja `exemplos/graficos.exemplo.html`). Só aparece para projetos que têm essa página.
- **/robo** — o **robô**: estado, fila e diário, lidos dos arquivos de dados do robô
  (onde ficam: veja "Onde o painel acha o robô" abaixo). O robô é um serviço à parte: não pertence a nenhum
  projeto, mas um projeto pode usá-lo (veja abaixo).

No alto de toda página há o **seletor de projeto** (com os logos, claro e escuro) e as abas.
`/graficos` leva aos gráficos do primeiro projeto que tem página de gráficos.

## Como ligar e desligar

Num terminal (PowerShell), na pasta deste repositório:

```powershell
$env:PAINEL_PORTA=8765; node painel/painel-servidor.mjs
```

Para desligar, `Ctrl+C` no terminal. Em segundo plano:

```powershell
# ligar
$env:PAINEL_PORTA=8765; Start-Process node -ArgumentList 'painel/painel-servidor.mjs' -WindowStyle Hidden
# desligar (o processo que escuta na porta)
Stop-Process -Id (Get-NetTCPConnection -LocalPort 8765 -State Listen).OwningProcess
```

Precisa do Node 20 ou mais novo, do `git` e do `gh` já logado. Docker é opcional. Sem `PAINEL_PORTA`, a
porta é 8765. Outros lugares: `PAINEL_PROJETOS` (o projetos.json), `PAINEL_ROBO` e `PAINEL_ROBO_DADOS` (o robô),
`PAINEL_PROGRESSO` (a pasta dos arquivos de progresso), `PAINEL_ATIVIDADE` (a pasta dos eventos das sessões) e `PAINEL_PARALELO` (quantos comandos de leitura ao
mesmo tempo; padrão 8).

## Onde o painel acha o robô

O robô tem duas pastas: a de **código** (`robo/`) e a de **dados** (`FILA_ATUAL.md`,
`estado\`, `diario\`, `config.json`, `PAUSAR`). O painel procura, nesta ordem:

1. as variáveis de ambiente `PAINEL_ROBO` (código) e `PAINEL_ROBO_DADOS` (dados);
2. o bloco `"robo"` do projetos.json: `"robo": { "codigo": "...", "dados": "..." }` (caminho relativo vale
   a partir da pasta do projetos.json);
3. o padrão: código em `robo/` e dados em `local/robo/` (o mesmo padrão do próprio robô).

O painel só lê esses arquivos; nunca roda o código do robô.

## O robô nas páginas de projeto

O robô é um serviço à parte. A página de um projeto só mostra o que **toca uma pasta de trabalho dele**:

- a seção **"Painel Robô (serviço separado) — tarefas deste projeto"**, só com as tarefas da fila cujas pastas são
  deste projeto, com link para a aba **/robo**;
- o estado ao vivo do robô em "Trabalhando agora", só quando ele está trabalhando numa pasta deste projeto;
- em "Esperando por você", as tarefas dessas pastas com commit pronto (`[~]`) ou travadas (`[!]`); e o alerta
  "o robô parou no meio" só se foi numa pasta deste projeto.

Projeto sem nenhuma tarefa no robô: a seção some (sem aviso) e as seções seguintes são renumeradas. Erro de
leitura do robô e o resto da fila ficam só na aba /robo. O selo "Robô ativo/pausado" da barra de cima aparece
em todas as páginas.

## Rapidez: o que fica guardado em memória

Uma página de projeto roda ~150 comandos de git e gh (um conjunto por pasta de trabalho). Para não esperar
15–20 s a cada abertura, o resultado desses comandos (pastas de trabalho, PRs, commits da main, plano, página
de gráficos) fica **guardado em memória** no servidor, por projeto:

- a primeira abertura depois de ligar o servidor é lenta; as seguintes saem do que foi guardado (menos de 1 s);
- passados 90 s, a página ainda abre na hora com o guardado e, ao mesmo tempo, lê de novo por trás; passados
  5 min sem ninguém abrir, espera a leitura nova;
- depois de cada `git fetch` do laço de 5 min, o guardado daquele projeto é jogado fora e lido de novo por trás
  (pré-aquecimento, um projeto por vez, com no máximo `PAINEL_PARALELO` comandos ao mesmo tempo);
- o botão **"Atualizar"** (`/p/<apelido>?atualizar=1`) joga fora o guardado daquele projeto e lê tudo de novo;
- o cabeçalho diz quando a página foi montada e há quanto tempo o git e o GitHub foram lidos;
- cada projeto tem o seu guardado (chave com apelido e pasta): uma página nunca mostra dado de outro projeto.

Continuam lidos a cada abertura (com cache curto de 10–15 s): testes e bancos deste computador, CI em andamento,
CONTROLE.md, progresso dos subagentes, atividade das sessões e o robô. Guardar em memória é solução provisória e
simples: a tela nova vai refazer essa parte.

## Como acrescentar um projeto

Abra o `local/projetos.json`, copie um bloco da lista `"projetos"`,
troque os valores e salve. O painel lê o arquivo de novo a cada página: não precisa reiniciar. O
`_leia` do próprio arquivo explica cada campo. O logo vai para a pasta `logos\` ao lado do projetos.json (PNG, SVG ou
JPG); `logoEscuro` é a versão para o tema escuro. Projeto com campo inválido (apelido repetido, logo que
não existe, `github` fora do formato `dono/repositorio`) não entra no seletor, e a visão geral diz por quê.

### Pasta particular (`"buscarNovidades": false`)

Campo opcional de cada projeto; o padrão é `true`. Com `false`, a pasta local é tratada como **particular**
(por exemplo, uma versão com dados pessoais que nunca vai para o GitHub):

- o servidor **não roda `git fetch`** nela (nem no laço de 5 minutos); a tela mostra “pasta particular: sem
  busca de novidades (por decisão do dono)” no lugar de “conferido com o GitHub” ou “git fetch falhou”;
- se o projeto tiver `github` (por exemplo, uma cópia pública e limpa), a página mostra os PRs e o CI **desse
  repositório público**, só com `gh ... -R dono/repositorio` (leitura), e avisa que a pasta local não é comparada
  com ele: não liga branch local a PR pelo nome, não calcula “já na main” com a pasta local e não pede envio
  (push) nem mostra “commits não enviados”. O conflito com a main que aparece é o calculado pelo GitHub, no
  repositório público.

Qualquer valor que não seja `true` ou `false` tira o projeto do seletor, com o motivo na visão geral.

## Atividade das sessões do Claude (ganchos)

Os ganchos (hooks) das sessões do Claude gravam um evento por linha em `eventos.jsonl` (e `eventos-AAAA-MM-DD.jsonl`,
o de ontem). O painel lê esses arquivos (`painel/atividade.mjs`, só leitura, sem rodar comando) e mostra:

- **Esperando por você**: sessões e subagentes esperando aprovação, no topo da seção (na visão geral e no projeto);
- **Alertas** em vermelho: duas sessões (ou dois subagentes) ativos na mesma pasta; push, PR ou merge **feito** por
  sessão que não é a de controle (amarelo quando só tentado);
- **Trabalhando agora → Sessões do Claude**: árvore sessão → subagentes, com a linha do arquivo de progresso;
  “sem resposta / interrompido” para quem está sem evento há `fantasmaMin` minutos ou ficou para trás numa sessão
  encerrada; e “Terminados hoje”, recolhido.

Na página de um projeto só entra o que é dele (campo `projeto` do evento igual ao nome da pasta do projeto, ou a
pasta da sessão dentro da pasta do projeto). Onde estão os eventos: variável `PAINEL_ATIVIDADE`; senão o bloco
`"atividade"` do projetos.json (`pasta`, `fantasmaMin`, `controle` com `session_ids` e/ou `cwdPrefixos`, e `progresso`
opcional); senão `local/atividade/` na raiz do PainelRobô. Sem arquivo de eventos, o painel funciona igual e
mostra “sem dados de atividade”. **Os eventos nunca vão para o git** (valem para todas as sessões e podem ter nome
de cliente): o `.gitignore` barra `local/` e `*.jsonl`.

### Uma sessão de controle por projeto

Por padrão, `atividade.controle` diz qual é a sessão de controle (a que pode enviar e juntar), valendo para tudo.
Para ter uma por projeto, use `atividade.controlePorProjeto` no projetos.json: uma regra por projeto, com
`pastas` (começo do caminho das pastas dele), `repos` (`dono/repo`, para o `gh -R`), `session_ids` e/ou
`cwdPrefixos` (quem é a sessão de controle dele). O gancho grava o **destino** de cada envio (`git -C <pasta>`,
`cd <pasta> &&` ou `gh ... -R dono/repo`; sem isso, a pasta da sessão). Envio para um projeto com regra feito por
outra sessão é alerta vermelho, mesmo que ela seja a de controle de outro projeto. Projeto sem regra: vale o
`atividade.controle` geral.

## O que ele faz e não faz

- **Só lê.** Todo comando passa por `painel/leitura.mjs`, que confere comando, subcomando e argumentos
  numa lista fixa e recusa o resto. O painel nunca faz checkout, merge, push, commit, reset, clean,
  rebase, stash nem apaga nada; as páginas não têm botão que rode comando, e nada que vem do navegador
  vira parâmetro de comando.
- Comandos que o painel roda:
  - `git worktree list --porcelain`, `git status --porcelain=v1 --untracked-files=normal`,
    `git rev-parse` (`--absolute-git-dir`, `--abbrev-ref`, `--git-common-dir`, `--verify --quiet`),
    `git log`, `git rev-list --count`, `git merge-base --is-ancestor`, `git show <ref>:<arquivo>`;
  - `git fetch origin --quiet` — a única coisa que escreve em `.git` (só baixa as novidades do GitHub
    para as referências `origin/*`), a cada 5 minutos, em cada projeto do projetos.json, menos nos que têm
    `"buscarNovidades": false`;
  - `gh pr list`, `gh run list` e `gh run view`, sempre com `-R dono/repositorio`;
  - `powershell.exe` com uma consulta fixa de processos `pytest` e `docker ps --format ...`.
- O robô é lido pelos arquivos dele (fila, estado, diário, vigia); o painel não carrega o código do robô.
  A tela de controle do robô (app em http://127.0.0.1:8770) aparece dentro da aba Robô quando a origem
  do painel está em `painelOrigens` no `config.json` do robô; senão, a aba mostra o link.
- Escuta só em `127.0.0.1`, confere o cabeçalho Host (403 se for outro), só aceita GET nas rotas acima
  (o resto: 404), CSP com nonce em todo script, sem biblioteca nova.
- A cópia da última página de cada projeto fica em `painel/saida/`, fora do Git.

## O que aparece no "o que fazer agora" de um projeto

Igual ao painel útil de antes: **Fases por estado** (se o projeto tem página de gráficos), **Trabalhando
agora** (tarefas do `CONTROLE.md` com a barra de progresso de cada subagente, testes e bancos deste
computador, CI no GitHub, sinal de vida de cada pasta), **Esperando por você**, **Alertas**, **Painel Robô
(serviço separado)** (só as tarefas cujas pastas são deste projeto; some se não houver nenhuma), **Em andamento**, **Pronto** e **Fases do plano**
(títulos `### Fase N — ...` do arquivo do campo `plano`). Campo vazio no projetos.json: o bloco diz que
falta, sem erro.

## Barra de progresso de cada subagente

Cada subagente grava o próprio progresso num arquivo com o nome da pasta em que trabalha, por exemplo
`<pasta do projeto>/local/progresso/Projeto_painel_auto.txt` (campo `progresso` do projeto no projetos.json; se não achar, a pasta de progresso geral: `atividade.progresso`, a variável
`PAINEL_PROGRESSO`), com **uma linha só**: `etapa 3 de 7 | Rodando os testes`.
O painel mostra a barra, o texto e "atualizado há 40 s"; mais de 15 min sem mudar deixa a tarefa amarela.
Só aparece para as pastas listadas em "## Trabalhando agora" do `CONTROLE.md`. O painel só lê o arquivo.
