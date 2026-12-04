import test from "node:test";
import assert from "node:assert/strict";
import { andamentoParcialDoPedido, quantidadeRestante } from "../src/andamento-parcial.mjs";
import { calcularItem } from "../src/calculo.mjs";

const LISTA = [{ numero: 10, total: 1000, entregue: 400, data: "2026-11-20" }];

test("andamento parcial: saldo = total - entregue; pedido fora da lista é null", () => {
  assert.deepEqual(andamentoParcialDoPedido(10, LISTA), { total: 1000, entregue: 400, saldo: 600, data: "2026-11-20" });
  assert.equal(andamentoParcialDoPedido(11, LISTA), null);
});

test("quantidadeRestante: só o item que é o pedido inteiro vira saldo", () => {
  assert.equal(quantidadeRestante(10, 1000, LISTA), 600);
  assert.equal(quantidadeRestante(10, 50, LISTA), 50);
  assert.equal(quantidadeRestante(11, 1000, LISTA), 1000);
});

test("o material do pedido parcial é calculado sobre o saldo", () => {
  const item = (quantidade) => calcularItem({ descricao: "TELHA SIMPLES TR40 - 980mm - (GALVALUME) - SEM PINTURA", unidade: "M2", quantidade, textos: "" });
  assert.equal(item(quantidadeRestante(10, 1000, LISTA)).bobina_kg, item(600).bobina_kg);
  assert.ok(item(600).bobina_kg < item(1000).bobina_kg);
});
