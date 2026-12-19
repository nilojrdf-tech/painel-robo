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
- **O painel só lê.** As exceções são só ações sobre o próprio PainelRobô: o botão "Ligar/Desligar ganchos de atividade" (seção "Sessões do Claude") e o botão "Pausar/Ligar gerente" (um por projeto, só cria ou apaga um arquivo de pausa em `local/gerente`) e o botão "Já resolvi" nos avisos de decisão (só esconde o aviso na tela, gravando em `local/painel/resolvidos.json`; "Desfazer" na lista de resolvidos do modo técnico; nada muda nos arquivos dos projetos). Avisos de juntar entrega já juntada e de reiniciar o painel já reiniciado somem sozinhos, e aviso com mais de 3 dias ganha "ainda vale?". Sobre o botão dos ganchos: Motivo: sem os ganchos o painel não vê as sessões, e copiar o bloco à mão na configuração do Claude Code é o passo em que mais se erra. O botão pede confirmação na tela, guarda uma cópia da configuração em `local/ganchos` antes de mexer, só acrescenta as entradas do PainelRobô, e "Desligar" devolve o arquivo exatamente como era.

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
  - **Conferência sozinha do "Trabalhando agora"** (o painel só lê o git e o CONTROLE.md; nada é alterado): cada linha é ligada a um PR citado ("PR 77", "#77", link), à pasta de trabalho `.trabalho/<pasta>` ou ao nome da pasta em PR já juntado na `origin/main` (sem rede). Se está ligada e já foi juntada, a linha sai de "Trabalhando agora" e aparece em "Pronto". Linha sem ligação identificável nunca some. Sem atividade há mais de 1 hora (hora da linha, eventos dos ganchos, commit, arquivo mexido) aparece "parado? (última atividade às HH:MM)" e não conta como trabalhando. Avisos de "juntar PR N" também somem quando o PR já está na main.

## 6. Segurança do repositório público

- **Verificador antes de cada commit** (pre-commit): roda o gitleaks e uma lista local de termos proibidos (definida por cada pessoa, fora do git). Se achar algo, bloqueia o commit.
- **Sem Docker:** o gitleaks pode ser baixado para dentro do projeto (`npm run baixar-gitleaks`, versão fixa e soma SHA-256 conferida, em `local/`). Sem gitleaks nenhum, o verificador avisa "indisponível" e nunca acusa segredo por engano.
- Nas pastas de trabalho (`.trabalho/`, git worktrees), o verificador usa os termos e o gitleaks do `local/` da pasta principal.
- O README traz o passo a passo de uma mudança até o `git push` e como conferir que o verificador barra dado pessoal.
- O mesmo verificador roda no CI a cada push e PR.
- Licença MIT.
- README com aviso claro: a fila de tarefas faz o Claude executar comandos sozinho; explica as travas existentes e que cada pessoa usa a própria conta.

## 7. Roteiro

O roteiro todo, na ordem combinada. Cada fase diz para que serve, a situação e quando fica pronta.
Situações: feita, em andamento, planejada ou só se precisar. A situação é atualizada no mesmo dia em que a entrega entra na versão oficial.

Já feito antes das fases (base): painel, fila de tarefas e ganchos num projeto só, instalável por qualquer pessoa pelo README (testado num Windows limpo em 17/12/2026), com a porta do painel acertada (8766).

**Ordem de agora (pedido do dono, 18/12/2026):**
1. Percentual nas fases do plano. **Feito.**
2. Chat com o robô, em 3 etapas: conversar e responder; agir; puxar conversa (Fase 3). **Feito.**
3. Tela nova (Fase 6), já com o logo dos 4 estados e o chat. **Feito** (virou a tela principal em 18/12/2026).
4. Robô na VPS (Fase 7): vai fazer, na VPS atual do dono e com a assinatura Max dele (decidido em 18/12/2026). Parada obrigatória: nada no servidor antes do OK dele.
5. App instalável (Fase 8): feito no computador; no celular, espera a VPS.
6. Painel confiável (Fase 9): em andamento (ronda de 30 minutos e "Trabalhando agora" real prontos em branch, falta juntar).

### Fase 1 — Botão de tema: feita (18/12/2026)

Para que serve: escolher se o painel fica claro, escuro ou igual ao computador.

1. Botão pequeno na barra de cima, à direita: ◐ automático, ☀ claro, ☾ escuro. **Feito.**
2. Cada clique passa para o próximo modo. O padrão continua automático. **Feito.**
3. A escolha fica guardada no navegador e vale em todas as páginas, inclusive gráficos e fila de tarefas. **Feito.**
4. Os logos acompanham o tema. **Feito.**

**Saída:** funciona em todas as páginas, em tela larga e no celular, com a conferência automática aprovada. Entrou na versão oficial em 18/12/2026.

#### Detalhes técnicos
- Entrega 10. A escolha fica em `localStorage` ("painelrobo-tema"); o script reescreve as regras `prefers-color-scheme` do CSS e os `<source>` dos logos.

### Fase 2 — PainelRobô na nuvem: feita (18/12/2026)

Para que serve: deixar o robô trabalhar no GitHub sozinho, sem o meu computador ligado. Eu marco um pedido com uma etiqueta e ele devolve uma entrega para eu conferir.

