# Travas de uso do robô

Para deixar o robô ligado o dia todo sem gastar a assinatura à toa, ligue as travas no `config.json` da pasta de dados do robô. Por padrão todas vêm desligadas, e o robô se comporta como sempre.

```json
{
  "tetoDiarioUSD": 20,
  "horarioLeve": { "ativo": true, "dias": [1, 2, 3, 4, 5], "de": 8, "ate": 19 },
  "pararSeLoginFalhar": true
}
```

- **tetoDiarioUSD**: soma o custo que o Claude informa em cada chamada (robô e gerente) no dia. Chegou no teto, o robô e o gerente param até o dia seguinte. `0` = sem teto.
- **horarioLeve**: nos dias e horas indicados só roda tarefa de prioridade ALTA ou CRITICA; as outras esperam o fim do expediente. Fora desse horário roda tudo.
- **pararSeLoginFalhar**: se o token for recusado ou o login falhar, o robô cria o arquivo `PAUSAR` e só volta quando você usar "Retomar" (depois de trocar o token). Limite de uso do plano não entra aqui: esse continua voltando sozinho depois da espera.
