# Exemplo do painel lateral

`painel.exemplo.json` é um `painel.json` de mentira, no formato que o painel lateral lê.

Para ver na prática: copie para `local/progresso/painel.json`, instale o painel (`ferramentas/painel-lateral/LEIA-ME.md`) e abra uma conversa do Claude.

Campos principais: `tarefas[]` (`nome`, `percentual`, `situacao`: `trabalhando`, `fila` ou `dono` (laranja, precisa de você), `estado`, `previsao`, `critica`), `marcos[]` (hora final), `concluidas` e `geral`.
Geral = (concluidas × 100 + soma dos percentuais visíveis) ÷ (concluidas + visíveis). Tudo explicado em `docs/PAINEL-LATERAL.md`.