1. O robô no GitHub foi montado: uma tarefa por vez, até 30 minutos, e testes antes de entregar. **Feito.**
2. O README explica como ligar e quais cuidados ter. **Feito.**
3. Configurações no GitHub conferidas em 18/12/2026: a chave da assinatura, as duas etiquetas (`painelrobo` para o modelo padrão e `painelrobo-opus` para o mais forte) e a versão oficial protegida. **Feito.**
4. Os testes que falhavam na nuvem foram consertados. **Feito.**
5. Teste final: um pedido simples virou uma entrega aberta pelo robô, com a conferência automática aprovada, e foi juntada. **Feito.**

**Saída:** uma entrega aberta pelo robô no GitHub, aprovada na conferência automática e juntada pelo dono. Feito em 18/12/2026 (entrega 9).

#### Detalhes técnicos
- GitHub Actions com `anthropics/claude-code-action@v1`, arquivo `.github/workflows/painelrobo-nuvem.yml`, branch `painelrobo/issue-N`.
- Assinatura pelo segredo `CLAUDE_CODE_OAUTH_TOKEN`; `ANTHROPIC_API_KEY` fica como alternativa se o limite apertar.
- `main` protegida: PR obrigatório, check `verificar`, sem push forçado, vale para administradores.
- Conserto dos testes (entrega 6): o Claude Code liga `safe.bareRepository=explicit`; o remoto de teste passou a ser lido com `--git-dir`.
- Piloto só neste repositório; outros projetos depois.

### Fase 3 — Robô gerente: feita (18/12/2026)

Para que serve: eu não ficar copiando e colando entre sessões. Uma IA dentro do painel, que conhece os projetos, organiza o trabalho do dia e só me chama para o que é de verdade meu.

1. Todo dia útil às 8h, ela lê o plano e o controle de cada projeto ligado. **Feito.**
2. Propõe o trabalho do dia, cada tarefa com o motivo tirado do plano. **Feito.**
3. O que é simples ela decide sozinha e põe para andar. **Feito.**
4. Só me chama para o que é meu: dinheiro, servidor, dado real de cliente, senhas, ou algo que só eu ou a minha equipe sabemos. Essas perguntas aparecem no painel em "Esperando por você", com a mensagem pronta para copiar. **Feito.**
5. Começa com um projeto só (o piloto, escolhido fora do repositório). Nos primeiros 2 a 3 dias, só propõe e mostra quanto custou cada dia. **Feito.**
6. Decide sozinho o baixo risco (testes, documentação, plano, painel, consertos pequenos) e responde perguntas simples — ligado no projeto-piloto em 18/12/2026, antes do fim do piloto, a pedido do dono. **Feito.** Só nos projetos em que o dono ligou isso; os outros continuam só propondo.
7. Travas, por projeto: no máximo 10 tarefas postas sozinho por dia (passou, ele para e avisa); se a mesma tarefa falhar 2 vezes, ele para de insistir e pede ajuda; botão "Pausar gerente" no painel e na tela da fila; o painel mostra por dia quantas tarefas ele pôs, quantas perguntas respondeu, o custo e o que decidiu e por quê. Banco de dados, segurança, separação entre empresas, LGPD, backup, servidor, chaves, dinheiro e dado real de cliente nunca são decididos sozinho: esperam o clique do dono. **Feito.**
   - 18/12/2026: "banco" sozinho não trava mais (no código é banco de dados); trava quando é dinheiro (banco com pagamento, conta bancária, Pix, cartão, boleto). Mexer de verdade no banco de dados continua travado (mexeNoBanco, escopo de banco ou migração, schema/SQL). Pergunta do gerente que a sessão já fez (entrou na main depois da pergunta uma entrega que cobre o pedido) sai sozinha de "Esperando por você" (`painel/pergunta_feita.mjs`). **Feito.**
   - 18/12/2026: o Plano do dia não fica mais parado. O gerente de cada projeto com gerente ligado roda de novo sozinho a cada 2 horas em dia útil (das 8h às 19h, contando da última rodada) e quando a fila esvazia, no máximo 10 rodadas por dia; respeita a pausa. Antes de propor, o pedido leva as entregas juntadas nos últimos 3 dias e manda conferir no código e no plano se o item já foi feito. Na tela, proposta e pergunta cobertas por entrega juntada depois da rodada saem sozinhas (nunca as sensíveis nem as que já estão na fila/"agora não"; o arquivo não é regravado) e aparece "N já resolvidas saíram" (`trabalhoPendente`, `deveRodarDeNovo`). **Feito.**
   - 18/12/2026: **ronda do gerente a cada 30 minutos**, todos os dias e a qualquer hora, em cada projeto com gerente ligado (e quando a fila esvazia); a rodada grande das 8h continua. Antes de chamar o Claude a ronda confere sem IA (commit novo na main, PR juntado, pergunta nova, CONTROLE.md, plano, tarefas da fila e seus estados) por uma impressão digital (`painel/gerente_agenda.mjs`); nada mudou = registra "nada novo" em `local/gerente/rodadas.log` e não conta como rodada com IA (teto de 24 com IA por dia). Limite de uso (erro de cota ou gasto acima de 80% da meta): intervalo de 60 minutos até o dia seguinte, com aviso em "Esperando por você". O pedido leva as entregas juntadas e os itens "Feito." do plano. O painel mostra a hora da última ronda e da próxima. Falta: ronda sem IA registrar quantas resolvidas saíram, aviso curto no Chat_IA, fila com menos de 2 pendentes, tentar de novo tarefa travada, empurrar sessão parada, responder pergunta simples sem IA. **Feito (parte).**
