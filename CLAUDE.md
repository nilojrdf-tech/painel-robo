# Regras deste projeto

- Este projeto é **só o Painel Robô**: o painel, o robô e os ganchos. Não trate de nenhum outro projeto aqui.
- O painel **lê** outros projetos só para mostrar (eventos, progresso, fases). Nunca opine, decida ou altere nada deles.
- Se perguntarem sobre outro projeto, responda: "isso é da sessão daquele projeto".
- Nada fora da pasta do projeto:
  - pastas de trabalho das tarefas em `.trabalho/<tarefa>`;
  - cópias e arquivados em `.arquivo/`;
  - dados pessoais, logs, progresso e eventos em `local/`.
  - Essas três pastas são ignoradas pelo git.
- O repositório é público. Nada pessoal vai para o git. O verificador (`ferramentas/verificar.mjs`) roda antes de cada commit; nunca pule o gancho.
- O robô só faz commit local; nunca push nem merge.
- Responda em português do Brasil, simples e curto.
