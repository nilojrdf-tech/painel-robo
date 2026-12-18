# PainelRobô

O PainelRobô, painel e fila de tarefas, para quem trabalha com várias sessões do Claude Code ao mesmo tempo. A identidade é **calma, precisa e sinalizadora**: fundo claro e neutro, texto escuro, e só três cores que dizem alguma coisa: verde (anda), âmbar (espera você) e vermelho (alerta).

## A marca

A marca é **a cabeça de um robô que também é um painel**:

- **A cabeça** (quadrado de cantos arredondados, cor `ink`) é o painel.
- **Os dois olhos são luzes de estado:** o esquerdo verde (`brand-bright`, a fila de tarefas está ativa) e o direito âmbar (`amber`, há algo esperando você). São as duas cores que a pessoa mais vê no produto.
- **A boca é a fila:** três segmentos curtos, dois acesos e um apagado (`ink-muted`), ou seja, uma fila andando.
- **A antena** termina numa luz verde: o PainelRobô está ligado.

Versões (grupo **Logos**):

| Arquivo | Quando usar |
|---|---|
| `painelrobo-marca.svg` | ícone sozinho sobre fundo claro (favicon, seletor de projetos, atalho) |
| `painelrobo-marca-escuro.svg` | ícone sobre fundo escuro (tema escuro) |
| `painelrobo-horizontal.svg` | ícone + nome, no topo do painel, tema claro |
| `painelrobo-horizontal-escuro.svg` | ícone + nome, tema escuro |

Regras: área livre em volta da marca de pelo menos 1/4 da altura do ícone; tamanho mínimo 16px (favicon) e 28px no seletor; nunca mudar as cores dos olhos, girar, esticar ou pôr sombra. No nome, **"Painel"** fica em `ink` e **"Robô"** em `brand`, sem espaço entre as palavras, sempre com o acento.

## Voz e conteúdo

- **Português simples e curto.** Frases que dizem o que fazer: "Esperando por você", "Responda sim ou não", "Nada rodando agora".
- **O painel informa, não comemora:** sem pontos de exclamação, sem "com sucesso".
- **Número antes de adjetivo:** "3 alertas", "etapa 4 de 6", "há 12 min".
- **Nomes técnicos em `mono`:** pastas, branches, commits e portas (`.trabalho/front`, `main`, `8766`).

## Fundamentos visuais

- **Cores (tokens em `tokens.json`):** a página usa `surface-100`, os cartões `surface-200` com borda `line` de 1px. **Bordas, não sombras.**
- **Cores de estado, sempre com o mesmo sentido:**
  - verde `brand` / `brand-soft`: ativo, pronto, CI verde;
  - âmbar `amber` / `amber-soft` com texto `amber-ink`: esperando você, decisão;
  - vermelho `alert` / `alert-soft`: alerta (push fora do controle, CI vermelho, duas sessões na mesma pasta);
  - cinza `ink-muted`: parado, terminado, sem novidade.
  Nunca use verde ou vermelho só como decoração. O âmbar puro (`amber`) é só preenchimento: o texto âmbar é sempre `amber-ink`.
- **Tipografia:** títulos em **Space Grotesk** (`display`, `h1`, `h2`), texto em **Inter** (`body`, `small`, `label`), caminhos e código em **JetBrains Mono** (`mono`). As três vêm do Google Fonts; sem elas, cai para a fonte do sistema.
- **Espaço:** grade de 4px (`space-1` a `space-8`). Cartão com `space-4` por dentro, blocos separados por `space-6`.
- **Cantos:** `radius-sm` em botões e campos, `radius-md` em cartões e no seletor, `radius-pill` em selos de estado e barras de progresso.
- **Contraste:** todo texto passa de 4,5:1 nos dois temas sobre os fundos indicados no uso de cada token.

## Iconografia

Ícones lineares simples, traço de 1,5 a 2px, cantos arredondados, sempre na cor do texto ao lado. Um ícone só quando ajuda a ler mais rápido (estado, ação); nunca enfeite. Os logos dos projetos acompanhados aparecem em quadrado de `radius-md`; projeto sem logo mostra a inicial num quadrado da cor dele.

## Componentes do painel (guia)

- **Seletor de projetos:** retângulo `surface-200`, borda `line`, `radius-md`; logo 28px, nome em `label`/`body`, pendências em `small` `amber-ink`, seta à direita.
- **Selo de estado:** `radius-pill`, `label`, fundo `*-soft` e texto da cor do estado.
- **Bloco "Esperando por você":** fundo `amber-soft`, sempre o primeiro da página.
- **Faixa de alerta:** fundo `alert-soft`, texto `alert`, uma linha por alerta.
- **Barra de progresso:** trilho `surface-300`, preenchimento `brand`, `radius-pill`, com "etapa X de Y" em `small`.