8. Chat com o robô — etapa 1 (conversar e responder) **Feito.**; etapa 2 (agir: ordens, fila, pausar, cartões de confirmação, mensagens prontas) **Feito.**; etapa 3 (puxar conversa: avisos sozinho, bolinha de não lidos) **Feito.** Botão "Conversar com o robô" na barra de cima, em todas as páginas do painel; abre um painel lateral. O dono pergunta e o gerente responde lendo plano, CONTROLE.md, perguntas, fila e GitHub; ainda não age.
   - 18/12/2026: o botão e o painel do chat passaram a se chamar **Chat_IA**. Conserto: todos os formulários do painel (chat, cartões, "Já resolvi", gerente, ganchos) recebiam 403 porque a página mandava "no-referrer" e o navegador enviava "Origin: null"; agora a política é "same-origin" e há uma checagem única (painel/origem_post.mjs) que só aceita "Origin: null" com "Sec-Fetch-Site: same-origin". **Feito.**
   - 18/12/2026: no Chat_IA, Enter envia e Shift+Enter pula linha. Os avisos do robô saem numa mensagem só por vez, com a lista curta do que é (acabou o "e mais N coisas"); no máximo 10 mensagens por hora, o resto espera e sai junto. O gerente só põe tarefa que diga o que mudar, em quais arquivos e como testar. **Feito.**
   - 18/12/2026: **economia de modelo e esforço.** Um arquivo só (`local/modelos.json`) diz qual Claude cada trabalho usa: leve (Haiku), padrão (Sonnet), forte (Opus) e sem IA. Gerente planeja no forte só na 1ª rodada do dia; fila comum no padrão, crítica no forte e, se o padrão falhar uma vez, sobe para o forte com o motivo no diário; limites de voltas e minutos por nível; perguntas de status do Chat_IA respondidas sem IA; bloco "Gasto de IA" na aba da fila, com meta diária e aviso âmbar. **Feito.**

**Saída:** o trabalho do dia aparece no painel todas as manhãs, as coisas simples andam sozinhas e eu só recebo as perguntas que são minhas.

