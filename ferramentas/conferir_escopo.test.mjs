import test from "node:test";
import assert from "node:assert/strict";
import { numeroDaIssue, escopoDaIssue, conferir } from "./conferir_escopo.mjs";

test("issue pela branch", () => assert.equal(numeroDaIssue({ branch: "painelrobo/issue-42" }), 42));
test("issue por 'Fecha #N'", () => {
  assert.equal(numeroDaIssue({ branch: "outra", corpoPR: "Texto\n\nFecha #7" }), 7);
  assert.equal(numeroDaIssue({ corpoPR: "Fixes #12" }), 12);
  assert.equal(numeroDaIssue({ corpoPR: "closes #3" }), 3);
});
test("sem issue", () => assert.equal(numeroDaIssue({ branch: "feature/x", corpoPR: "nada #5" }), null));
test("escopo da issue", () => {
  assert.equal(escopoDaIssue("Fazer isso\n\nEscopo: backend/**, docs/painel.md\nMaxArquivos: 3"), "backend/**, docs/painel.md");
  assert.equal(escopoDaIssue("sem nada"), "");
});
test("dentro do escopo", () => {
  const r = conferir(["backend/a/b.js", "docs/painel.md"], "backend/**, docs/painel.md");
  assert.equal(r.ok, true); assert.deepEqual(r.fora, []);
});
test("arquivo fora do escopo", () => {
  const r = conferir(["backend/a.js", "frontend/x.js"], "backend/**");
  assert.equal(r.ok, false); assert.deepEqual(r.fora, ["frontend/x.js"]);
});
test("padrão de pasta com barra", () => {
  assert.equal(conferir(["frontend/src/a.js"], "frontend/").ok, true);
  assert.equal(conferir(["backend/a.js"], "frontend/").ok, false);
});
test("escopo vazio não restringe", () => assert.equal(conferir(["qualquer/coisa.js"], "").ok, true));
test("escopo inválido", () => {
  const r = conferir(["a.js"], "../fora/**");
  assert.equal(r.ok, false); assert.match(r.motivo, /inválido/);
});
