# Painel lateral de andamento

Um painel que fica **ao lado da conversa com o Claude** e mostra, de relance, o que está sendo feito, o que está na fila e o que precisa de você. Ele só **lê** um arquivo (`local/progresso/painel.json`) a cada 5 segundos. Não controla nada.

## Cores

| Cor | Significa |
|---|---|
| Azul forte, pulsando | alguém está trabalhando nisso agora |
| Azul claro | está na fila, esperando |
| Laranja | **precisa de você** (decisão, ou tarefa travada) |

O topo mostra a **hora final estimada** e o **Geral %**. As tarefas vêm ordenadas pelo caminho crítico (PERT/CPM): o que atrasaria o fim de tudo vem primeiro, com ⚡.

## Peças

- **O painel (mod do Claude):** `ferramentas/painel-lateral/`. Instalação no `LEIA-ME.md` dessa pasta.
- **Quem gera o `painel.json`:**
  - `ferramentas/andamento_auto.mjs`: lê a fila do robô do PainelRobô e as tarefas escritas à mão em `local/progresso/andamento-fonte.json`.
  - `ferramentas/andamento_progresso.mjs`: genérico, para qualquer projeto. Lê arquivos `<nome>.txt` de progresso e o mesmo `andamento-fonte.json`.
- **Exemplo de dados:** `exemplos/painel-lateral/painel.exemplo.json`.

## Como o `andamento_progresso.mjs` funciona

```
node ferramentas/andamento_progresso.mjs            # uma vez
node ferramentas/andamento_progresso.mjs --loop     # a cada 30 s
node ferramentas/andamento_progresso.mjs --so-calcular   # só mostra, não grava
```

A pasta de progresso é `--progresso <pasta>`, ou a variável `PROGRESSO_DIR`, ou `local/progresso`.

**Tarefas automáticas:** cada `<nome>.txt` cuja última linha é `etapa N de M | texto`. O percentual é N/M, no máximo 90 até o texto dizer "pronto" ou "concluído" (aí a tarefa sai da lista). Escrever "travou" ou "bloqueada" deixa a tarefa laranja.

**Tarefas à mão:** `andamento-fonte.json`, com `tarefas` (`id`, `nome`, `situacao`, `duracao` em minutos que faltam, `depende_de`), `automaticas` (nome e duração total por pasta; `"ignorar": true` esconde) e `concluidas_base` (quantas já terminaram antes).

## Regras que evitam erros reais

1. **O Geral conta as concluídas.** Tarefa pronta sai da lista, mas continua valendo:
   `geral = (concluidas × 100 + soma dos percentuais visíveis) ÷ (concluidas + visíveis)`.
   O gerador grava `concluidas` e `geral` no `painel.json`. Sem isso o Geral despenca quando a lista esvazia.
2. **Uma frente de trabalho = um único id.** Não crie tarefa à mão para algo que já tem arquivo de progresso automático.
3. **Arquivo de progresso velho** (de dias anteriores) não é "travado". Marque como `"ignorar": true` ou apague ao fechar o dia.
4. **"Sem novidade há 45 min" só vale para tarefa que está rodando.** Teste longo precisa escrever uma linha de progresso a cada passo.
5. **A hora final tem de refletir o que falta de verdade**, inclusive tarefas longas em segundo plano. Tarefa `adiada` fica no fim e não entra na conta.
6. **Ordem:** o que trabalha agora e está no caminho crítico vem primeiro.
7. **Conferência:** depois de mexer no gerador rode `node --test ferramentas/andamento_progresso.test.mjs` e abra o `painel.json`: sem duplicatas, sem tarefa pronta, `concluidas` presente, `geral` coerente.

## Privacidade

A pasta `local/` não vai para o GitHub. O `painel.json` e o `andamento-fonte.json` ficam lá. O que está em `exemplos/` é só de mentira.
