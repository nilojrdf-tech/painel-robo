/* Escopo pelo caminho REAL: links, junções, "..", caixa, prefixo \\?\, fluxo NTFS e ponto no fim.
   Tudo numa pasta temporária (os.tmpdir) com git init; nada real é tocado. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { relativoReal, caminhoReal, foraDoEscopoReal, escopoInexistente, dentroDoEscopo } from "./escopo.mjs";
import { conferir } from "../ferramentas/conferir_escopo.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === "win32";

function montar() {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "escopo-real-")));
  const raiz = path.join(base, "proj"), fora = path.join(base, "fora");
  fs.mkdirSync(path.join(raiz, "src", "sub"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "docs"), { recursive: true });
  fs.mkdirSync(fora);
  fs.writeFileSync(path.join(raiz, "src", "a.js"), "a");
  fs.writeFileSync(path.join(fora, "segredo.txt"), "s");
  spawnSync("git", ["init", "-q"], { cwd: raiz });
  return { base, raiz, fora, limpar: () => fs.rmSync(base, { recursive: true, force: true }) };
}

/** Cria link de pasta (junção no Windows). Devolve false se o sistema não deixar. */
function linkPasta(destino, onde) {
  try { fs.symlinkSync(destino, onde, WIN ? "junction" : "dir"); return true; } catch (e) { if (["EPERM", "EACCES", "ENOSYS"].includes(e.code)) return false; throw e; }
}
function linkArquivo(destino, onde) {
  try { fs.symlinkSync(destino, onde, "file"); return true; } catch (e) { if (["EPERM", "EACCES", "ENOSYS"].includes(e.code)) return false; throw e; }
}

test("caminhos legítimos ficam dentro (existente, novo e pasta nova)", () => {
  const c = montar();
  try {
    assert.deepEqual(relativoReal(c.raiz, path.join(c.raiz, "src", "a.js")), { dentro: true, rel: "src/a.js", motivo: null });
    assert.equal(relativoReal(c.raiz, path.join(c.raiz, "src", "novo.js")).rel, "src/novo.js");
    assert.equal(relativoReal(c.raiz, path.join(c.raiz, "src", "nova", "pasta", "x.js")).rel, "src/nova/pasta/x.js");
    assert.equal(relativoReal(c.raiz, "src/a.js").rel, "src/a.js"); // relativo à raiz
    assert.deepEqual(foraDoEscopoReal(c.raiz, ["src/a.js", "src/novo.js"], ["src/"]), []);
    assert.deepEqual(escopoInexistente(["src/a.js", "src/", "src/*.js"], c.raiz), []);
  } finally { c.limpar(); }
});

test("saídas de escopo: '..', absoluto fora, irmão com prefixo parecido", () => {
  const c = montar();
  try {
    assert.equal(relativoReal(c.raiz, [c.raiz, "src", "..", "..", "fora", "segredo.txt"].join(path.sep)).dentro, false);
    assert.equal(relativoReal(c.raiz, [c.raiz, "src", "..", "src", "a.js"].join(path.sep)).dentro, false); // ".." sempre recusado
    assert.equal(relativoReal(c.raiz, path.join(c.fora, "segredo.txt")).dentro, false);
    fs.mkdirSync(c.raiz + "-irmao");
    assert.equal(relativoReal(c.raiz, path.join(c.raiz + "-irmao", "x.js")).dentro, false);
    assert.equal(dentroDoEscopo("src/../docs/x", ["src/**"]), false);
    assert.equal(dentroDoEscopo("src/a.txt:fluxo", ["src/**"]), false);
  } finally { c.limpar(); }
});

test("pasta intermediária que é link/junção para fora: arquivo existente, arquivo novo e subpasta", (t) => {
  const c = montar();
  try {
    if (!linkPasta(c.fora, path.join(c.raiz, "src", "saida"))) return t.skip("o sistema não deixou criar link de pasta (EPERM)");
    for (const alvo of [path.join("src", "saida", "segredo.txt"), path.join("src", "saida", "novo.txt"), path.join("src", "saida", "nova", "x.txt")]) {
      const r = relativoReal(c.raiz, path.join(c.raiz, alvo));
      assert.equal(r.dentro, false, alvo);
      assert.match(r.motivo, /fora da pasta/);
    }
    // o nome do git parece dentro do escopo, o real não
    assert.equal(dentroDoEscopo("src/saida/segredo.txt", ["src/"]), true);
    assert.deepEqual(foraDoEscopoReal(c.raiz, ["src/saida/segredo.txt"], ["src/"]), [{ arquivo: "src/saida/segredo.txt", motivo: "fora da pasta" }]);
    assert.deepEqual(foraDoEscopoReal(c.raiz, ["src/saida/segredo.txt"], []), [{ arquivo: "src/saida/segredo.txt", motivo: "fora da pasta" }]); // mesmo sem Escopo
    assert.deepEqual(escopoInexistente(["src/saida/segredo.txt"], c.raiz), ["src/saida/segredo.txt"]);
    assert.equal(conferir(["src/saida/segredo.txt"], "src/", { raiz: c.raiz }).ok, false);
    assert.equal(conferir(["src/a.js"], "src/", { raiz: c.raiz }).ok, true);
  } finally { c.limpar(); }
});

