# PainelRobô: plano mestre

> Plano público do projeto. O plano pessoal de cada pessoa fica em `local/`, fora do git.

## 1. O que é

O PainelRobô é um conjunto local para quem trabalha com várias sessões do Claude Code em vários projetos ao mesmo tempo. Ele junta três peças:

| Peça | O que faz |
|---|---|
| **Fila de tarefas** (`robo/`) | Fila de tarefas que dispara sessões do Claude Code, uma de cada vez, com travas de escopo, tempo e quantidade de arquivos. Tem tela própria. |
| **Painel** (`painel/`) | Central de acompanhamento de vários projetos, com seletor de projeto (logo, nome e pendências), "Esperando por você", alertas, andamento, entregas, fases e a fila de tarefas. |
| **Ganchos** (`ganchos/`) | Registram a atividade de todas as sessões e subagentes do Claude Code num arquivo local, para o painel mostrar quem está fazendo o quê. |

## 2. Princípios

1. **A pessoa decide.** Nada sai do computador sem conferência: a fila de tarefas só faz commit local, e envio, PR e merge são feitos por uma sessão de controle ou pela própria pessoa.
2. **Uma sessão de controle por projeto.** É a única que envia ao GitHub, liga e desliga o painel e prepara as pastas das tarefas da fila.
3. **O painel só lê.** Pode buscar novidades no GitHub (`git fetch`), mas nunca executa nada que mude um projeto (checkout, merge, push, commit, reset, clean ou apagar arquivos).
4. **Nada pessoal no repositório.** Configuração, projetos, logos, fila, lições, logs e eventos ficam numa pasta local fora do git. No repositório vão só arquivos de exemplo.
5. **Não reinventar o agente.** Quem executa o trabalho é o próprio Claude Code (`claude -p`, Agent SDK ou `anthropics/claude-code-action`). A fila de tarefas do PainelRobô cuida da ordem e da governança.
6. **Cada pessoa usa a própria conta do Claude.** O custo e os limites são de quem roda.

## 3. Fila de tarefas: governança

- **Fila de tarefas dentro dos projetos:** cada projeto tem a sua pasta de trabalho (`<projeto>/.trabalho/<tarefa>`) e a sua pasta de progresso (`<projeto>/local/progresso`). A tarefa diz `Projeto:` e `Pasta:`; a fila recusa qualquer pasta fora do `.trabalho` do projeto (inclusive por atalho) e grava o progresso onde o painel lê.
- **Fila** em arquivo Markdown, com prioridade (CRÍTICA, ALTA, MÉDIA, NORMAL, BAIXA), área, pasta de trabalho, dependências entre tarefas e campos `Escopo:` (caminhos permitidos), `MaxArquivos:` e `Permite:`.
- **Escopo conferido duas vezes:** durante a execução, por um gancho que bloqueia edições fora do escopo, e depois do commit, comparando o que mudou.
- **Tolerâncias por prioridade:** tempo, arquivos, turnos e rodadas de correção. Estourou: a tarefa para, o trabalho parcial fica na pasta e sai um relatório de exceção.
- **Limite de trabalho esperando revisão (WIP):** no máximo 3 tarefas paradas esperando a pessoa.
- **Prontidão antes de rodar:** Claude Code disponível, pasta limpa e na branch certa, ambiente pronto, conflito previsto com a branch principal e escopo válido.
- **Fim automático:** a tarefa termina como "esperando revisão". Quando o commit aparece na branch principal, o PainelRobô marca como concluída e libera as dependentes.
- **Memória do projeto (lições):** o PainelRobô só **propõe** lições. Elas entram só depois de aprovadas na tela, filtradas por área, sem duplicatas, sem nada com cara de senha ou token, com teto de 40 linhas e guardadas fora do git do projeto.

## 4. Painel

- **Vários projetos** definidos num `projetos.json` local: nome, pasta, repositório, arquivo de controle, plano e logo. Sem logo, mostra a inicial colorida.
- **Seletor no topo**, com "Visão geral" (todas as pendências de todos os projetos) e uma página por projeto.
- **Blocos:** Esperando por você, Alertas, Trabalhando agora, Em andamento por pasta, Pronto, Fases do plano e Fila de tarefas.
- **Decisões já tomadas** ficam numa seção "Já decidido" e deixam de aparecer como pendentes.
- Funciona nos temas claro e escuro e no celular.

