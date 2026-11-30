import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { abrirBanco } from "../src/db.mjs";
import { substituirContas } from "../src/sync.mjs";

const pasta = mkdtempSync(path.join(os.tmpdir(), "titulos-teste-"));
const db = abrirBanco(path.join(pasta, "base.sqlite"));
test.after(() => { db.close(); try { rmSync(pasta, { recursive: true, force: true }); } catch { /* Windows pode segurar o arquivo */ } });

const conta = (id, pedido, parcela, de, valor) => ({ id, idEmpresa: 3, descricaoLancamento: `Pedido PD ${String(pedido).padStart(5, "0")} - Parcela ${parcela} de ${de}`, valorReceber: String(valor), valorRecebido: "0", saldoReceber: String(valor), status: false });
const ids = (n) => db.prepare("SELECT id FROM conta_receber WHERE pedido_numero = ? ORDER BY id").all(n).map((r) => r.id);

test("título que o Nomus recriou substitui o antigo, só nos pedidos consultados", () => {
  substituirContas(db, [2304, 2559, 3000], [conta(1, 2304, 1, 2, 2715), conta(2, 2304, 2, 2, 6435), conta(3, 2559, 1, 1, 8312), conta(9, 3000, 1, 1, 50)]);
  const apagadas = substituirContas(db, [2304, 2559], [conta(4, 2304, 1, 3, 2715), conta(5, 2304, 2, 3, 5085), conta(6, 2304, 3, 3, 1350), conta(7, 2559, 1, 1, 8180)]);
  assert.equal(apagadas, 3);
  assert.deepEqual(ids(2304), [4, 5, 6]);
  assert.deepEqual(ids(2559), [7]);
  assert.deepEqual(ids(3000), [9]); // fora do lote: não é tocado
});

test("pedido do lote que ficou sem título no Nomus perde os antigos", () => {
  assert.equal(substituirContas(db, [2304, 2559], [conta(7, 2559, 1, 1, 8180)]), 3);
  assert.deepEqual(ids(2304), []);
});

test("resposta vazia do lote não apaga nada", () => {
  assert.equal(substituirContas(db, [2559, 3000], []), 0);
  assert.deepEqual(ids(2559), [7]);
});
