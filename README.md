<p align="center">
  <img src="painel/marca/painelrobo-horizontal.svg" alt="PainelRobô" height="56">
</p>

<p align="center"><b>Um painel robotizado para quem toca vários projetos com o Claude Code ao mesmo tempo.</b><br>
Mostra o que está acontecendo em cada projeto e executa uma fila de tarefas sozinho, uma por vez, com travas
de segurança e revisão humana: no seu computador ou na nuvem do GitHub.</p>

<p align="center">Node puro · sem dependências · Windows, Mac e Linux · licença MIT</p>

---

## O que o PainelRobô faz

| | O que é | Onde fica |
|---|---|---|
| 🖥️ **Painel** | Uma tela no navegador com todos os seus projetos: o que espera por você, alertas, quem está trabalhando agora, o que ficou pronto, fases do plano e gráficos. Uma visão geral junta tudo. | `painel/` |
| ⚙️ **Fila de tarefas** | A parte automática: executa tarefas uma de cada vez, cada uma num Claude novo (`claude -p`), com escopo, limites de tempo e de arquivos e revisão sua antes de qualquer envio. Tem tela própria. | `robo/` |
| ☁️ **Na nuvem** | A mesma ideia no GitHub Actions: uma issue com a etiqueta `painelrobo` vira um PR para você revisar, sem o computador ligado. | `.github/workflows/` |
| 🪝 **Ganchos** | Anotam o que cada sessão e subagente do Claude Code está fazendo (início, fim, aprovação pendente, push, PR, merge) para o painel mostrar. Nunca anotam conteúdo, senhas ou comandos completos. | `ganchos/` |

**Princípios:** você decide (nada é enviado sem a sua revisão) · o painel só lê · nada pessoal no
repositório · quem executa o trabalho é o próprio Claude Code, com a **sua** conta · o plano completo está
em [PLANO_MESTRE.md](PLANO_MESTRE.md).

## Começar em 3 minutos

> **Outra pessoa, outro computador, primeira vez?** Siga o passo a passo em [docs/COMECAR.md](docs/COMECAR.md).

Precisa de **Node 20+**, **git** e do **Claude Code** instalado e logado (`claude` funcionando no terminal).
Opcional: o **gh** (GitHub CLI) logado, para o painel mostrar PRs e CI.

```sh
git clone https://github.com/nilojrdf-tech/painel-robo.git PainelRobo
cd PainelRobo
node ferramentas/preparar.mjs     # cria a pasta local/ (fora do git) e liga o verificador
npm test                          # tudo tem que passar
npm start                         # liga o painel e a fila de tarefas
```

Abra **http://127.0.0.1:8766** (painel) e **http://127.0.0.1:8770** (fila de tarefas). Os dois só escutam
no próprio computador. A fila de tarefas **começa pausada**: nada roda até você clicar em **Ativar**.

