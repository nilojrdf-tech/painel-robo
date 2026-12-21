/**
 * Trava de EXECUÇÃO do robô (estado/robo_executando.lock): só uma instância de empurrar_claude.mjs roda a fila por vez.
 * Diferente da trava curta da fila (trava.mjs), esta dura minutos ou horas, então:
 *  - criada de uma vez só (link atômico), com pid, hora, sinal único e batimento;
 *  - trava de processo VIVO com batimento recente nunca é tomada, por mais velha que seja;
 *  - trava de processo morto é recuperada (a próxima instância toma);
 *  - pid reaproveitado pelo sistema: se o pid existe mas o batimento (mtime do arquivo, renovado a cada 30 s)
 *    está parado há mais de ROBO_TRAVA_MORTA_MIN minutos (padrão 30), trata como abandonada;
 *  - só quem é dono solta (confere o sinal).
 * Limite: se o processo dono ficar sem batimento por mais de 30 min (processo congelado), outra instância pode tomar.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { criar, lerTrava, pidVivo, tomarVelha } from "./trava.mjs";

const BATIMENTO_MS = 30_000;

function abandonada(lock, dono) {
  if (!dono) return false; // ilegível por ora (sendo criada?): não toma
  if (!pidVivo(dono.pid)) return true;
  const min = Number(process.env.ROBO_TRAVA_MORTA_MIN) || 30;
  try { return Date.now() - fs.statSync(lock).mtimeMs > min * 60_000; } catch { return false; }
}

/** Tenta pegar a trava. { ok: true, soltar } ou { ok: false, pid }. */
export function adquirirExecucao(lock) {
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const sinal = randomBytes(8).toString("hex");
  for (let volta = 0; volta < 20; volta++) {
    if (criar(lock, sinal)) {
      const timer = setInterval(() => { try { const t = lerTrava(lock); if (t?.sinal === sinal) { const n = new Date(); fs.utimesSync(lock, n, n); } } catch { /* ignora */ } }, BATIMENTO_MS);
      timer.unref();
      let solta = false;
      const soltar = () => {
        if (solta) return; solta = true; clearInterval(timer);
        try { const t = lerTrava(lock); if (t && t.sinal === sinal) fs.rmSync(lock, { force: true }); } catch { /* ignora */ }
      };
      return { ok: true, soltar };
    }
    const dono = lerTrava(lock);
    if (dono === null) { if (!fs.existsSync(lock)) continue; return { ok: false, pid: "?" }; }
    if (abandonada(lock, dono)) { tomarVelha(lock, dono.bruto); continue; }
    return { ok: false, pid: dono.pid };
  }
  return { ok: false, pid: "?" };
}
