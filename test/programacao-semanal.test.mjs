import test from "node:test";
import assert from "node:assert/strict";
import { consumoDoPedido, agruparSemana, capacidadeDaSemana, cargaDosSetores, materiaisComMargem, nomeDaCor, ordemDePrioridade, perfilDoProduto, regiaoDaRota, resumirSemana } from "../src/programacao-semanal.mjs";

const params = { bobinaKgPorSemana: 1000, kgPorMetroDeChapa: 3.2, dataDeCorte: "2026-12-03", maximoAntigos: 0.3, minimoComRecebivel: 0.7, recebivelMinimo: 1 };
let n = 0;
const pedido = (emissao, kg, aReceber = 100, extra = {}) => ({
  numero: ++n, codigo: `PD ${n}`, cliente: "C", dataEmissao: emissao, prazo: null, bobinaKg: kg, aReceber, rotaNumero: 1,
  itens: [{ perfil: "TR25", cor: "Sem pintura", bobinaKg: kg, metros: kg / 3.2 }], ...extra,
});

test("fila de produção: no máximo 30% de antigos enquanto houver novos", () => {
  const carteira = [...Array.from({ length: 20 }, () => pedido("2026-12-05", 50)), ...Array.from({ length: 10 }, () => pedido("2026-11-10", 50))];
  const ordem = ordemDePrioridade(carteira, params);
  assert.equal(ordem.length, 30); // todos entram na fila; quem limita é a capacidade dos dias
  const { resumo, avisos } = resumirSemana(ordem.slice(0, 20), params);
  assert.equal(resumo.novos, 14);
  assert.equal(resumo.antigos, 6);
  assert.equal(avisos.length, 0);
});

test("sem novos suficientes, a fila segue com antigos e a semana avisa", () => {
  const carteira = [pedido("2026-12-05", 100), ...Array.from({ length: 8 }, () => pedido("2026-11-10", 100))];
  const ordem = ordemDePrioridade(carteira, params);
  assert.equal(ordem.length, 9);
  assert.ok(resumirSemana(ordem, params).avisos.some((a) => a.includes("encher a capacidade")));
});

test("fila prefere pedidos com recebível para chegar a 70%", () => {
  const carteira = [
    ...Array.from({ length: 6 }, () => pedido("2026-12-05", 50, 0)),
    ...Array.from({ length: 6 }, () => pedido("2026-12-06", 50, 500)),
  ];
  const ordem = ordemDePrioridade(carteira, params);
  assert.ok(ordem.slice(0, 6).filter((p) => p.aReceber > 1).length >= 4);
});

