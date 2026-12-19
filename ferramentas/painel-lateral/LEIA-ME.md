# Painel lateral de andamento (mod do Claude)

Painel que fica **na lateral da sessão do Claude**, ao lado da conversa, e mostra as tarefas do PainelRobô com
barras, percentuais, previsão e a hora prevista de término. Relê `local/progresso/painel.json` a cada 5 s. Só lê.

Ordem na tela: 1) a hora final em negrito ("TERMINA POR VOLTA DE HH:MM"), 2) os contadores com a barra geral, 3) PRECISO DE VOCÊ (laranja), 4) TRABALHANDO AGORA (barra azul pulsando), 5) PRÓXIMAS (3) e "+ N na fila". Uma linha por tarefa.

## Instalar num computador (casa ou trabalho)
1. Copie esta pasta `painel-lateral` para `%USERPROFILE%\.claude\dev-mods\<id da sessão>\painel-andamento\`
   (ou abra o Claude com `claude --plugin-dir <esta pasta>`).
2. Em `hooks/register.tsx`, troque `PASTA_DO_PROJETO` (constante `ARQUIVO`) pela pasta do PainelRobô neste computador.
3. Confira: `claude plugin validate <pasta>`.

## Atualizar a lista
A lista é calculada pelo caminho crítico: escreva as tarefas em `local/progresso/andamento-fonte.json`
(com `duracao` em minutos que faltam e `depende_de`) e rode `node ferramentas/andamento_pert.mjs`.
Ele ordena, renumera, marca o ⚡, calcula a folga e os marcos e grava o `painel.json`.
