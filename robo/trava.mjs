/**
 * Trava entre processos para arquivos que várias partes do PainelRobô leem, mudam e gravam (FILA_ATUAL.md):
 * o robô, o painel e o chat. Sem ela, dois processos leem a mesma fila, cada um muda uma linha e o último
 * a gravar apaga a mudança do outro (e dois podem criar o mesmo ID de tarefa).
 *
 * Como funciona:
 *  - A trava é um arquivo "<arquivo>.lock" criado de uma vez só, já com o conteúdo completo (pid, hora e um sinal único):
 *    escreve num temporário e faz "link" para o nome final, que falha se a trava já existe. Ninguém lê a trava pela metade.
 *  - Quem não consegue espera alguns milissegundos e tenta de novo, até `esperaMs`. Passou disso: erro claro, nada é perdido.
 *  - Processo que morreu com a trava na mão (queda, kill, falta de luz): a trava é tomada quando o pid dela não existe mais
 *    Trava de processo VIVO nunca é tomada por tempo. `velhaMs` só vale para trava ilegível (sem pid).
 *    A recuperação é serializada e confere novamente o conteúdo antes de remover a trava abandonada.
 *  - Quem solta só apaga a trava se ela ainda for a sua (confere o sinal único): nunca apaga a trava de outro.
 *  - Dentro do mesmo processo a trava pode ser pedida de novo (uma função da fila chamando outra) sem travar a si mesma.
 *
 * Se o recuperador morrer durante essa operação, o arquivo .recuperando exige verificação e remoção manual.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const ESPERA_PADRAO_MS = 10_000;
const VELHA_PADRAO_MS = 30_000;
const emUso = new Map(); // caminho da trava -> { fundo, sinal }: pedidos repetidos dentro deste processo

const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function pidVivo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } // EPERM: existe, é de outro usuário
}

export const caminhoDaTrava = (arquivo) => `${path.resolve(arquivo)}.lock`;

export function lerTrava(lock) {
  let bruto;
  try { bruto = fs.readFileSync(lock, "utf8"); } catch { return null; }
  const [pid, quando, sinal] = bruto.trim().split(" ");
  return { bruto, pid: Number(pid), quando: Number(quando), sinal };
}

/** Tenta criar a trava de uma vez, já completa. true se conseguiu. */
export function criar(lock, sinal) {
  const tmp = `${lock}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, `${process.pid} ${Date.now()} ${sinal}\n`);
  try { fs.linkSync(tmp, lock); return true; }
  catch (e) { if (e.code === "EEXIST" || e.code === "EPERM" || e.code === "EACCES") return false; throw e; }
  finally { fs.rmSync(tmp, { force: true }); }
}

/** A trava é de um processo que não existe mais, ou está parada há tempo demais? */
function estaVelha(lock, dono, velhaMs) {
  // Dono identificado: só é trava abandonada se o processo dono morreu. Processo vivo nunca perde a trava por tempo
  // (uma operação lenta ou um processo parado continua dono; quem espera recebe erro claro em vez de entrar junto).
  if (dono && Number.isInteger(dono.pid) && dono.pid > 0) return !pidVivo(dono.pid);
  // Trava ilegível (ex.: queda no meio da escrita): só some pela idade.
  let idade;
  try { idade = Date.now() - fs.statSync(lock).mtimeMs; } catch { return false; }
  return idade > velhaMs;
}

/** Serializa a recuperação e só remove a mesma trava observada. Na dúvida, mantém a trava. */
export function tomarVelha(lock, visto) {
  if (visto === null) return false;
  const recuperando = `${lock}.recuperando`;
  let fd;
  try { fd = fs.openSync(recuperando, "wx"); }
  catch (e) { if (e.code === "EEXIST") return false; throw e; }
  try {
    let atual;
    try { atual = fs.readFileSync(lock, "utf8"); } catch { return false; }
    if (atual !== visto) return false;
    try { fs.unlinkSync(lock); return true; } catch (e) { if (e.code === "ENOENT") return false; throw e; }
  } finally {
    fs.closeSync(fd);
    fs.rmSync(recuperando, { force: true });
  }
}

/**
 * Roda `fn` com a trava do arquivo. Devolve o que `fn` devolver. Erro de `fn` sobe e a trava é solta mesmo assim.
 * Só para código síncrono (as funções da fila são síncronas).
 */
export function comTrava(arquivo, fn, { esperaMs = ESPERA_PADRAO_MS, velhaMs = VELHA_PADRAO_MS } = {}) {
  const lock = caminhoDaTrava(arquivo);
  const ja = emUso.get(lock);
  if (ja) { ja.fundo++; try { return fn(); } finally { ja.fundo--; } }
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const sinal = randomBytes(8).toString("hex");
  const limite = Date.now() + esperaMs;
  for (let volta = 0; !criar(lock, sinal); volta++) {
    const dono = lerTrava(lock);
    if (dono === null && !fs.existsSync(lock)) continue; // soltaram entre uma tentativa e outra
    if (estaVelha(lock, dono, velhaMs) && tomarVelha(lock, dono ? dono.bruto : null)) continue;
    if (Date.now() > limite) throw new Error(`a fila está ocupada por outro processo (${path.basename(lock)}, pid ${dono?.pid ?? "?"}); tente de novo em instantes`);
    dormir(Math.min(60, 8 + volta * 4 + Math.floor(Math.random() * 8)));
  }
  const registro = { fundo: 0, sinal };
  emUso.set(lock, registro);
  try { return fn(); }
  finally {
    emUso.delete(lock);
    const atual = lerTrava(lock);
    if (atual && atual.sinal === sinal) fs.rmSync(lock, { force: true }); // nunca apaga a trava de outro
  }
}
