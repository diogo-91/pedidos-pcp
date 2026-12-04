import test from "node:test";
import assert from "node:assert/strict";
import { agruparSemana, montarSemana, nomeDaCor, perfilDoProduto, regiaoDaRota } from "../src/programacao-semanal.mjs";

const params = { bobinaKgPorSemana: 1000, kgPorMetroDeChapa: 3.2, dataDeCorte: "2026-12-03", maximoAntigos: 0.3, minimoComRecebivel: 0.7, recebivelMinimo: 1 };
let n = 0;
const pedido = (emissao, kg, aReceber = 100, extra = {}) => ({
  numero: ++n, codigo: `PD ${n}`, cliente: "C", dataEmissao: emissao, prazo: null, bobinaKg: kg, aReceber, rotaNumero: 1,
  itens: [{ perfil: "TR25", cor: "Sem pintura", bobinaKg: kg, metros: kg / 3.2 }], ...extra,
});

test("respeita 30 t (aqui 1.000 kg) e no máximo 30% de pedidos antigos", () => {
  const carteira = [...Array.from({ length: 20 }, () => pedido("2026-12-05", 50)), ...Array.from({ length: 10 }, () => pedido("2026-11-10", 50))];
  const s = montarSemana(carteira, params);
  assert.equal(s.resumo.bobinaKg, 1000);
  assert.equal(s.resumo.pedidos, 20); // 14 novos + 6 antigos (6/20 = 30%)
  assert.equal(s.resumo.novos, 14);
  assert.equal(s.resumo.antigos, 6);
  assert.equal(s.avisos.length, 0);
});

test("sem novos suficientes, completa com antigos e avisa", () => {
  const carteira = [pedido("2026-12-05", 100), ...Array.from({ length: 8 }, () => pedido("2026-11-10", 100))];
  const s = montarSemana(carteira, params);
  assert.equal(s.resumo.pedidos, 9);
  assert.equal(s.resumo.novos, 1);
  assert.ok(s.avisos.some((a) => a.includes("completada com antigos")));
});

test("prefere pedidos com recebível para chegar a 70%", () => {
  const carteira = [
    ...Array.from({ length: 6 }, () => pedido("2026-12-05", 50, 0)),
    ...Array.from({ length: 6 }, () => pedido("2026-12-06", 50, 500)),
  ];
  const s = montarSemana(carteira, params);
  assert.ok(s.resumo.comRecebivel / s.resumo.pedidos >= 0.7 - 1e-9 || s.avisos.length > 0);
  assert.equal(s.resumo.comRecebivel, 6);
});

test("pula pedido que não cabe e tenta o próximo", () => {
  const carteira = [pedido("2026-12-04", 900), pedido("2026-12-05", 300), pedido("2026-12-06", 100)];
  const s = montarSemana(carteira, params);
  assert.deepEqual(s.pedidos.map((p) => p.bobinaKg), [900, 100]);
});

test("pedido sem bobina não entra; pedido maior que a semana gera aviso", () => {
  const s = montarSemana([pedido("2026-12-05", 0), pedido("2026-12-05", 5000)], params);
  assert.equal(s.resumo.pedidos, 0);
  assert.ok(s.avisos.some((a) => a.includes("passa de 30 t")));
});

test("auxiliares: perfil, cor, região e agrupamento", () => {
  assert.equal(perfilDoProduto("TELHA SIMPLES TR40 - 980mm"), "TR40");
  assert.equal(perfilDoProduto("CALHA"), "Outros perfis");
  assert.equal(nomeDaCor("AMADEIRADO ESCURO"), "Amadeirado escuro");
  assert.equal(nomeDaCor("A DEFINIR"), "Cor a definir");
  assert.equal(regiaoDaRota(14), "Litoral");
  assert.equal(regiaoDaRota(11), "Grande SP / capital");
  assert.equal(regiaoDaRota(null), "Sem rota");
  const g = agruparSemana([pedido("2026-12-05", 64, 100, { itens: [{ perfil: "TR25", cor: "Branco", bobinaKg: 32, metros: 10 }, { perfil: "TR40", cor: "Branco", bobinaKg: 32, metros: 10 }] })]);
  assert.deepEqual(g.porPerfil.map((x) => x.nome).sort(), ["TR25", "TR40"]);
  assert.equal(g.porCor[0].bobinaKg, 64);
});

import { corDoForro, materiaisDaSemana, nucleoDoProduto } from "../src/programacao-semanal.mjs";

test("material da semana: bobina por perfil, chapa forro por cor, EPS × PIR, cola e tinta por cor", () => {
  const m = materiaisDaSemana([
    { itens: [
      { perfil: "TR40", categoria: "FORRO", metros: 10, bobinaKg: 32, epsM: 10, colaTubos: 0.4, produto: "TELHA FORRO METÁLICO (AMADEIRADO ESCURO + PIR) TR40", tintas: [{ cor: "BRANCO", kg: 2 }] },
      { perfil: "TR25", categoria: "SANDUICHE", metros: 20, bobinaKg: 128, epsM: 20, colaTubos: 0.8, produto: "TELHA SANDUICHE TR25", tintas: [] },
    ] },
  ]);
  assert.equal(m.bobinaKg, 160);
  assert.deepEqual(m.bobinaPorPerfil.map((x) => x.nome), ["TR25", "TR40"]);
  assert.equal(m.chapaForroM, 10);
  assert.equal(m.chapaForroPorCor[0].nome, "Amadeirado escuro");
  assert.equal(m.epsM, 20);
  assert.equal(m.pirM, 10);
  assert.equal(m.colaTubos, 2); // 1,2 tubo -> 2 (para cima)
  assert.deepEqual(m.tintaPorCor, [{ nome: "Branco", quantidade: 2 }]);
  assert.equal(nucleoDoProduto("TELHA SANDUICHE"), "EPS");
  assert.equal(corDoForro("TELHA FORRO METÁLICO (BRANCO) TR40"), "Branco");
});