> No `npm test`, um teste aparece como **pulado** ("gitleaks baixado no projeto acha segredo") até você rodar
> `npm run baixar-gitleaks` (veja [Segurança do repositório](#segurança-do-repositório)). Os outros têm que
> passar todos.

## ⚠️ Antes de ativar a fila de tarefas

**A fila faz o Claude executar comandos no seu computador sozinho**, sem você olhar cada um. Use só em
projetos que você conhece e que estão no git. As travas que existem:

- **Escopo:** cada tarefa diz quais arquivos pode mudar (`Escopo:`). Um gancho barra a edição fora dele na
  hora, e o commit é conferido no fim. Vale o **caminho real**: pasta que é link ou junção para fora, link
  solto, `..`, `docs.` (o Windows tira o ponto), nome curto 8.3 e fluxo do NTFS (`a.txt:x`) contam como fora.
  Maiúsculas: sem diferença no Windows e no macOS; no Linux, diferença conta.
- **Limites** de arquivos, tempo e turnos por tarefa, conforme a prioridade. Estourou: a tarefa para e sai
  um relatório.
- **Comandos destrutivos barrados** (`robo/guarda_comandos.mjs`): `push --force`, `reset --hard`, `clean -f`,
  `rm -r`, `DROP`… e, nas tarefas da fila, qualquer `git push` e merge de PR.
- **Commit só local:** a tarefa trabalha numa branch e para esperando você. **Nada é enviado sozinho**:
  push, PR e merge são seus. O exemplo de configuração já vem com `"permitirEnvio": false`.
- **Começa pausada:** o `preparar` cria o arquivo `PAUSAR`.
- **O painel só lê:** nunca faz checkout, merge, push, commit nem apaga nada. A única coisa que ele grava é
  o `git fetch` a cada 5 minutos (dá para desligar por projeto).

**Cada pessoa usa a própria conta do Claude.** O PainelRobô não guarda nem repassa credenciais: ele chama o
`claude` já instalado e logado na sua máquina. O custo e os limites são da sua conta.

## Configurar

Tudo o que é seu fica em **`local/`** e **nunca vai para o repositório**:

| Em `local/` | Para quê |
|---|---|
| `projetos.json` | os projetos do painel (o `_leia` dentro dele explica cada campo) |
| `logos/` | os logos dos projetos (PNG, SVG ou JPG; versão clara e escura) |
| `robo/config.json` | configuração da fila de tarefas |
| `robo/robo_settings.json` | permissões que o Claude recebe nas tarefas |
| `robo/FILA_ATUAL.md`, `robo/DESCOBERTAS.md`, `robo/estado/`, `robo/diario/` | a fila, as lições aprovadas, o estado e o diário |
| `atividade/` | os eventos gravados pelos ganchos (`eventos.jsonl`) |
| `progresso/` | o progresso de cada subagente (uma linha: `etapa 3 de 7 \| o que faz`) |
| `ferramentas/gitleaks/` | o gitleaks baixado por `npm run baixar-gitleaks` |
| `termos-proibidos.txt` | palavras que o verificador barra (nomes de clientes, seu usuário…) |
| `ganchos-settings.json` | o bloco de ganchos pronto para o Claude Code, com o caminho desta pasta |

Passos:

1. **Projetos:** em `local/projetos.json`, troque os dois projetos de exemplo pelos seus (`pasta` = caminho
   absoluto). Opcional por projeto: um `CONTROLE.md` ([exemplo](exemplos/CONTROLE.exemplo.md)) e uma página
   de gráficos ([exemplo](exemplos/graficos.exemplo.html)).
2. **Fila de tarefas:** em `local/robo/config.json`, ponha em `projetos` cada projeto em que a fila pode
   trabalhar, com a pasta de trabalho (`<projeto>/.trabalho`) e a de progresso (`<projeto>/local/progresso`).
   Veja [A fila de tarefas](#a-fila-de-tarefas).
3. **Ganchos (opcional, recomendado):** no painel, na seção "Sessões do Claude", clique em "Ligar ganchos de
   atividade" e confirme. O painel guarda antes uma cópia da sua configuração do Claude Code em `local/ganchos`,
   só acrescenta as entradas do PainelRobô, e "Desligar" devolve o arquivo exatamente como era. (Também dá para
   copiar à mão o bloco `"hooks"` de `local/ganchos-settings.json` para o `~/.claude/settings.json`.)

   **O que os ganchos gravam** (só em `local/atividade`, neste computador): quando cada sessão do Claude começa e
   termina, em que pasta, quando um ajudante começa e termina, e quando o Claude está esperando você.
   **O que nunca gravam:** o que você escreve, o conteúdo dos arquivos, senhas, chaves ou o comando completo.
   Nada sai do computador.

Outros lugares, por variável de ambiente: `PAINEL_PROJETOS`, `PAINEL_PORTA`, `PAINEL_ROBO`,
`PAINEL_ROBO_DADOS`, `PAINEL_ATIVIDADE`, `PAINEL_PROGRESSO`, `ROBO_DADOS`, `ROBO_PORTA`, `ATIVIDADE_DIR`.

## Ligar e desligar

| Sistema | Ligar agora | Ligar junto com o computador |
|---|---|---|
| **Todos** | `npm start` (painel e fila juntos; `Ctrl+C` desliga) | — |
| **Windows** | dois cliques em `iniciar.vbs` (sem janela) | `powershell -NoProfile -ExecutionPolicy Bypass -File ferramentas\inicio-windows.ps1` (tarefa agendada ao entrar no Windows; `-Remover` desfaz) |
| **Mac** | `sh iniciar.sh` | Ajustes do Sistema → Geral → Itens de Início, ou um LaunchAgent que rode `iniciar.sh` |
| **Linux** | `sh iniciar.sh` | `crontab -e` e a linha `@reboot sh /caminho/do/PainelRobo/iniciar.sh` |

Só uma das partes: `npm run painel` ou `npm run robo`. Portas: `PAINEL_PORTA` (padrão 8766) e `ROBO_PORTA`
(padrão 8770), ou o bloco `"painel": { "porta": … }` do `projetos.json`.

**Abrir de outro aparelho (celular, por exemplo):** só pela rede privada do Tailscale e **com senha**. Ligue com `PAINEL_TAILSCALE_IP=100.x.y.z`; o painel cria a senha em `local/painel/senha-rede.txt` (ou use `PAINEL_SENHA_REDE`). Sem senha válida o endereço de fora não abre. A tela do robô (porta 8770) nunca é aberta para fora; o que dá para fazer de longe (pausar a fila, pôr proposta na fila) é feito pelos botões do painel. Passo a passo e limites: `docs/REDE_PRIVADA.md`.

## Empurrador

Quando uma sessão do Claude Code tenta parar, o empurrador olha a fila do projeto (plano, `CONTROLE.md` e o trabalho do dia do gerente). Se achar um item que não depende de você, ele não deixa parar e diz: "Continue com o próximo item: …". Assim você não precisa ficar mandando a sessão continuar.

**Quando deixa parar:** a fila acabou; o que sobrou depende de você (dinheiro, servidor ou produção, dado real de cliente, senhas e chaves, LGPD, apagar coisas, ou uma pessoa/palavra da sua lista); a última mensagem da sessão termina com uma pergunta para você; ou a sessão já foi empurrada vezes demais (no máximo 3 vezes seguidas no mesmo item e 8 no total; depois de 30 minutos parada, a conta zera).

**Como ligar:** ele vem junto com o botão dos ganchos (seção "Sessões do Claude"), que instala o gancho de parada. Em cada projeto, ponha `"empurrador": true` no `local/projetos.json`; sem isso ele nunca empurra. A lista de pessoas e palavras que contam como "depende de você" fica no topo do mesmo arquivo:

```json
{ "empurrador": { "pessoas": ["Nome"], "palavras": ["contrato"] }, "projetos": [ … ] }
```

**Registros:** cada decisão vira uma linha em `local/empurrador/empurroes.jsonl` (hora, projeto, 8 primeiros caracteres da sessão, empurrou ou deixou, motivo e o item). Nunca grava o conteúdo da conversa. A contagem de cada sessão fica em `local/empurrador/sessoes/`. Tudo fora do git.

**Como desligar:** troque para `"empurrador": false` (ou tire a linha) no projeto, ou use "Desligar" no botão dos ganchos. Se der qualquer erro, o empurrador deixa a sessão parar normalmente.

## Chat com o robô

Na barra de cima de todas as páginas do painel há o botão **Chat_IA**. Ele abre um painel à direita (sem sair da página). Na visão geral a conversa é sobre todos os projetos; na página de um projeto, sobre aquele projeto.

**No celular (largura até 600 px):** o Chat_IA abre em tela cheia, com cabeçalho e botão **Fechar** grandes, lista de mensagens rolando e a caixa de texto fixa embaixo (sempre visível, mesmo com o teclado aberto: o painel acompanha a altura visível da tela). Botões com pelo menos 48 px e texto do campo em 16 px (o iPhone não dá zoom). No computador continua igual.

**Conversa:** ele lê o plano, o `CONTROLE.md`, as perguntas, a fila, o trabalho do dia do gerente e (se der) os PRs de hoje, e responde em português simples.

**Ordens (etapa 2):** se você der uma ordem ("vou ficar 2 horas fora, toque o projeto"), ele primeiro responde com um resumo de 2 linhas do que vai fazer e depois age, avisando o resultado de cada coisa. Ele só usa as peças que já existem.

**Avisos sozinho (etapa 3):** o robô escreve no chat do projeto, sem você perguntar e sem chamar o Claude (custo zero), quando: terminou algo (tarefa da fila concluída, rodada do gerente que pôs tarefas na fila, PR juntado); algo travou (tarefa em `[!]` com o motivo, gerente parou por limite ou por "travou 2 vezes", erro na rodada); uma sessão parou (o empurrador deixou parar porque o que resta depende de você, ou por limite; sessão sem resposta); ou precisa de você (item novo em "Esperando por você", pergunta do gerente, cartão esperando há mais de 2 horas). Uma conferência por minuto, feita pelo próprio painel (funciona sem nenhuma página aberta).
- Nunca avisa duas vezes a mesma coisa (`local/chat/avisados.json`). Ao ligar pela primeira vez, o que já era velho (mais de 12 horas) ou já estava lá não vira aviso.
- No máximo 10 avisos por projeto por hora; o resto vira uma linha "e mais N coisas — veja no painel".
- No botão **Chat_IA** aparece uma bolinha âmbar com o número de mensagens do robô que você ainda não leu. Ela some quando você abre o chat (a última leitura fica em `local/chat/lidos.json`). Na visão geral o número soma todos os projetos.
- Na caixa de mensagem, **Enter** envia e **Shift+Enter** pula linha.
- **Para desligar os avisos:** crie o arquivo `local/chat/AVISOS-DESLIGADOS` (pode ficar vazio). Apague o arquivo para ligar de novo.

O que ele faz **sozinho**:
- põe uma tarefa de baixo risco na fila (teste, documentação, plano, painel, conserto pequeno; até 5 arquivos; sem banco; só nas pastas `.trabalho/gerente-*`; no máximo 10 por dia por projeto; fila pausada não recebe);
- anota uma **ordem com validade** ("por 2 horas", no máximo 12 h): ela aparece no painel ("Valendo até 15:40: ...") e, enquanto vale, as sessões do projeto são empurradas a seguir;
- **"pare"** / "pausar": pausa o gerente e o empurrador daquele projeto; **"pode seguir"** / "retomar" religa. Essas mensagens curtas valem na hora, sem chamar o Claude (na visão geral, valem para todos os projetos);
- responde uma pergunta simples do `local/PERGUNTAS.md` e anota no `CONTROLE.md`;
- **prepara uma mensagem pronta** para uma pessoa (a lista fica em `local/projetos.json`, chave `pessoas`: `[{ "nome", "projeto", "papel", "assuntos": [...] }]`; fora do git). Ele só prepara o texto, com o botão **Copiar**; quem envia é você. Se não souber a quem mandar, ele pergunta.

O que **pede confirmação** (aparece um cartão com a ação descrita e os botões **Confirmar** e **Cancelar**; vale 24 horas e só se decide uma vez): dinheiro, servidor e subida, senhas e chaves, dado real de cliente, apagar algo sem volta, banco/migração, mexer no painel em uso (reiniciar, portas 8766 e 8770) e qualquer tarefa que não seja de baixo risco. **Escrever "sim" no chat nunca confirma nada**: só o botão.

**Resposta automática (ação "responder"):** só vira decisão no `CONTROLE.md` se a pergunta está **pendente no projeto certo** (itens de "Esperando", `local/PERGUNTAS.md` ou trabalho do dia do gerente, ainda não resolvido). Recusa pergunta que não existe, de outro projeto ou já respondida; assunto sensível vira cartão de confirmação; vale o mesmo teto diário do gerente (10 respostas por projeto e dia, contadas juntas). Recusada, a resposta **não** é apresentada como decisão: o aviso diz "Não anotei a resposta (nada foi decidido)" e o registro em `decisoes.jsonl` fica como "não respondeu (chat)".

**Envio sem perder mensagem:** o texto só sai do campo depois que o painel confirma que aceitou. Se a conversa está ocupada (409) ou deu erro ao gravar (500), a tela avisa "sua mensagem NÃO foi enviada" e o texto continua no campo. Sem JavaScript o formulário simples funciona (sucesso: redirecionamento 303; falha: página com o aviso e o seu texto para copiar).

Tudo fica registrado com o motivo em `local/chat/registro.jsonl` (e as tarefas postas, também em `local/gerente/decisoes.jsonl`).

**Onde guarda:** a conversa inteira em `local/chat/<projeto>.jsonl` (visão geral: `geral.jsonl`), mais o resumo do que foi combinado (`.resumo.md`) e um registro de cada pergunta e resposta (`registro.jsonl`). Fica fora do git. Para o Claude vão só as 8 mensagens mais recentes e o resumo.

**Custo:** usa a sua assinatura do Claude (como o gerente), modelo do nível "padrão" (Sonnet; ver "Economia de IA"). O painel mostra o custo estimado do dia no topo da conversa. Uma pergunta por vez.

**Só no seu computador:** o painel só escuta em 127.0.0.1; o envio da mensagem só vale vindo da própria página.

## Vigia do painel

A cada 1 hora (e ao abrir o painel, se o resultado tiver mais de 10 min) o painel confere sozinho os próprios defeitos em todos os projetos e lista no cartão "Alertas do painel": trabalho parado ou já na main, pergunta/proposta já resolvida, gerente parado ou com erro, pasta de trabalho já na main, tarefa da fila com arquivo inexistente, tarefa travada ou recusada e painel mais velho que a main. Só lê; o que é seguro (linha já na main, pergunta resolvida) o painel já esconde e fica em `local/painel/vigia-feito.jsonl`; o resto vira alerta com sugestão. Código: `painel/vigia.mjs`.

## Economia de IA

O robô escolhe sozinho a opção **mais barata que dá conta** de cada trabalho, para gastar menos da cota do plano (limite de 5 horas) sem perder qualidade onde importa.

| Nível | Modelo (padrão) | Esforço | Para quê |
| --- | --- | --- | --- |
| sem IA | nenhum | — | rotina: regras fixas, não chama o Claude |
| leve | Haiku | low | resumir logs, triagem de avisos, resumo curto do fim do dia (sem editar código) |
| padrão | Sonnet | medium | tarefas comuns da fila (telas, consertos, testes) e a conversa do Chat_IA |
| forte | Opus | high | planejamento do gerente (1ª rodada do dia), tarefas **críticas** (segurança, banco, migração, separação entre empresas, LGPD, senha, ou prioridade CRITICA) e quando o padrão **falhou uma vez** |

- **Sobe de nível com motivo:** tarefa comum roda no padrão. Se ela travar (ou o Claude der erro), a próxima tentativa roda no forte e o diário da tarefa registra "subiu para forte: falhou no padrão em <data>". Tarefa crítica já começa no forte. As rodadas extras do gerente no mesmo dia rodam no padrão.
- **Esforço:** o Claude Code desta máquina aceita `--effort low|medium|high|xhigh|max` (conferido no `claude --help`), então o esforço é passado de verdade. Se uma versão futura não aceitar, ponha `"passarEsforco": false` no arquivo de configuração: o campo continua guardado e só deixa de ir para o Claude.
- **Contra desperdício:** a fila manda só a tarefa, o escopo, os ajustes pedidos e as lições da área (nunca o projeto inteiro); o Chat_IA manda as 8 mensagens mais recentes, o resumo e um contexto curto (até 9000 caracteres). Cada nível tem limite de voltas (`--max-turns`) e de minutos; passou do tempo, o processo é encerrado. Na fila vale o **menor** entre a tolerância da prioridade e o limite do nível.
- **O que roda sem IA:** checagens de rotina; conferir se uma entrega entrou (git); limpar avisos resolvidos; rodar testes; ler o status e traduzir para o Modo Simples; o Stop hook do empurrador; os avisos do chat; e as perguntas de status do Chat_IA ("o que está rodando?", "o que espera por mim?", "quanto gastou hoje?"), que saem marcadas "(respondido sem IA)".
- **Onde trocar tudo:** um arquivo só, `local/modelos.json` (fora do git). Modelo, esforço, turnos e minutos de cada nível, o mapa tarefa → nível e a **meta diária** (`metaDiariaUSD`). Sem o arquivo valem os padrões; um exemplo está em `docs/modelos.exemplo.json`. As variáveis `CHAT_MODELO` e `GERENTE_MODELO` ainda valem por cima, se existirem.
- **No painel:** a aba **Fila de tarefas** (`/robo`) tem o bloco **Gasto de IA**: quanto gastou em cada um dos últimos 7 dias, quantas chamadas em cada nível, e qual modelo e esforço rodou em cada tarefa da fila. Passou da meta do dia: aviso âmbar. Os valores são estimativas (o custo que o Claude informa); servem para comparar dias. O registro fica em `local/gasto.jsonl`. A fila passou a rodar com `--output-format json` só para ler o custo.
- **Meta sugerida: US$ 8 por dia.** Nos dados reais de 18/12 o gerente (16 rodadas) e o chat somaram cerca de US$ 5; com a regra, cerca de US$ 3,3; o resto da meta é folga para as tarefas da fila, que ainda não tinham custo medido.

## Painel lateral

Um painel ao lado da conversa com o Claude mostra o andamento das tarefas (azul = trabalhando, azul claro = fila, laranja = precisa de você), com o Geral % e a hora final. Passo a passo em [docs/PAINEL-LATERAL.md](docs/PAINEL-LATERAL.md); o painel está em `ferramentas/painel-lateral/` e um exemplo de dados em `exemplos/painel-lateral/`.

O `painel.json` é gerado por `ferramentas/andamento_auto.mjs` a partir da fila do robô, na mesma pasta de dados que o painel lê (`PAINEL_ROBO_DADOS`, `robo.dados` do `projetos.json`, senão `ROBO_DADOS`, senão `local/robo`). `[ ]` = fila; só a tarefa em que o robô (vivo) está = trabalhando; `[~]` = aguardando revisão (laranja, sua vez); `[!]` = travada; `[x]` = concluída. Se a fila ou um JSON não puder ser lido, o último `painel.json` fica, com `"desatualizado": true` e o aviso "dados desatualizados: motivo" na tela.

## Tela nova (agora a principal)

Uma tela nova, no desenho aprovado (cores claro e escuro, fontes e cantos do design system), já com o logo dos 4 estados do robô e o botão do chat. Ela roda ao lado da atual, no mesmo servidor; nada mudou nas telas de sempre.

- Visão geral: `http://127.0.0.1:8766/novo`
- Um projeto: `http://127.0.0.1:8766/novo/p/<apelido>` (o apelido é o do projetos.json)
- Fila do robô: `http://127.0.0.1:8766/novo/robo` (tarefa atual, fila, diário de hoje e lições em quarentena)
- Gráficos e fases: `http://127.0.0.1:8766/novo/p/<apelido>/graficos` (a página de gráficos do projeto dentro do layout novo, com as fases e o percentual)
- Atividade das sessões: `http://127.0.0.1:8766/novo/atividade` (ou só de um projeto: `/novo/p/<apelido>/atividade`): aprovações pendentes, alertas, árvore de sessões e subagentes, sem resposta e terminados hoje
- Plano do dia: dentro da página de cada projeto (`/novo/p/<apelido>#gerente`) e, na visão geral, um resumo por projeto

Pausar a fila, criar tarefa, aprovar lição, Pôr na fila e Agora não ficam na tela do robô (porta 8770, que tem a senha da sessão): na tela nova são botões que levam até lá. Só "Pausar/Ligar gerente" age aqui, pelo botão que já existia.

Mostra os mesmos dados da tela atual, só leitura. Vale também no celular (a janela estreita vira uma coluna). O botão do tema (◐ ☀ ☾) e o "Modo simples / Detalhes técnicos" funcionam igual.

**Como voltar:** é só abrir o endereço de sempre (`http://127.0.0.1:8766/`). Trocar a tela atual pela nova é decisão do dono, depois de testar.

**Quanto está "esperando":** os números são sempre o mesmo par, "4 suas, 8 no total". "Suas" = o que só você decide (itens "Esperando" dos CONTROLE.md, perguntas do gerente, cartões do chat e aprovações das sessões). "No total" soma as tarefas da fila esperando revisão ou travadas. A tela abre no modo simples; os detalhes técnicos (repositório, branch, CI e como cada percentual foi contado) ficam no botão "Detalhes técnicos".

## Arrumar os cartões

Na tela nova (visão geral, cada projeto e a fila do robô) os cartões são seus:

- **Mover:** segure no título do cartão e arraste. A tela tem duas colunas fixas (cartão largo ocupa uma faixa de largura total entre elas). Enquanto você arrasta, o cartão fica solto na ponta do mouse e só um quadro tracejado (o lugar dele) anda entre as colunas; os outros cartões não trocam de coluna nem de lado, só descem ou sobem um pouco dentro da própria coluna. Ao soltar, o cartão entra no quadro. Um clique simples continua abrindo e fechando as seções. Pelo teclado: Tab até o título do cartão, Enter pega, setas cima e baixo movem na coluna, esquerda e direita trocam de coluna, Enter solta, Esc cancela.
- **Tamanho:** alça no canto de baixo à direita (altura na hora; largura de 1 ou 2 colunas vale ao soltar, com um contorno tracejado avisando). O que não cabe rola dentro do cartão.
- **Minimizar:** botão no canto de cima do cartão; fica só o título.
- **Lembrar:** a arrumação (ordem, coluna 1 ou 2, tamanho, minimizado) é guardada por página em `local/painel/layouts.json` (fora do git; arrumação antiga, sem coluna, abre normalmente) e vale em qualquer janela, no navegador ou no app. "Voltar ao padrão" (no fim da página) apaga a arrumação daquela página.
- **Celular:** uma coluna só; dá para arrastar pelo título e minimizar, mas não mudar o tamanho.

## Uma tela só

Só existe a tela nova: http://127.0.0.1:8766/novo (o endereço `/` leva para ela). Os endereços antigos (`/antigo`, `/robo`, `/p/<projeto>`) só redirecionam para a tela nova.

## Instalar o PainelRobô como app

O PainelRobô pode virar um aplicativo, com ícone próprio e janela sem a barra do navegador. Ele abre a tela nova (`/novo`), já com o chat.

**No computador (Chrome ou Edge):**
1. Deixe o painel ligado e abra `http://127.0.0.1:8766/novo`.
2. Na barra de endereço, clique no ícone de instalar (um monitor com uma seta) e em "Instalar".
3. O ícone "PainelRobô" aparece no menu Iniciar e na área de trabalho.

**Avisos na tela:** na barra de cima, clique em "Ligar avisos na tela" e permita. Quando o robô precisar de você, terminar algo ou travar, o Windows mostra um aviso; clicar nele abre o projeto. Os avisos chegam enquanto o app ou o navegador estiver aberto. Para parar, clique de novo no botão.

**Sem internet ou com o painel desligado:** o app não guarda cópia de nada: com o painel desligado ele só mostra que não conseguiu abrir. Isso é de propósito, para o ícone **nunca** abrir uma versão antiga.

**Atualização sem recarregar (`painel/atualizar_parcial.mjs`):** a cada 30 s (60 s na tela nova, 10 s na fila do robô) a tela busca a mesma página e troca só o que mudou. O que está aberto ou fechado, a rolagem, o foco e o Chat_IA não mudam. Com o chat aberto, texto digitado, caixa ou menu abertos, a atualização pausa e o contador diz "atualização pausada (você está usando a tela)". Se algo der errado, recarrega só quando é seguro e volta com os mesmos itens abertos e a mesma posição. Sem JavaScript, o `<noscript>` ainda recarrega.

**Como conferir a versão:** no pé de qualquer página da tela nova aparece, discreto, "versão DD/MM HH:MM" (data e hora da última entrega juntada). Quando o painel é reiniciado com uma versão mais nova do que a da janela aberta, aparece no topo a faixa "Versão nova disponível" com o botão "Atualizar" (recarrega com um clique). O número da versão também vai no endereço dos arquivos de visual (`/novo.css?v=...`), por isso o navegador nunca usa um arquivo antigo.

**Como reinstalar o app (se um dia precisar):** no Edge, abra `edge://apps` (no Chrome, `chrome://apps`), clique com o botão direito em "PainelRobô" e escolha "Desinstalar". Depois abra `http://127.0.0.1:8766/novo` e instale de novo (passo 2 acima). Não precisa limpar nada do navegador.

**No celular (depois da VPS):** ainda não dá. Quando o robô estiver na VPS, o celular entra pela VPN privada (Tailscale), abre o endereço do painel no Chrome e escolhe "Adicionar à tela inicial". Os avisos com o app fechado também só vêm depois da VPS.

## Usar

### O painel

| Página | O que mostra |
|---|---|
| **Visão geral** (`/`) | um cartão por projeto: pendências, PRs abertos, CI, último commit e a fila de tarefas |
| **Projeto** (`/p/<apelido>`) | Esperando por você, Alertas, Trabalhando agora (sessões e subagentes do Claude), tarefas da fila deste projeto, Em andamento, Pronto e Fases do plano |
| **Gráficos** (`/p/<apelido>/graficos`) | a página de gráficos do projeto, se houver |
| **Fila de tarefas** (`/robo`) | o estado da fila e a tela dela |

- **Modo simples** (padrão): tudo em português comum; os detalhes técnicos ficam no botão **Detalhes técnicos**.
- **Temas claro e escuro**, seguindo o computador. Funciona no celular.
- **Identidade visual:** marca, cores e fontes em [painel/marca/IDENTIDADE.md](painel/marca/IDENTIDADE.md).
  A marca do topo pisca os olhos só quando a fila está trabalhando; quem liga "reduzir movimento" vê a marca
  parada. As fontes vêm do próprio painel, sem internet.

Mais detalhes (o que o painel lê, como acrescentar projeto, pasta particular, sessão de controle por
projeto): [painel/LEIA-ME.md](painel/LEIA-ME.md).

### A fila de tarefas

A fila fica em `local/robo/FILA_ATUAL.md` e dá para editar pela tela:

```
- [ ] T3 | MEDIA | Area: api | Depende: T2 | Projeto: loja | Pasta: carrinho | Escopo: src/api/**, tests/** | descrição da tarefa
```

- **Estados:** `[ ]` pendente · `[~]` commit pronto, esperando revisão · `[!]` travou · `[x]` concluída.
- **Prioridade:** `CRITICA` > `ALTA` > `MEDIA` > `NORMAL` > `BAIXA`; no empate, vale a ordem da fila.
- **Dentro de cada projeto (recomendado):** com `projetos` no `config.json`, cada projeto tem a sua pasta de
  trabalho e a de progresso:

  ```json
  "projetos": {
    "loja": { "trabalho": "C:/projetos/loja/.trabalho", "progresso": "C:/projetos/loja/local/progresso" }
  }
  ```

  A tarefa diz `Projeto: loja | Pasta: carrinho` e é executada em `C:/projetos/loja/.trabalho/carrinho`
  (de preferência uma `git worktree` numa branch própria). A fila recusa tarefa sem `Projeto:`, projeto fora
  da lista, nome de pasta com barra ou `..` e atalhos que apontam para fora do `.trabalho`. Sem `projetos`,
  vale o modo antigo (pastas direto na `pastaBase`).
- **Opcionais:** `Escopo:` (caminhos que podem mudar), `MaxArquivos: N`, `Merge: main`, `Permite: caminho`.

Na tela da fila: **Ativar / Pausar**, criar e reordenar tarefas, ver a prontidão de cada uma, **revisar o
diff** e *devolver com um ajuste*, e aprovar as **lições** que o PainelRobô propõe (ficam em quarentena até
você aprovar). Quando o commit de uma tarefa chega à branch principal, ela é concluída sozinha e libera as
que dependiam dela. Para ver a ordem sem executar nada: `npm run simular`.

**Uma execução por vez:** antes de ler a fila ou escolher qualquer tarefa, o robô cria (de forma atômica) a trava
`estado/robo_executando.lock` na pasta de dados, com pid, hora e um sinal único, e renova o batimento dela a cada
30 s. Se outra instância já roda, ele escreve `já há um robô executando (pid N); saindo` e sai com código 0, sem mexer
na fila nem no status. Trava de processo vivo nunca é tomada; a de processo morto (queda, kill, falta de luz) é
recuperada na próxima execução. Mesmo sem batimento recente, um PID vivo mantém a trava; se o sistema reutilizar o PID,
pode ser necessária uma verificação manual. A trava é solta em saída normal, erro, Ctrl+C e SIGTERM.

**`--simular` não tem efeitos:** não grava nada (nem `estado/settings_efetivo.json`, nem pastas, status, diário ou
progresso) e não pega nem solta a trava, então pode rodar ao lado de um robô real sem atrapalhá-lo.

Campos do `config.json`: veja `robo/config.mjs` (todos têm padrão). Os principais: `pastaBase`, `projetos`,
`porta`, `tolerancias` (por prioridade: `minutos`, `maxArquivos`, `rodadasVigia`, `maxTurnos`),
`maxAguardandoHumano`, `exigencias`, `instrucoesProjeto`, `permitirEnvio`, `somenteTela` (só mostra, não
executa nada) e `detectarMergeMinutos`.

### PainelRobô na nuvem (GitHub Actions) — em construção

Uma tarefa também pode rodar **no próprio GitHub**, sem o seu computador ligado: você abre uma issue, põe a
etiqueta **`painelrobo`** (Sonnet) ou **`painelrobo-opus`** (Opus), e o PainelRobô faz a tarefa numa branch
`painelrobo/issue-N`, roda os testes e o verificador e abre um PR para você revisar. O arquivo é
[`.github/workflows/painelrobo-nuvem.yml`](.github/workflows/painelrobo-nuvem.yml)
(`anthropics/claude-code-action@v1`). Num comentário de issue ou PR, `@claude` também chama o Claude
([`claude.yml`](.github/workflows/claude.yml)).

Para ligar (uma vez, pelo dono do repositório):

1. No Claude Code, dentro do repositório: `/install-github-app`. Ele instala o app do Claude e guarda o
   token da **sua assinatura** como segredo `CLAUDE_CODE_OAUTH_TOKEN`. (Se preferir cobrança por uso, crie
   `ANTHROPIC_API_KEY` e troque a linha de autenticação do arquivo.) **Nunca** ponha o token num arquivo,
   numa issue ou num chat.
2. Crie as etiquetas `painelrobo` e `painelrobo-opus` em Issues.
3. Proteja a `main`: PR obrigatório e o check `verificar` verde antes de juntar.

Travas: uma tarefa por vez, 30 minutos no máximo, 40 turnos, só as ferramentas listadas no arquivo e nunca
envio para a `main`. **Cuidado:** o texto da issue vira instrução para o Claude. Só quem tem permissão de
escrita no repositório consegue ligar o PainelRobô na nuvem, e o GitHub não entrega o segredo a PRs de forks;
mesmo assim, nunca escreva dados de clientes numa issue de repositório público.

Teste de ponta a ponta feito em 18/12/2026: o robô abriu este PR sozinho.

## Segurança do repositório

O repositório é público. O **verificador** (`ferramentas/verificar.mjs`) roda **antes de cada commit** e
**no CI a cada push e PR**, e barra o envio, dizendo o porquê, quando acha:

- arquivo que é local (qualquer coisa de `local/`, fila, lições, eventos, `projetos.json` de verdade…);
- pasta de usuário (`C:\Users\...`, `/home/...`), CNPJ, CPF ou e-mail;
- qualquer termo do seu `local/termos-proibidos.txt` (no CI: o segredo `TERMOS_PROIBIDOS` do repositório),
  inclusive no nome e no e-mail de quem assina os commits;
- segredos, pelo **gitleaks**.

**Sem Docker:** `npm run baixar-gitleaks` baixa uma versão fixa do gitleaks (soma SHA-256 conferida) para
`local/ferramentas/gitleaks/`, sem instalar nada no sistema. Ordem que o verificador usa: esse, depois o
`gitleaks` do PATH e, por último, o Docker. Sem nenhum dos três, ele **não** acusa segredo por engano: barra
com "gitleaks indisponível" e diz como resolver (para seguir assim mesmo, uma vez:
`VERIFICAR_SEM_GITLEAKS=1 git commit ...`).

**Para não expor o seu e-mail nos commits**, no GitHub: *Settings → Emails →* marque **Keep my email
addresses private** e **Block command line pushes that expose my email**, e use no git o endereço
`…@users.noreply.github.com` que aparece ali.

### Como conferir que o verificador barra dado pessoal

Numa pasta de trabalho, crie um arquivo de teste com dados **inventados**: um CPF (11 números com pontos e
traço), um e-mail de um provedor que não existe e um caminho `C:\Users\<alguém>\...`. Faça `git add` e
`git commit`. O resultado esperado:

```
VERIFICADOR: commit barrado (3 problema(s)):
  - teste-dado-pessoal.txt: pasta de usuário do Windows (C:\U…)
  - teste-dado-pessoal.txt: CPF (123.…)
  - teste-dado-pessoal.txt: e-mail (fula…)
```

O commit não acontece. A mensagem mostra só o começo do dado, para não espalhá-lo de novo. No fim:
`git reset teste-dado-pessoal.txt` e apague o arquivo.

## Contribuir: da mudança ao PR

A `main` é **protegida**: tudo entra por PR, com o check `verificar` verde. A mudança é feita numa pasta de
trabalho em `.trabalho/` (fora do git), e a pasta principal fica limpa e em uso pelo painel e pela fila.

```sh
# 1. uma vez só, na pasta do projeto (o "preparar" já faz o primeiro)
git config core.hooksPath .githooks
npm run baixar-gitleaks

# 2. pasta de trabalho com uma branch nova, a partir da main do GitHub
git fetch origin
git worktree add .trabalho/minha-mudanca -b minha-mudanca origin/main
cd .trabalho/minha-mudanca

# 3. edite, rode os testes (tudo tem que passar) e faça o commit (o verificador roda sozinho)
npm test
git add -A
git commit -m "o que mudou"

# 4. envie e abra o PR
git push -u origin minha-mudanca
```

5. No GitHub, abra o PR. O CI roda o verificador (com o histórico inteiro), o gitleaks e os testes. Com tudo
   verde, junte com **Rebase and merge** (mantém o autor de cada commit).
6. Depois, na pasta principal: `git pull --ff-only`, `git worktree remove .trabalho/minha-mudanca` e
   `git branch -d minha-mudanca`.
7. Se a mudança for no painel ou na fila, religue o que mudou (veja [Ligar e desligar](#ligar-e-desligar)).

Se o verificador barrar, tire o dado e repita o commit; **nunca** use `--no-verify`. Para conferir tudo,
inclusive o histórico: `npm run verificar`.

## Conferência do escopo

- Na issue, escreva uma linha `Escopo: pasta/**, arquivo.md` (padrões separados por vírgula).
- Quando a entrega (PR) for ligada a essa issue (branch `painelrobo/issue-N` ou `Fecha #N`), o GitHub confere os arquivos mudados. Se algum estiver fora do escopo, a conferência `escopo` falha e a entrega é recusada. Sem `Escopo:`, não há o que conferir. Arquivo que é link para fora da pasta do checkout também é recusado.
- Na fila local, marque a tarefa com `Nuvem: sim` (e, se quiser, `Modelo: opus`). Então rode `node ferramentas/fila_para_issues.mjs`: ele só **mostra** as issues que criaria (simulação). Com `--criar` ele cria de verdade (precisa do `gh` logado) e grava `Issue: #N` na linha da tarefa.

## Testes

`npm test` roda os testes da fila de tarefas (repositórios git temporários, portas livres e um Claude falso:
não gasta cota nem mexe nos seus projetos), do painel, dos ganchos e do verificador.

## Inspirações

Ideias estudadas (só a leitura do código; a implementação aqui é própria):

- o laço "Ralph" (um agente novo por tarefa, com o estado no disco): [frankbria/ralph-claude-code](https://github.com/frankbria/ralph-claude-code) e [snarktank/ralph](https://github.com/snarktank/ralph);
- a captura de lições com `LEARNED:`: [AvivK5498/The-Claude-Protocol](https://github.com/AvivK5498/The-Claude-Protocol);
- gestão de projetos: tolerâncias e relatório de exceção (PRINCE2), limite de WIP (Kanban/TOC),
  prontidão antes de executar (Last Planner) e precedência (PERT/CPM).

## Licença

[MIT](LICENSE).