test("pedido que não ocupa setor fica fora da fila; serviço de pintura (sem bobina) entra", () => {
  const servico = pedido("2026-12-05", 0, 100, { itens: [{ perfil: "Outros perfis", cor: "Branco", bobinaKg: 0, metros: 40 }] });
  const semProducao = pedido("2026-12-05", 0, 100, { itens: [] });
  assert.deepEqual(ordemDePrioridade([semProducao, servico], params), [servico]);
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

test("carga dos setores: corte só telha, pintura com tinta (inclui serviço), colagem com cola, expedição tudo que sai", () => {
  const c = cargaDosSetores({ itens: [
    { bobinaKg: 640, metros: 100, colaTubos: 4, tintas: [{ cor: "BRANCO", kg: 20 }] }, // sanduíche pintado
    { bobinaKg: 320, metros: 100, colaTubos: 0, tintas: [] }, // simples sem pintura
    { bobinaKg: 0, metros: 50, colaTubos: 0, tintas: [{ cor: "PRETO", kg: 10 }] }, // serviço de pintura
    { categoria: "FORRO", bobinaKg: 96, metros: 30, colaTubos: 1.2, tintas: [] }, // forro: chapa de cima no corte e chapa forro no corte/forro
  ] });
  assert.deepEqual(c, { corte: 230, corteForro: 30, pintura: 150, colagem: 130, expedicao: 280, logistica: 280 });
  assert.deepEqual(capacidadeDaSemana(4), { corte: 6000, corteForro: 1200, pintura: 4000, colagem: 4000, expedicao: 6000, logistica: 7000 });
});

test("material com 10% de segurança", () => {
  const m = materiaisComMargem({ bobinaKg: 1000, bobinaPorPerfil: [{ nome: "TR25", quantidade: 1000 }], chapaForroM: 0, chapaForroPorCor: [], epsM: 101, pirM: 0, colaTubos: 9, tintaKg: 50, tintaPorCor: [{ nome: "Branco", quantidade: 50 }] }, 0.1);
  assert.equal(m.bobinaKg, 1100);
  assert.equal(m.bobinaPorPerfil[0].quantidade, 1100);
  assert.equal(m.epsM, 112); // 111,1 arredonda para cima
  assert.equal(m.colaTubos, 10); // 9,9 → 10
  assert.equal(m.tintaKg, 55);
});

test("a bobina do forro (por cor) e o forro PVC são somados à parte, fora da bobina das telhas", () => {
  const forro = (cor) => ({ perfil: "TR40", metros: 100, bobinaKg: 320, bobinaForroKg: 320, categoria: "FORRO", produto: `TELHA FORRO METÁLICO (${cor}) TR40` });
  const pvc = { perfil: "TR25", metros: 50, bobinaKg: 160, categoria: "TELHA_PVC", produto: "TELHA FORRO PVC (CUMARU) - TR25" };
  const m = materiaisDaSemana([{ itens: [forro("AMADEIRADO ESCURO"), forro("BRANCO"), pvc] }]);
  assert.equal(m.bobinaKg, 800);
  assert.equal(m.bobinaForroKg, 640);
  assert.deepEqual(m.bobinaForroPorCor.map((x) => x.nome).sort(), ["Amadeirado escuro", "Branco"]);
  assert.equal(m.chapaForroM, 200); // o PVC não é chapa metálica
  assert.equal(m.forroPvcM, 50);
  assert.deepEqual(m.forroPvcPorCor, [{ nome: "Cumaru", quantidade: 50 }]);
  assert.equal(materiaisComMargem(m, 0.1).bobinaForroKg, 704);
  assert.equal(materiaisComMargem(m, 0.1).forroPvcM, 55);
});

test("consumo do pedido: por material e cor, com a mesma soma do material da semana", () => {
  const pedido = { itens: [
    { perfil: "TR40", categoria: "FORRO", metros: 10, bobinaKg: 32, bobinaForroKg: 32, epsM: 10, colaTubos: 0.4, produto: "TELHA FORRO METÁLICO (BRANCO + PIR) TR40", tintas: [{ cor: "CERAMICA", kg: 2 }] },
    { perfil: "TR25", categoria: "TELHA_PVC", metros: 5, bobinaKg: 16, epsM: 5, colaTubos: 0.2, produto: "TELHA FORRO PVC (CUMARU) - TR25", tintas: [] },
  ] };
  assert.deepEqual(consumoDoPedido(pedido), {
    "bobina:TR40": 32, "bobinaForro:Branco": 32, pir: 10, cola: 0.6, "tinta:Ceramica": 2, "bobina:TR25": 16, "forroPvc:Cumaru": 5, eps: 5,
  });
});

test("bobina comprada já pintada: linha própria no material, sem tinta, e a mesma chave no consumo do pedido", () => {
  const itens = [
    { perfil: "TR40", categoria: "SANDUICHE", metros: 100, bobinaKg: 640, epsM: 100, colaTubos: 4, produto: "TELHA SANDUICHE TR40", tintas: [], cor: "Sem pintura · bobina Verde bandeira", bobinaPronta: "Verde bandeira" },
    { perfil: "TR40", categoria: "SANDUICHE", metros: 50, bobinaKg: 320, epsM: 50, colaTubos: 2, produto: "TELHA SANDUICHE TR40", tintas: [{ cor: "BRANCO", kg: 10 }], cor: "Branco" },
  ];
  const m = materiaisDaSemana([{ itens }]);
  assert.equal(m.bobinaKg, 960);
  assert.deepEqual(m.bobinaPorPerfil, [{ nome: "TR40 · bobina Verde bandeira", quantidade: 640 }, { nome: "TR40", quantidade: 320 }]);
  assert.deepEqual(m.tintaPorCor, [{ nome: "Branco", quantidade: 10 }]);
  assert.deepEqual(Object.keys(consumoDoPedido({ itens: [itens[0]] })).filter((k) => k.startsWith("bobina")), ["bobina:TR40 · bobina Verde bandeira"]);
  assert.deepEqual(cargaDosSetores({ itens }).pintura, 50); // só o item pintado ocupa a pintura
});