#### Detalhes técnicos
- Desenho de 17/12/2026 (local/desenhos/ROBO_GERENTE.md), a ser revisto com a nova regra "decide sozinha o que é simples". Ordem: G1 leitor do plano sem IA (feito em 18/12/2026); G2 rodada de teste com o resultado no painel (feito em 18/12/2026, `node painel/gerente_rodada.mjs`); G3 botões "Pôr na fila" e "Agora não" na tela da fila e perguntas do gerente em "Esperando por você" (feito em 18/12/2026); depois do piloto, decidir sozinha o simples e pôr na fila (só com aprovação); G4 horário das 8h em dia útil e custo de cada dia (feito em 18/12/2026).
- Decisão sozinha (`painel/gerente_auto.mjs`): chave `"gerenteAuto": true` do projeto no projetos.json (padrão desligado); `"gerenteBloqueia": [...]` acrescenta palavras que impedem a decisão sozinha naquele projeto; `"gerente": { "pessoas": [...] }` (chave de topo) lista nomes de pessoas que só o dono conhece. `podeSozinho` só aceita tipo teste, documentação, plano, painel ou conserto pequeno, sem mexer no banco, até 5 arquivos, escopo fora de migrações/banco e nenhuma palavra sensível (banco, migração, segurança, empresas, LGPD, backup, servidor, dinheiro, dado real, apagar). Pasta de trabalho livre só dentro de `.trabalho/` do projeto. A tela da fila (8770) é quem põe na fila (`aplicarAuto`). Perguntas simples viram uma linha "(decidido pelo gerente)" em "## Já decidido" do CONTROLE.md (escrita atômica). Pausa: `local/gerente/PAUSAR-<apelido>` (POST `/acao/gerente` no painel, com checagem de Origin, e `/gerente/pausa` na tela da fila). Registro: `local/gerente/decisoes.jsonl`. Roda também quando a fila do projeto esvazia (seg a sex, 8h às 19h, no mínimo 30 min entre rodadas, até 8 rodadas por dia).
- Chat com o robô, etapa 3 (`painel/chat_avisos.mjs`): `varrer({agora, deps})` (pura, testável) roda a cada 60 s dentro do `painel-servidor.mjs` (`varrerTudo`; escolhido por ficar sempre ligado e funcionar sem página aberta). Fontes: fila (`[x]`, `[!]` com a linha MOTIVO, `[~]`), rodada do gerente (tarefas na fila, erro, perguntas), `decisoes.jsonl` ("limite do dia", "travou N vezes"), `empurroes.jsonl` ("depende do dono", "limite"), sessões sem resposta (`lerAtividade`), CONTROLE.md "Esperando", cartões aguardando há 2 h e PRs juntados (`gh`, no máximo a cada 10 min por projeto). Chave por evento em `local/chat/avisados.json`; na primeira passada, evento com mais de 12 h ou sem hora só é marcado como visto; 10 avisos por projeto por hora (sobra vira "e mais N coisas"); registro `{evento: "aviso", chave, motivo}`; interruptor `local/chat/AVISOS-DESLIGADOS`. Erros do chat já viram aviso na própria conversa (não repetidos). Não lidos: `local/chat/lidos.json`; `GET /chat/<conversa>.json?lido=1` marca como lido (feito pelo script ao abrir o painel lateral); bolinha âmbar no botão (visão geral soma tudo). Testes: `painel/chat_avisos.test.mjs`.
- Chat com o robô, etapa 2 (`painel/chat_acoes.mjs`, `painel/ordens.mjs`): o Claude devolve `{resposta, plano (até 2 linhas), acoes, resumo}`; até 5 ações, de 6 tipos (`fila`, `ordem`, `pausar`, `retomar`, `responder`, `mensagem`; outro tipo é ignorado e registrado). `classificar` decide `agir`, `cartao` ou `recusar`: qualquer palavra sensível (famílias do `gerente_auto`, mais reiniciar/portas 8766 e 8770/painel em uso) vira cartão; `fila` só age se `podeSozinho`; `mensagem` só age se a pessoa está na lista `pessoas` do `projetos.json` (senão recusa e o robô pergunta a quem enviar) e só prepara o texto. Fila: pasta só `.trabalho/gerente-*`, fila pausada não recebe, 10 por dia por projeto (conta `pôs na fila` e `pôs na fila (chat)` no `decisoes.jsonl`), sem duplicar. Ordens em `local/chat/ordens.json` (validade de 1 min a 12 h); o empurrador (`ordemValida`) trata o projeto como ligado enquanto a ordem vale e respeita `local/empurrador/PAUSAR-<apelido>`. "pare"/"pausar" e "pode seguir"/"retomar" (mensagem curta) agem sem chamar o Claude. Cartões: estado em `local/chat/cartoes.json` (aguardando, confirmado, cancelado, vencido em 24 h; mensagem pronta: `pronta`), decididos só por `POST /acao/chat-cartao` (Origin e Sec-Fetch-Site conferidos), uma vez cada; texto digitado nunca confirma. Registro: `{evento: "acao", tipo, decisao, motivo}`. Ordens valendo aparecem no painel lateral, na página do projeto e na visão geral.
- Empurrador, item já feito (`ganchos/empurrador.mjs`): antes de empurrar, confere se o item já foi feito (entrega juntada em origin/main nas últimas 24 h cujo título cobre o item, exceto assunto sensível; "Feito." no plano; concluído na fila) e, se sim, marca no registro próprio `local/empurrador/concluidos.json` (validade 3 dias; nunca escreve no projeto) e vai ao próximo. Se a sessão responde "já está feito/já foi/já entrou", aceita, marca e não repete.
- Chat com o robô, etapa 1 (`painel/chat.mjs`): conversa em `local/chat/<apelido>.jsonl` (e `geral.jsonl`; pasta trocável por `CHAT_DADOS`), mensagem `{quando, tipo: dono|robo|aviso|cartao, texto, acoes: [], custoUSD?}` (as etapas 2 e 3 usam `cartao` e `acoes`); resumo do combinado em `<conversa>.resumo.md` (até 15 linhas, atualizado a cada 20 mensagens novas na mesma chamada); `registro.jsonl` com pergunta, resposta e erro. Cada pergunta é uma chamada `claude -p` (só Read/Grep/Glob, `cwd` = pasta do projeto, `CHAT_MODELO` padrão sonnet, até 4 min e 8 turnos) com as 12 mensagens mais recentes, o resumo e um contexto curto (até 3500 caracteres no projeto, 500 por projeto na visão geral, 14000 no máximo). Uma pergunta por vez por conversa (trava em memória + `.ocupado` com PID). Rotas: `POST /acao/chat` (Origin e Sec-Fetch-Site conferidos, corpo até 8 KB, 303 para `#chat`) e `GET /chat/<conversa>.json` (últimas 50, "pensando", custo do dia). A tela é montada pela `barraEstadoHtml` (fonte única da barra); o script usa o nonce da CSP e `textContent`.
- Economia de IA: `robo/modelos.mjs` (regra única: níveis, tarefa → nível, crítica, subida após falha, registro `local/gasto.jsonl`; o robô é copiado sozinho em testes, por isso fica em `robo/`), `painel/modelos.mjs` (gasto por dia, meta, bloco `blocoGastoHtml` que a tela nova pode reaproveitar), `painel/chat_semia.mjs` (respostas sem IA). Esforço via `claude --effort`. Testes: `painel/modelos.test.mjs`.
- Opus planeja e Sonnet executa. `claude -p` só com leitura (Read, Grep, Glob) no planejamento; resposta em JSON conferida pelo código.

### Fase 4 — Logo animado: feita (18/12/2026)

Para que serve: mostrar de longe que o robô está trabalhando, sem precisar ler nada.

1. Os dois olhos do logo acendem e apagam um de cada vez: o verde e depois o âmbar. **Feito.**
2. Só anima enquanto o robô está fazendo uma tarefa; parado, o logo fica quieto. **Feito.**
3. Movimento suave, que não cansa a vista, e desligado para quem pede menos movimento no computador. **Feito.**
4. Logo mostra o estado do robô (pausado, ligado, trabalhando, precisa de você), igual em todas as páginas e na tela da fila. **Feito.**

**Saída:** o logo anima no painel quando há tarefa rodando e para quando não há, no claro e no escuro.

#### Detalhes técnicos
- Animação CSS nos olhos da marca (`painel/marca/`), respeitando `prefers-reduced-motion`.
- Estado do robô numa fonte só: `painel/estado_robo.mjs` (`estadoRobo()`, `barraEstadoHtml()`, `tituloAba()`, `CSS_ESTADO`), usado por todas as páginas do painel (inclusive Gráficos, pela barra injetada) e pela tela da fila (importada dinamicamente; sem a pasta `painel/`, a tela mostra o botão Voltar simples). Prioridade: trabalhando > precisa de você > ligado > pausado.
- Trabalhando = status da fila "rodando" com PID vivo, ou rodada do gerente em andamento (marcador `local/gerente/RODANDO-<apelido>` com o PID, gravado e apagado por `rodadaProjeto`; PID morto não conta). Pausado = arquivo `PAUSAR` da fila e `PAUSAR-<apelido>` em todos os projetos com gerente. Próxima rodada = regra do gerente (8h do dia útil, ou 30 min após a última rodada com a fila vazia).
- Número de "esperando você" (igual nas duas telas) = itens "Esperando" dos CONTROLE.md + tarefas `[~]`/`[!]` da fila + perguntas do gerente de hoje. As aprovações das sessões (ganchos) ficam só na seção da visão geral; a visão geral explica a diferença.
- Título da aba: "● Trabalhando — PainelRobô", "(N) PainelRobô" ou "PainelRobô". Clicar no logo abre o resumo do gerente (caixa de seleção + rótulo, sem script): agora, decisões de hoje com o porquê, custo do dia e Pausar/Ligar por projeto.
- Modelo visual copiado do desenho aprovado; tema escuro troca só fundo, borda e texto. Conferência por prints em `local/prints/logo-estados/`.

