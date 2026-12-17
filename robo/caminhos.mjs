// Onde fica cada coisa. O CÓDIGO do robô fica nesta pasta (é o que vai para o git); os DADOS de quem usa
// (config.json, fila, lições, estado, diário, PAUSAR, permissões do Claude) ficam numa pasta à parte:
//   - a da variável de ambiente ROBO_DADOS, se existir;
//   - senão, local/robo/ na raiz do PainelRobô (a pasta local/ está no .gitignore e nunca vai para o repositório).
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PASTA_CODIGO = path.dirname(fileURLToPath(import.meta.url));
export const PASTA_DADOS = path.resolve(process.env.ROBO_DADOS || path.join(PASTA_CODIGO, "..", "local", "robo"));