## 5. Ganchos de atividade

- Configurados no nível do usuário do Claude Code, valem para todas as sessões.
- Cada evento acrescenta uma linha num arquivo local (`eventos.jsonl`): hora, evento, sessão, subagente, pasta, projeto e descrição curta.
- **Nunca gravam** conteúdo de arquivos, texto digitado, senhas, tokens nem comandos completos. De comandos git, só o tipo (push, merge, pr create) e a branch.
- Nunca travam a sessão: se falharem, a sessão nem percebe. Os registros são apagados depois de 30 dias.
- **O painel mostra:**
  - sessões esperando aprovação, no topo;
  - alerta de duas sessões ou subagentes na mesma pasta;
  - alerta de push, PR ou merge feito fora da sessão de controle, **por repositório**: cada projeto tem a sua regra (pastas, repositórios e quem é a sessão de controle dele) na configuração local, e envio para um projeto feito pela sessão de outro é alerta vermelho;
  - árvore sessão → subagentes, com tempo decorrido;
  - "fantasmas" (sem atividade há 30 minutos ou sessão encerrada) marcados como interrompidos;
  - "terminados hoje" recolhidos numa linha.

## 6. Segurança do repositório público

- **Verificador antes de cada commit** (pre-commit): roda o gitleaks e uma lista local de termos proibidos (definida por cada pessoa, fora do git). Se achar algo, bloqueia o commit.
- **Sem Docker:** o gitleaks pode ser baixado para dentro do projeto (`npm run baixar-gitleaks`, versão fixa e soma SHA-256 conferida, em `local/`). Sem gitleaks nenhum, o verificador avisa "indisponível" e nunca acusa segredo por engano.
- Nas pastas de trabalho (`.trabalho/`, git worktrees), o verificador usa os termos e o gitleaks do `local/` da pasta principal.
- O README traz o passo a passo de uma mudança até o `git push` e como conferir que o verificador barra dado pessoal.
- O mesmo verificador roda no CI a cada push e PR.
- Licença MIT.
- README com aviso claro: a fila de tarefas faz o Claude executar comandos sozinho; explica as travas existentes e que cada pessoa usa a própria conta.

## 7. Roteiro

| Versão | O que entra | Situação |
|---|---|---|
| **v1: unificação** | Fila de tarefas, painel e ganchos num projeto só, genérico, com exemplos, verificador, README e teste do zero (alguém de fora consegue instalar só pelo README) | em andamento: unificado, em uso, fila de tarefas dentro dos projetos, controle por projeto, verificador sem Docker e início automático no Windows prontos; teste do zero pelo README feito em 17/12/2026 num Windows limpo (instalou, testes ok, painel abriu); falta só confirmar a porta do painel no README |
| **v1.5: gerente de projeto do PainelRobô** | Lê o plano de cada projeto, propõe o plano do dia e mostra no painel; a pessoa aprova antes de qualquer tarefa entrar na fila | desenho aprovado em 17/12/2026; construção não começou |
| **v2: PainelRobô na nuvem** | Tarefas disparadas por issue com etiqueta nas GitHub Actions (`claude-code-action`), com a branch principal protegida, aprovação pelo celular e modelo escolhido pela etiqueta | em construção (ver a Fase 2 abaixo): decisões aprovadas em 17/12/2026 e arquivo `painelrobo-nuvem.yml` escrito; falta o dono ligar (app, segredo, etiquetas e proteção da main) e o teste com uma issue |
| **v3: escopo no CI** | Check que reprova o PR se ele alterar arquivos fora do escopo declarado na issue; o PainelRobô local passa a criar as issues a partir da fila | planejado |
| **v4: servidor próprio** | Opcional: rodar em VPS, com o painel acessível só por VPN (por exemplo, Tailscale) | só se precisar (decidido em 17/12/2026: o GitHub Actions cobre a nuvem; VPS só se o PainelRobô precisar rodar além do limite do Actions ou o painel precisar ser visto de fora) |
| **Botão de tema** | Escolha de tema no painel: claro, escuro ou automático (ver a Fase 1 abaixo) | planejado; vem antes do front moderno |
| **v5: front moderno (última etapa)** | O motor vira uma API local que só lê; tela nova e moderna, aprovada em desenho antes de construir; abre em menos de 2 segundos | desenho das telas aprovado em 17/12/2026; falta a API (etapa 2) e construir |