### Fase 5 — Conferência no GitHub: feita (18/12/2026)

Para que serve: garantir que cada entrega mexe só no que foi combinado e que a fila do computador vira pedidos no GitHub sozinha.

1. O GitHub recusa a entrega que mexer em arquivos fora do combinado no pedido. **Feito.**
2. As tarefas da fila do computador viram pedidos no GitHub, sem eu copiar nada (marque "Nuvem: sim" na tarefa). **Feito.**

**Saída:** uma entrega que mexe fora do combinado é recusada, e uma tarefa da fila aparece sozinha como pedido no GitHub.

#### Detalhes técnicos
- Check `escopo` (`.github/workflows/escopo.yml` + `ferramentas/conferir_escopo.mjs`) compara os arquivos do PR com o `Escopo:` da issue ligada (branch `painelrobo/issue-N` ou "Fecha #N"); sem issue ou sem escopo, passa.
- `ferramentas/fila_para_issues.mjs`: simulação por padrão; `--criar` cria as issues das tarefas com `Nuvem: sim`.
- Para valer de verdade, o check `escopo` precisa ser obrigatório na proteção da `main` (configuração do GitHub, só o dono liga).

### Fase 6 — Tela nova e moderna: feita (18/12/2026)

Para que serve: deixar o painel mais bonito e rápido, no mesmo padrão visual dos outros painéis do dono.

1. Primeiro, uma parte que só lê os dados e entrega para a tela. **Feito.**
2. Depois, a tela nova, no desenho já aprovado. Montada em `/novo`, ao lado da atual. **Feito.**
   - Atualização sem recarregar a página (18/12/2026): só números e listas são trocados; seções abertas, rolagem e Chat_IA ficam; pausa quando você está usando a tela. **Feito.**
3. Abre em menos de 2 segundos. **Feito.**
4. Já vem com o logo dos 4 estados e o chat com o robô. **Feito.**
5. Telas que faltavam do desenho: Atividade, Plano do dia e a fila completa (com lições), também no celular de 390 px. **Feito.**
6. Auditoria do front corrigida (menu de projetos por cima de tudo, Gráficos e fases novos, app instalável, uma regra só para "esperando", modo simples, celular e acessibilidade). **Feito.**
7. Trocar a tela atual pela nova: o dono disse "pode trocar" em 18/12/2026. A tela nova é a principal; a antiga fica guardada em /antigo (e /antigo/p/<projeto>) e volta a ser a principal se existir o arquivo local/painel/TELA-ANTIGA. **Feito.**
8. Cartões móveis e regulaveis (18/12/2026): segurar no título e arrastar (os outros deslizam na hora), alça no canto para altura e largura (1 ou 2 colunas), minimizar, "Voltar ao padrão"; o layout fica salvo por página em `local/painel/layouts.json` e vale em qualquer janela. No celular: uma coluna, arrasta e minimiza (sem mudar tamanho). **Feito.** Ajuste (18/12/2026): duas colunas explícitas (`col` 1 ou 2 por cartão; cartão largo é faixa própria); ao arrastar, o cartão sai do fluxo e só um lugar reservado anda entre as colunas, então a grade não se reorganiza no meio do movimento; layout antigo (sem `col`) é convertido alternando as colunas. **Feito.**

**Saída:** a tela nova mostra tudo o que o painel de hoje mostra, com o logo e o chat, e abre em menos de 2 segundos.

