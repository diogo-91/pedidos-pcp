import test from "node:test";
import assert from "node:assert/strict";
import { distanciaKm, distribuirNosDias, estimarRota, ordemDaCor } from "../src/programacao-diaria.mjs";

let n = 0;
const pedido = (rota, kg, prazo, cor = "Sem pintura", perfil = "TR25") => ({
  numero: ++n, codigo: `PD ${n}`, cidade: `Cidade ${rota}`, rotaNumero: rota, prazo, bobinaKg: kg,
  itens: [{ perfil, cor, bobinaKg: kg, metros: kg / 3.2 }],
});

test("divide a semana nos dias mantendo cada região junta e a mais urgente primeiro", () => {
  const pedidos = [pedido(1, 3000, "2026-12-20"), pedido(1, 3000, "2026-12-20"), pedido(11, 3000, "2026-11-01"), pedido(11, 3000, "2026-11-02"), pedido(14, 3000, "2026-12-30")];
  const r = distribuirNosDias(pedidos, ["2026-12-07", "2026-12-08", "2026-12-09"], 15000);
  assert.equal(r.meta, 5000);
  assert.deepEqual(r.dias.map((d) => d.regioes), [["Grande SP / capital"], ["Grande SP / capital", "Sorocaba e região"], ["Sorocaba e região", "Litoral"]]);
  assert.deepEqual(r.dias.map((d) => d.bobinaKg), [3000, 6000, 6000]); // limites acumulados equilibram os dias
  assert.equal(r.dias.reduce((t, d) => t + d.pedidos.length, 0), 5);
});

test("sequência do dia: perfil, depois cor do claro ao escuro", () => {
  const r = distribuirNosDias([pedido(1, 10, null, "Preto"), pedido(1, 10, null, "Branco"), pedido(1, 10, null, "Sem pintura")], ["2026-12-07"], 1000);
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
