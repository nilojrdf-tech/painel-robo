# Começar do zero (outra pessoa, outro computador)

Guia para quem nunca usou o PainelRobô. Windows, passo a passo. Leva uns 20 minutos.

**O que ele faz, em uma frase:** mostra numa tela do navegador o que está acontecendo nos seus projetos
(sessões do Claude Code, PRs, o que espera por você). O painel só **lê**: não muda nada nos seus projetos.

## 1. Instale os programas

1. **Node 20 ou mais novo**: https://nodejs.org (versão LTS). Confira no terminal: `node -v`.
2. **Git**: https://git-scm.com. Confira: `git --version`.
3. **Claude Code**, já logado na sua conta (`claude` funciona no terminal).
4. **gh** (GitHub CLI), logado com `gh auth login`. É opcional: sem ele o painel não mostra PRs nem CI.

## 2. Baixe o PainelRobô

No terminal (PowerShell), numa pasta sua, por exemplo `C:\projetos`:

```powershell
git clone https://github.com/nilojrdf-tech/painel-robo.git PainelRobo
cd PainelRobo
node ferramentas/preparar.mjs
npm test
```

O `preparar` cria a pasta `local/` com arquivos de exemplo. O `npm test` tem que terminar sem erro (um teste
"pulado" do gitleaks é normal).

## 3. Diga quais são os seus projetos

Abra `local\projetos.json` no Bloco de Notas. Ele vem com dois projetos de exemplo ("Loja Exemplo" e
"App Exemplo"). Troque pelos seus. Um projeto mínimo:

```json
{
  "nome": "MeuProjeto",
  "apelido": "meuprojeto",
  "pasta": "C:/projetos/MeuProjeto",
  "github": "seu-usuario/meuprojeto"
}
```

- `apelido`: curto, minúsculo, sem espaço. Vira o endereço `/novo/p/meuprojeto`.
- `pasta`: a pasta do projeto (que é um repositório git). Use `/` no caminho.
- `github`: `usuario/repositorio`; pode ficar `""`.
- O `_leia` no topo do arquivo explica os outros campos. Salvou? O painel relê sozinho.

## 4. Ligue o painel

```powershell
npm run painel
```

Deixe esse terminal aberto (`Ctrl+C` desliga). Abra no navegador: **http://127.0.0.1:8766/**.
Se a porta estiver ocupada: `$env:PAINEL_PORTA=8780; npm run painel`.

**Ligar sozinho quando o Windows abrir** (opcional):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ferramentas\inicio-windows.ps1
```

Para desfazer, o mesmo comando com `-Remover`. Sem janela, agora: dois cliques em `iniciar.vbs`.

## 5. Ligue os ganchos (para ver as sessões do Claude)

Ganchos são pequenos avisos do Claude Code ("uma sessão começou", "terminou", "está esperando você").
Anotam só isso, em `local/atividade/`, no seu computador. **Nunca** gravam o que você escreve, arquivos,
senhas ou comandos completos. Funcionam para **todos** os seus projetos de uma vez, não precisa instalar em
cada um.

No painel, na seção "Sessões do Claude", clique em **Ligar ganchos de atividade** e confirme. O painel guarda
uma cópia da sua configuração do Claude Code e só acrescenta as linhas dele. **Desligar** devolve tudo como
era. Depois, abra uma sessão nova do Claude Code num projeto seu: ela aparece em "Trabalhando agora".

## 6. Instale como app (opcional)

No **Edge**, com o painel ligado, abra http://127.0.0.1:8766/novo. Menu **...** > **Aplicativos** >
**Instalar este site como um aplicativo**. O ícone aparece no menu Iniciar.

## Onde fica cada coisa

| Pasta | O que é | Vai para o git? |
|---|---|---|
| `local/` | **tudo seu**: `projetos.json`, logos, fila, eventos, conversas do chat, arrumação das telas | Não |
| `.trabalho/` | pastas de trabalho das tarefas (se um dia usar a fila ou o gerente) | Não |
| `.arquivo/` | cópias e arquivados | Não |
| `painel/`, `robo/`, `ganchos/`, `ferramentas/`, `docs/`, `exemplos/` | o programa | Sim |

**Nunca vão para o git:** nomes de pessoas e de projetos seus, e-mails, caminhos do seu computador, senhas.
O verificador (`ferramentas/verificar.mjs`) barra isso antes de cada commit; não pule o gancho. Se for mexer
no código, leia "Contribuir" no README. Para só usar, você não precisa fazer commit de nada.

## O que é opcional (e gasta a sua assinatura do Claude)

O painel sozinho (passos 1 a 5) **não gasta nada** do Claude. Estes recursos chamam o Claude e usam a **sua**
assinatura, e só funcionam se você ligar:

- **Fila de tarefas / robô** (porta 8770, `npm run robo` ou `npm start`): executa tarefas sozinho, uma por
  vez. Começa **pausada**; só roda depois de você clicar em **Ativar**. Leia "Antes de ativar a fila" no README.
- **Gerente** (`"gerente": true` num projeto): propõe o plano do dia.
- **Chat_IA**: responde perguntas sobre os projetos.

Quer só olhar? Fique no painel e não ligue nada disso.

## Como atualizar

```powershell
cd C:\projetos\PainelRobo
git pull --ff-only
npm test
```

Depois reinicie: `Ctrl+C` no terminal do painel e `npm run painel` de novo (se usa `iniciar.vbs`, desligue
como abaixo e ligue de novo). Sua pasta `local/` não é tocada.

## Como desligar tudo

- Terminal aberto: `Ctrl+C`.
- Ligado por `iniciar.vbs` ou pela tarefa agendada, no PowerShell:

```powershell
Get-Process node | Stop-Process      # desliga TODO programa Node do computador
powershell -NoProfile -ExecutionPolicy Bypass -File ferramentas\inicio-windows.ps1 -Remover
```

- Ganchos: botão **Desligar** na seção "Sessões do Claude".

## Deu problema?

- **Tela diz "Ainda não há projetos"**: rode `node ferramentas/preparar.mjs`.
- **Porta ocupada**: use `PAINEL_PORTA` (passo 4).
- **Projeto não aparece**: a visão geral diz o motivo (apelido repetido, pasta que não existe...).
- **Sem PRs/CI**: falta o `gh` logado ou o campo `github`.