#### Detalhes técnicos
- API local somente leitura; front em HTML/CSS puro, no design system aprovado em 17/12/2026.
- Rotas novas, só GET, no mesmo servidor: `/novo` (visão geral), `/novo/p/<apelido>` (projeto), `/novo/robo` (fila) e `/novo.css` (estilo, com cache). As telas atuais não mudaram.
- Os dados saem das mesmas funções da tela atual: `dadosGeral()` e `dadosProjeto()` em `painel/gerar_painel.mjs` (a tela atual passou a usá-las também). A visão geral guarda o git e o GitHub por 20 s em memória; com o guardado quente a página abre em cerca de 0,1 s.
- `painel/novo.mjs` monta o HTML; `painel/app/novo.css` traz as cores, fontes, espaços e cantos do design system (claro e escuro, pelo mesmo seletor de tema); a barra de cima é a `barraEstadoHtml` (logo dos 4 estados e botão do chat).
- **Auditoria do front (18/12/2026):** (1) a faixa animada da barra tem recorte próprio (`.eststripe-box`), a barra não corta mais o menu `.nv-sel`, que abre por cima de tudo (z-index 50); (2) `/novo/p/<apelido>/graficos` (`paginaNovoGraficos`): a página do projeto entra num iframe da mesma origem (`/p/<apelido>/graficos?embutido=1`, sem barra velha nem selo) ao lado das fases com percentual; (3) o service worker registra e fica "activated" no Chrome (não reproduzimos o erro; endurecido: registro depois do `load`, `updateViaCache:'none'`, aviso claro no console se falhar; o erro típico vem de uma consulta ao `/sw.js` enquanto o painel reinicia) e `/favicon.ico` não dá mais 404; (4) regra única em `painel/estado_robo.mjs` (`est.itens`, `est.esperando` = suas, `est.total`, `est.porProjeto`, `textoPar`): suas = CONTROLE.md + perguntas do gerente + cartões do chat + aprovações das sessões; total = suas + fila [~]/[!]; (5)(6) sem bolinhas; o menu abre sob a barra inteira; (7) chave própria `painel-novo-modo`, padrão simples; linha técnica e "como foi contado" na classe `tec`; (8) `details.rec` é o visual único de recolher/expandir (Pronto e Decisões de hoje); (9) até 600 px: topo com logo, contador e botão "Menu" (caixa de seleção, sem script, `#nv-mt`) com tudo dentro; (10) alvos de toque de 44 px no celular; (11) nada passa da largura; (12) escala de letras 12/14/16/20/28; (13) contraste AA medido por script nos dois temas, Tab/Enter/Esc no menu de projetos e no chat.
- **Regra do app instalável:** o service worker não guarda cópia de nada (só permite instalar e mostra avisos; `skipWaiting` e `clients.claim`; apaga caches antigos); arquivos de visual com `?v=<versão>` (`painel/versao.mjs`: hash do HEAD + data dos arquivos + hora da partida), imutáveis só com a versão certa e `no-store` sem ela; `GET /versao.json`; rodapé "versão DD/MM HH:MM"; faixa "Versão nova disponível — atualizar".
- Testes em `painel/novo.test.mjs`: 3 rotas, tema, projeto sem CONTROLE.md e sem logo, nenhum POST novo, escape de HTML.
- Atividade: `/novo/atividade` e `/novo/p/<apelido>/atividade` (`paginaNovoAtividade`, reaproveita `lerAtividade`, `filtrar`, `itensAlerta` e `blocoSessoes` de `painel/atividade.mjs`).
- Plano do dia: `planoDoDiaHtml` (página do projeto) e `resumoPlanosHtml` (visão geral), com `lerTrabalhoDoDia` e `resumoDoDia`/`lerDecisoes`. "Pôr na fila" e "Agora não" são links para a tela da fila (8770, com token); só "Pausar/Ligar gerente" usa o POST /acao/gerente que já existia.
- Fila: `lerLicoes()` em `painel/robo.mjs` lê só DESCOBERTAS.md e estado/descobertas_pendentes.json; Pausar, Nova tarefa e Aprovar levam à 8770. No celular a tabela da fila vira cartões. Nenhum POST novo.
- Diferenças restantes do desenho: o robô e as lições vêm com o texto da fila real; a árvore de sessões usa o bloco já existente (mesmo texto da tela atual).

### Fase 7 — Robô na VPS: vai fazer, com a assinatura Max (decidido 18/12/2026); espera o OK para mexer no servidor

Para que serve: o robô fica ligado 24 horas num servidor alugado (VPS), e o dono fala com ele pelo chat do próprio painel, no computador e no celular.

**Situação:** em 18/12/2026 o dono decidiu fazer, usando a própria assinatura Max (não chave de API), sabendo que é zona cinzenta e aceitando o risco. No fim do dia ele escolheu a **VPS atual** (em vez de uma nova), onde já rodam outros sistemas dele. Por isso o robô **não mexe em nada do que já existe lá**: tem usuário próprio, sem root e sem sudo, e o acesso é só pelo Tailscale. A página do que ele decide e faz foi atualizada (fica fora do repositório). Nada é feito no servidor antes do OK dele.

Travas obrigatórias:
- Token oficial para scripts (`claude setup-token`), guardado só no arquivo de segredos do servidor; nunca no repositório nem no chat. O próprio dono cola o token no servidor.
- Não comer a cota do dono: teto diário de uso do robô; modelos mais baratos primeiro (regra de economia); nos dias úteis, das 8h às 19h, só o essencial; à noite, de madrugada e no fim de semana, o pesado.
- Se o token for recusado, a cota acabar ou houver bloqueio: o robô para na hora, avisa pelo Chat_IA e pelo painel, e não tenta de novo sozinho (só volta com "Retomar" ou token novo).
- Plano B: o painel e o robô do computador do dono continuam funcionando como hoje.
- Segurança: acesso só por Tailscale (computador e celular do dono), nada exposto na internet, nenhum dado de cliente, isolado dos outros sistemas: usuário próprio sem root, sem pasta em comum, nada instalado no sistema, com limite de memória e CPU.

1. Painel, gerente, fila e chat rodando 24 horas, com cópias dos projetos baixadas do GitHub.
2. Acesso fechado por VPN privada: só o computador e o celular do dono.
3. Nenhum dado de cliente no servidor.
4. Isolado dos outros sistemas que já rodam na VPS: usuário próprio sem root, tudo dentro da pasta dele, sem mexer em pacotes, servidor web, firewall, bancos ou containers que já existem.
5. **Parada obrigatória antes de subir:** uma página só, em linguagem simples (primeira versão entregue em 18/12/2026; segunda, com a assinatura Max, também em 18/12/2026). **Feito.** A página tem:
   - o que as regras da Anthropic dizem sobre usar a assinatura num servidor ligado 24 horas (com a fonte oficial);
   - VPS atual isolada ou VPS nova, com o custo de cada uma;
   - o passo a passo do que o dono precisa fazer.
   Nada vai para o servidor sem o OK do dono.