test("link dentro da pasta que aponta para outro lugar dentro: vale o nome real contra o escopo", (t) => {
  const c = montar();
  try {
    if (!linkPasta(path.join(c.raiz, "docs"), path.join(c.raiz, "src", "atalho"))) return t.skip("o sistema não deixou criar link de pasta (EPERM)");
    const r = relativoReal(c.raiz, path.join(c.raiz, "src", "atalho", "x.html"));
    assert.equal(r.dentro, true);
    assert.equal(r.rel, "docs/x.html");
    assert.deepEqual(foraDoEscopoReal(c.raiz, ["src/atalho/x.html"], ["src/"]), [{ arquivo: "src/atalho/x.html", motivo: "fora do escopo" }]);
  } finally { c.limpar(); }
});

test("link de ARQUIVO para fora, inclusive solto (destino ainda não existe)", (t) => {
  const c = montar();
  try {
    if (!linkArquivo(path.join(c.fora, "segredo.txt"), path.join(c.raiz, "src", "lnk.txt")))
      return t.skip("o sistema não deixou criar link de arquivo (EPERM: no Windows precisa do Modo de Desenvolvedor ou administrador)");
    assert.equal(relativoReal(c.raiz, path.join(c.raiz, "src", "lnk.txt")).dentro, false);
    linkArquivo(path.join(c.fora, "ainda-nao-existe.txt"), path.join(c.raiz, "src", "solto.txt"));
    assert.equal(fs.existsSync(path.join(c.raiz, "src", "solto.txt")), false); // link solto
    assert.equal(relativoReal(c.raiz, path.join(c.raiz, "src", "solto.txt")).dentro, false);
  } finally { c.limpar(); }
});

test("caixa: segue o sistema (Windows/macOS sem diferença; Linux diferencia)", () => {
  const c = montar();
  try {
    const r = relativoReal(c.raiz, path.join(c.raiz, "SRC", "A.js"));
    if (WIN || process.platform === "darwin") { assert.equal(r.dentro, true); assert.equal(r.rel.toLowerCase(), "src/a.js"); }
    else assert.equal(r.rel, "SRC/A.js"); // no Linux é outro arquivo (novo), dentro da pasta
    assert.equal(dentroDoEscopo("SRC/a.js", ["src/"], { semCaixa: false }), false);
    assert.equal(dentroDoEscopo("SRC/a.js", ["src/"], { semCaixa: true }), true);
    if (WIN) assert.equal(relativoReal(c.raiz.toUpperCase(), path.join(c.raiz, "src", "a.js")).dentro, true);
  } finally { c.limpar(); }
});

test("Windows: prefixo \\\\?\\, fluxo NTFS, ponto/espaço no fim e nome 8.3", { skip: !WIN && "só no Windows" }, () => {
  const c = montar();
  try {
    assert.equal(relativoReal(c.raiz, "\\\\?\\" + path.join(c.raiz, "src", "a.js")).rel, "src/a.js");
    assert.equal(relativoReal(c.raiz, path.join(c.raiz, "src", "a.js:fluxo")).dentro, false);
    assert.equal(relativoReal(c.raiz, path.join(c.raiz, "docs.", "x.html")).rel, "docs/x.html");     // não escapa da regra de docs/
    assert.equal(relativoReal(c.raiz, path.join(c.raiz, "src", "novo.js. ")).rel, "src/novo.js");
    const curto = spawnSync(`for %I in ("${path.join(c.raiz, "src")}") do @echo %~sI`, { encoding: "utf8", shell: true }).stdout.trim();
    if (curto && curto !== path.join(c.raiz, "src")) assert.equal(caminhoReal(path.join(curto, "a.js")).toLowerCase(), path.join(c.raiz, "src", "a.js").toLowerCase());
  } finally { c.limpar(); }
});

test("o guarda (gancho) barra Edit/Write pelo caminho real", (t) => {
  const c = montar();
  try {
    const guarda = (fp, escopo = "") => spawnSync(process.execPath, [path.join(AQUI, "guarda_comandos.mjs")], {
      input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: fp }, cwd: c.raiz }),
      env: { ...process.env, AUTOPILOTO: "1", CLAUDE_PROJECT_DIR: c.raiz, ROBO_ESCOPO: escopo, ROBO_PERMITE: "" }, encoding: "utf8",
    }).status;
    assert.equal(guarda(path.join(c.raiz, "src", "a.js"), "src/"), 0);
    assert.equal(guarda(path.join(c.raiz, "src", "novo", "b.js"), "src/"), 0);
    assert.equal(guarda(path.join(c.raiz, "lib", "b.js"), "src/"), 2);
    assert.equal(guarda(path.join(c.fora, "segredo.txt")), 2);
    if (WIN) { assert.equal(guarda(path.join(c.raiz, "docs.", "x.html")), 2); assert.equal(guarda(path.join(c.raiz, "src", "a.js:x")), 2); }
    if (!linkPasta(c.fora, path.join(c.raiz, "src", "saida"))) return t.skip("o sistema não deixou criar link de pasta (EPERM)");
    assert.equal(guarda(path.join(c.raiz, "src", "saida", "segredo.txt"), "src/"), 2);
    assert.equal(guarda(path.join(c.raiz, "src", "saida", "novo.txt")), 2);
  } finally { c.limpar(); }
});