### Fase 1 — Botão de tema no painel (claro / escuro / automático): feita (18/12/2026, esperando o merge)

O botão fica na barra de cima, à direita (◐ automático, ☀ claro, ☾ escuro). Cada clique passa para o próximo modo; a escolha fica guardada no navegador e vale em todas as páginas, inclusive a de gráficos e a da fila de tarefas.

1. Botão pequeno, só com ícone (sol / lua / automático), na barra de cima, à direita, junto de "O que fazer agora", "Gráficos" e "Fila de tarefas".
2. Três opções: Claro, Escuro e Automático (segue o computador). O padrão continua Automático.
3. A escolha fica guardada naquele navegador e vale para todas as páginas e todos os projetos do painel.
4. Os logos acompanham o tema (versão escura do logo do PainelRobô e dos projetos, quando existir), como já acontece no automático.
5. Usa as cores claras e escuras da identidade (`painel/marca/IDENTIDADE.md`).

**Saída:** funciona nas páginas dos projetos e na de gráficos, em tela larga e no celular; o verificador e os testes passam; prints dos três modos em `local/prints/`.

### Fase 2 — PainelRobô na nuvem (v2): em construção

Decisões aprovadas em 17/12/2026:

1. **Onde:** GitHub Actions (`anthropics/claude-code-action@v1`), sem servidor próprio.
2. **Quem paga a IA:** a assinatura do dono (segredo `CLAUDE_CODE_OAUTH_TOKEN`, de `claude setup-token`). A chave de API (`ANTHROPIC_API_KEY`, por uso) fica como alternativa se o limite apertar.
3. **Piloto:** só neste repositório (público, sem dados de clientes). Outros projetos depois que o piloto der certo.
4. **Quem liga:** uma issue recebe a etiqueta `painelrobo` (Sonnet) ou `painelrobo-opus` (Opus). Só quem tem escrita no repositório consegue.
5. **Main protegida:** tudo entra por PR com o check `verificar` verde, inclusive o trabalho das sessões de controle.

Passos:

1. Arquivo `.github/workflows/painelrobo-nuvem.yml`: uma tarefa por vez, 30 minutos, 40 turnos, ferramentas listadas, branch `painelrobo/issue-N`, testes e verificador antes do PR. **Feito.**
2. README: seção "PainelRobô na nuvem", com o passo a passo de ligar e os cuidados. **Feito.**
3. O dono liga: `/install-github-app`, segredo `CLAUDE_CODE_OAUTH_TOKEN`, etiquetas `painelrobo` e `painelrobo-opus` e proteção da `main`.
4. Teste: uma issue simples ("acrescentar uma linha no README"), etiqueta `painelrobo`, conferir que abre um PR e que o `verificar` roda nele.

**Saída:** um PR aberto pelo PainelRobô na nuvem, com os testes e o verificador verdes, revisado e juntado pelo dono.

## 8. Fora do escopo

- Juntar PRs sozinho.
- Guardar dados reais de clientes ou credenciais no repositório.
- Substituir a revisão humana em decisões de negócio, jurídicas ou de segurança.

## 9. Ideias para depois (sem ordem)

- **Andon:** a mesma falha duas vezes na mesma área para a área e chama a pessoa; indicadores de primeira passada sem retrabalho, tempo de ciclo contra espera e Pareto dos motivos de exceção.
- **Custo visível:** ler a saída `stream-json` do Claude (linha do tempo, ferramentas, limite de uso); orçamento por tarefa e por dia com avisos em 50%, 80% e 100%.
- **Caminho crítico:** grafo de dependências da fila, com ciclos e dependências ausentes apontados, e "o que destrava mais coisas" no topo.
- **Revisor independente:** um segundo Claude, sem o contexto do primeiro, dá nota ao diff com uma rubrica antes da pessoa.
- **Paralelismo seguro:** uma `git worktree` por tarefa (já é o padrão: `.trabalho/<tarefa>`), com várias tarefas ao mesmo tempo quando áreas e escopos não se cruzam.
- **Para qualquer pessoa:** instalação em um comando, inicialização automática em Windows, Mac e Linux, documentação em inglês.
