import test from "node:test";
import assert from "node:assert/strict";
import { montarIssue, marcarLinha } from "./fila_para_issues.mjs";

const base = "- [ ] T1 | ALTA | Area: api | Depende: nenhuma | Pasta: x | Nuvem: sim | Escopo: backend/**, docs/a.md | MaxArquivos: 4 | Ajustar a validação do cadastro";

test("monta a issue", () => {
  const i = montarIssue(base);
  assert.equal(i.id, "T1"); assert.equal(i.etiqueta, "painelrobo");
  assert.equal(i.titulo, "Ajustar a validação do cadastro");
  assert.match(i.corpo, /^Ajustar a validação do cadastro\n\nEscopo: backend\/\*\*, docs\/a\.md\nMaxArquivos: 4\n$/);
});
test("modelo opus muda a etiqueta", () => assert.equal(montarIssue(base.replace("Nuvem: sim", "Nuvem: sim | Modelo: opus")).etiqueta, "painelrobo-opus"));
test("título longo é cortado em 80", () => assert.ok(montarIssue(base.replace("Ajustar a validação do cadastro", "x".repeat(200))).titulo.length <= 80));
test("sem Nuvem ou com Issue não vira issue", () => {
  assert.equal(montarIssue(base.replace("Nuvem: sim | ", "")), null);
  assert.equal(montarIssue(base.replace("Nuvem: sim", "Nuvem: sim | Issue: #9")), null);
  assert.equal(montarIssue(base.replace("[ ]", "[x]")), null);
});
test("sem escopo, corpo só tem a descrição", () => assert.equal(montarIssue(base.replace(" | Escopo: backend/**, docs/a.md | MaxArquivos: 4", "")).corpo, "Ajustar a validação do cadastro\n"));
test("marca a linha com o número", () => {
  const m = marcarLinha(base, 15);
  assert.match(m, /\| Issue: #15 \| Ajustar a validação do cadastro$/);
  assert.equal(montarIssue(m), null);
});