6. Depois que o servidor estiver no ar: fechar o que a Fase 8 deixou pendente (ícone e instalação no celular; avisos com o app fechado, com chaves VAPID).

**Saída:** o painel abre pela VPN no computador e no celular, com o robô trabalhando mesmo com o computador desligado.

#### Detalhes técnicos
- VPN: Tailscale. O painel escuta só no endereço do Tailscale; nenhuma porta nova aberta para a internet.
- Usuário `painelrobo` sem root e fora do grupo do Docker (esse grupo equivale a root). Node e Claude Code dentro da pasta dele. Roda como serviço do próprio usuário (systemd --user, com linger), com teto de memória (1,5 GB) e de CPU (1).
- Antes de qualquer instalação: olhada só de leitura (sistema, memória e disco livres), mostrada ao dono.
- Projetos: clones de leitura dos repositórios; a fila trabalha em `.trabalho/` dentro da pasta do usuário.
- Credencial: token da assinatura (`CLAUDE_CODE_OAUTH_TOKEN`, gerado por `claude setup-token`), num arquivo de segredos na pasta do usuário do robô, só legível por ele. Erro de autenticação ou de limite de uso grava um arquivo de "parado" e para a fila, o gerente e o chat até o dono retomar.

#### Lista de conferência da VPS (critério de aceite, escrito antes de instalar)
Junta os itens 3 e 4 acima. Pronta para o fim de semana: só leitura até o OK do dono; nada é feito no servidor antes. Cada linha tem de dar "sim" para a Fase 7 ser dada como pronta.

Antes (só leitura, mostrado ao dono):
- [ ] Anotado o que já roda na VPS (serviços, containers, portas abertas, servidor web, bancos), memória e disco livres. Essa lista é a "foto de antes".
- [ ] Há folga para o teto do robô (1,5 GB de memória, 1 CPU) sem faltar para os outros sistemas.

Isolamento (nada do que já existe é tocado):
- [ ] Usuário `painelrobo` próprio: sem root, sem sudo, fora do grupo do Docker.
- [ ] Tudo dentro da pasta desse usuário (Node, Claude Code, clones, `.trabalho/`, segredos, logs). Nenhuma pasta em comum com outros usuários ou sistemas.
- [ ] Nenhum pacote do sistema instalado, atualizado ou removido (sem apt, sem dnf).
- [ ] Servidor web, firewall, bancos e containers que já existem: sem nenhuma alteração (configuração, portas, regras, reinício).
- [ ] Roda como serviço do próprio usuário (systemd --user, com linger), com teto de 1,5 GB de memória e 1 CPU.
- [ ] Painel escuta só no endereço do Tailscale; nenhuma porta nova aberta para a internet.
- [ ] Arquivo de segredos legível só pelo `painelrobo`; token nunca no repositório nem no chat.

Nenhum dado de cliente:
- [ ] Só entram os repositórios públicos/do projeto por clone de leitura; nenhum arquivo, banco, backup ou `.env` de cliente é copiado.
- [ ] Busca no servidor por nomes de arquivo, bancos e dumps de cliente não acha nada na pasta do `painelrobo`.
- [ ] O verificador do repositório passa nos clones (nada pessoal no git).

Depois (comparar com a "foto de antes"):
- [ ] A lista de serviços, containers, portas, servidor web e firewall é idêntica à de antes, só com o serviço novo do robô a mais.
- [ ] Os outros sistemas continuam respondendo como antes.
- [ ] Teste do plano B: painel e robô do computador do dono seguem funcionando.
- [ ] Teste de parada: com token recusado, o robô para e avisa, e não tenta de novo sozinho.

Se qualquer linha der "não": parar, desfazer só o que o `painelrobo` criou (apagar a pasta e o serviço dele) e avisar o dono.

### Fase 8 — App instalável: computador feito; celular depois da VPS

Para que serve: abrir o PainelRobô como um aplicativo, com ícone próprio, no computador e no celular.

1. Ícone no computador, janela própria sem a barra do navegador, nome "PainelRobô" e o logo como ícone. **Feito.**
2. Já com a tela nova e o chat (o app abre em `/novo`). **Feito.**
3. Avisos na tela do computador quando o robô precisar do dono, terminar algo ou travar (enquanto o app ou o navegador estiver aberto). **Feito.**
4. README explicando como instalar, em linguagem simples. **Feito.**
5. Ícone e instalação no celular: depois da VPS (Fase 7).
6. Avisos no celular e com o app fechado (Web Push): depois da VPS (Fase 7).

**Saída:** o dono instala o app pelo navegador, no computador e no celular, e recebe os avisos.

#### Detalhes técnicos
- Computador (feito): `/app.webmanifest` (start_url `/novo`, display standalone), ícones PNG em `painel/app/icones/` (gerados uma vez por `ferramentas/gerar_icones.mjs`), `/sw.js` (sem cache nenhum; ver "Regra do app instalável" na Fase 6).
- Avisos locais: a página consulta `GET /avisos.json?desde=<ms>` a cada 60 s (só leitura; título, projeto e quando; vem do registro do chat) e mostra Notification; o botão pede permissão só com clique. CSP das páginas `/novo` com `manifest-src 'self'` e `worker-src 'self'`. Código em `painel/app.mjs`, testes em `painel/app.test.mjs`.
- **Pendente da Fase 7:** Web Push de verdade (aviso no celular com o app fechado) precisa do servidor na VPS, com chaves VAPID e a VPN (Tailscale); o app no celular também só depois disso.

