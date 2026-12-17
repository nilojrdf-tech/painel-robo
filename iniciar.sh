#!/bin/sh
# Mac e Linux: liga o painel e o robô em segundo plano; a saída vai para local/painelrobo.log.
cd "$(dirname "$0")" || exit 1
mkdir -p local
nohup node iniciar.mjs >> local/painelrobo.log 2>&1 &
echo "PainelRobô ligado (processo $!). Painel: http://127.0.0.1:${PAINEL_PORTA:-8765}/  Robô: http://127.0.0.1:${ROBO_PORTA:-8770}/"
