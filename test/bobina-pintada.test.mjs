import test from "node:test";
import assert from "node:assert/strict";
import { BOBINA_PINTADA, corDaBobinaPintada, corNaProgramacao } from "../src/bobina-pintada.mjs";
import { cargaDosSetores, nomeDaCor } from "../src/programacao-semanal.mjs";
import { ordemDaCor } from "../src/programacao-diaria.mjs";

test("pedidos de bobina verde comprada pronta (decisão de 09/12/2026)", () => {
  assert.deepEqual([...BOBINA_PINTADA.keys()].sort(), [2314, 2415, 2525, 2615, 2657]);
  assert.equal(corDaBobinaPintada("2657"), "Verde bandeira");
  assert.equal(corDaBobinaPintada(2680), null);
});

test("a cor na programação vale como sem pintura (sem carga na pintura e no começo da sequência)", () => {
  const cor = corNaProgramacao("Verde bandeira");
  assert.equal(ordemDaCor(cor), 0);
  assert.equal(cargaDosSetores({ itens: [{ bobinaKg: 640, metros: 100, colaTubos: 4, cor }] }).pintura, 0);
  assert.equal(nomeDaCor("A DEFINIR"), "Cor a definir");
});
