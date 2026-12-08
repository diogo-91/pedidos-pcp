import test from "node:test";
import assert from "node:assert/strict";
import { distanciaKm, encherDias, estimarRota, ordemDaCor } from "../src/programacao-diaria.mjs";

let n = 0;
const pedido = (rota, metros, prazo, cor = "Sem pintura", perfil = "TR25", cola = false) => ({
  numero: ++n, codigo: `PD ${n}`, cidade: `Cidade ${rota}`, rotaNumero: rota, prazo, bobinaKg: metros * 3.2,
  itens: [{ perfil, cor, bobinaKg: metros * 3.2, metros, colaTubos: cola ? metros / 25 : 0 }],
});
const CAP = { corte: 1500, pintura: 1000, colagem: 1000, expedicao: 1500, logistica: 1500 };

const DIAS = ["2026-12-07", "2026-12-08", "2026-12-09"];

test("enche o dia misturando pedido com e sem colagem, mesmo fora da ordem da fila", () => {
  // Fila: três só de colagem e depois um sem colagem. Em ordem, o dia pararia em 900 m de corte (colagem cheia).
  const pedidos = [pedido(1, 300, "2026-11-01", "Sem pintura", "TR40", true), pedido(1, 300, "2026-11-02", "Sem pintura", "TR40", true), pedido(1, 400, "2026-11-03", "Sem pintura", "TR40", true), pedido(1, 500, "2026-11-04")];
  const r = encherDias(pedidos, DIAS.slice(0, 1), CAP);
  assert.equal(r.dias[0].setores.colagem.m2, 1000);
  assert.equal(r.dias[0].setores.corte.m2, 1500);
});

test("nenhum dia passa da capacidade, nenhum pedido repete e nada que cabe fica de fora", () => {
  const pedidos = Array.from({ length: 40 }, (_, k) => pedido(1 + (k % 4), 90 + ((k * 37) % 260), null, "Sem pintura", "TR40", k % 3 === 0));
  const r = encherDias(pedidos, DIAS, CAP);
  const programados = r.dias.flatMap((d) => d.pedidos);
  assert.equal(new Set(programados).size, programados.length);
  assert.ok(r.dias.every((d) => Object.values(d.setores).every((u) => u.m2 <= u.capacidade)));
  assert.ok(r.dias.every((d) => d.setores.corte.ocupacao >= 98), r.dias.map((d) => d.setores.corte.ocupacao).join(" "));
});

test("o primeiro da fila entra no primeiro dia, mesmo atrapalhando o encaixe; o resultado não muda entre cálculos", () => {
  const dificil = pedido(1, 800, "2026-10-01");
  const pedidos = [dificil, pedido(1, 750, "2026-12-01"), pedido(1, 750, "2026-12-02")];
  const r = encherDias(pedidos, DIAS.slice(0, 1), CAP);
  assert.ok(r.dias[0].pedidos.includes(dificil));
  assert.deepEqual(encherDias(pedidos, DIAS.slice(0, 1), CAP).dias, r.dias);
});

test("pedido maior que um dia é dividido em dias seguidos, sem passar a capacidade", () => {
  const grande = pedido(1, 2600, null);
  const r = encherDias([grande, pedido(1, 200, null)], DIAS, CAP);
  assert.ok(r.dias.every((d) => d.setores.corte.m2 <= 1500));
  const partes = r.dias.flatMap((d) => d.pedidos.filter((p) => p.parte));
  assert.deepEqual(partes.map((p) => `${p.parte.numero}/${p.parte.de}`), ["1/2", "2/2"]);
  assert.equal(partes[0].parte.pedido, grande);
  assert.equal(partes.reduce((t, p) => t + p.itens[0].metros, 0), 2600);
  assert.equal(r.dias.flatMap((d) => d.pedidos).length, 3);
  assert.ok(r.avisos.some((a) => a.includes("dividido em 2 dias")));
});

test("pedido dividido que não cabe inteiro na semana fica todo para a próxima", () => {
  const r = encherDias([pedido(1, 2600, null)], DIAS.slice(0, 1), CAP);
  assert.equal(r.dias[0].pedidos.length, 0);
  assert.ok(r.avisos.some((a) => a.includes("fica para a próxima")));
});

test("sequência do dia: perfil, depois cor do claro ao escuro", () => {
  const r = encherDias([pedido(1, 10, null, "Preto"), pedido(1, 10, null, "Branco"), pedido(1, 10, null, "Sem pintura")], DIAS.slice(0, 1), CAP);
  assert.deepEqual(r.dias[0].pedidos.map((p) => p.itens[0].cor), ["Sem pintura", "Branco", "Preto"]);
  assert.ok(ordemDaCor("Branco + Ceramica") > ordemDaCor("Branco"));
  assert.equal(ordemDaCor("Cor a definir"), 99);
});

test("rota estimada: vizinho mais próximo, volta à fábrica, entregas extras na mesma cidade e diesel", () => {
  const params = { origem: { lat: 0, lng: 0 }, fatorDeEstrada: 1, kmUrbanoPorEntregaExtra: 5, kmPorLitro: 4, precoDiesel: 6 };
  const a = { cidade: "A", lat: 0, lng: 0.5, entregas: 2, kg: 1 };
  const b = { cidade: "B", lat: 0, lng: 0.2, entregas: 1, kg: 1 };
  const r = estimarRota([a, b, { cidade: "X", entregas: 1 }], params);
  assert.deepEqual(r.paradas.map((p) => p.cidade), ["B", "A"]);
  const esperado = Math.round(distanciaKm(params.origem, a) * 2 + 5);
  assert.equal(r.km, esperado);
  assert.deepEqual(r.semCoordenada, ["X"]);
  assert.equal(r.diesel, Math.round((esperado / 4) * 6 * 100) / 100);
  assert.equal(r.pedagio, null);
});