> Vigia do painel (18/12/2026): `painel/vigia.mjs` confere 7 defeitos a cada 1 h e mostra no cartão "Alertas do painel". Primeira versão: só avisa (e registra o que o painel já corrige ao mostrar); liberar pasta e rodar o gerente sozinhos ficam para depois.

### Fase 9 — Painel confiável (o painel confere a realidade): em andamento

Para que serve: o painel não pode confiar só no que as sessões escrevem. Ele confere sozinho o que de fato aconteceu (git, PRs juntados, CI, atividade real) e tira o que já foi resolvido.

1. Gerente sem estourar as voltas: o pedido leva a lista de arquivos, no máximo 4 leituras, limite de 16 voltas; rodada que falha não apaga o plano bom (entrega 53). **Feito.**
2. Gerente que não trava em "RODANDO": entregas num arquivo próprio, sem ciclo de importação (entrega 61). **Feito.**
3. Pastas do gerente liberadas sozinhas (trabalho já na main) e tarefa esperando na fila em vez de recusada (entrega 58). **Feito.**
4. Empurrador que não repete item já feito (entrega 56). **Feito.**
5. Gerente a cada 2 horas e proposta/pergunta resolvida sai da tela (entrega 59). **Feito.** Substituído pela ronda do item 7.
6. "Trabalhando agora" confere o git: linha já na main vai para "Pronto"; sem atividade há mais de 1 h vira "parado?" (entrega 57). **Feito.**
7. Ronda a cada 30 minutos, todos os dias, sem IA quando nada mudou, passando para 1 hora perto do limite de uso (PR 65). Pronta em branch, **ainda não juntada**: falta juntar com a main (conflito só na lista de testes) e rodar todos os testes.
   - Partes que ainda não existem: tentar de novo uma vez a tarefa travada; empurrar sessão parada há mais de 30 min ou PR pronto sem juntar; responder perguntas simples na ronda sem IA; aviso curto no Chat_IA só quando depender do dono; fila com menos de 2 itens chama a rodada com IA.
8. Tarefa só com arquivo que existe: o chat e a ronda do gerente conferem o escopo antes de pôr na fila (PRs 80 e 85). **Feito.**
9. "Trabalhando agora" pela atividade real: pastas de trabalho, sessões e fila (PR 64). Pronta em branch, **ainda não juntada**.
10. CI do último commit da main no painel (entrega 60). **Feito.**
11. Vigia do painel: confere 9 defeitos a cada 1 hora e lista em "Alertas do painel" (entrega 62). **Feito** (primeira versão: só avisa e registra o que é seguro).
12. Guia para outra pessoa começar do zero (docs/COMECAR.md, entrega 63). **Feito.**
13. Andamento com barras vivas, caminho crítico (PERT/CPM) e hora final: bloco no painel web (primeiro de toda página de projeto, lido de `local/progresso/painel.json` de cada projeto) e painel lateral do Claude (`ferramentas/painel-lateral`). Só leitura (PRs 77 a 84). **Feito.**
14. Andamento que se atualiza sozinho: `ferramentas/andamento_auto.mjs` lê a fila do robô e o estado dele a cada 30 s; tarefa travada vira "precisa de você" com o motivo (PR 81). **Feito.**
15. Pastas de trabalho já juntadas saem da tabela "Em andamento" e viram "N pastas para limpar" (PR 83). **Feito.**

**Saída:** o painel mostra a realidade (o que roda, o que parou, o que já foi resolvido) sem depender de alguém lembrar de apagar uma linha.

## 8. Fora do escopo

- Juntar PRs sozinho.
- Guardar dados reais de clientes ou credenciais no repositório.
- Substituir a revisão humana em decisões de negócio, jurídicas ou de segurança. Por enquanto (decisão de 18/12/2026), as entregas de segurança passam por um segundo Claude, sem o contexto do primeiro, antes de juntar; a revisão humana dessas entregas fica para antes do piloto.
- Descartado por agora (18/12/2026): Telegram, app de bandeja do Windows e app nativo de celular. O chat fica dentro do próprio painel.

## 9. Ideias para depois (sem ordem)

- **Robô na nuvem nos outros projetos,** depois que o piloto neste repositório der certo.
- **Projeto de exemplo já organizado** (plano em fases, CONTROLE.md, PERGUNTAS.md), para quem baixar o PainelRobô ter um modelo.

- **Andon:** a mesma falha duas vezes na mesma área para a área e chama a pessoa; indicadores de primeira passada sem retrabalho, tempo de ciclo contra espera e Pareto dos motivos de exceção.
- **Custo visível:** ler a saída `stream-json` do Claude (linha do tempo, ferramentas, limite de uso); orçamento por tarefa e por dia com avisos em 50%, 80% e 100%.
- **Caminho crítico:** grafo de dependências da fila, com ciclos e dependências ausentes apontados, e "o que destrava mais coisas" no topo.
- **Revisor independente em todas as entregas:** hoje só as de segurança passam pelo segundo Claude; estender a todas, com nota e rubrica.
- **Página de novidades** (o que mudou em cada versão): depois do piloto (decidido em 18/12/2026).
- **Paralelismo seguro:** uma `git worktree` por tarefa (já é o padrão: `.trabalho/<tarefa>`), com várias tarefas ao mesmo tempo quando áreas e escopos não se cruzam.
- **Para qualquer pessoa:** instalação em um comando, inicialização automática em Windows, Mac e Linux, documentação em inglês.
