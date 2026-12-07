import test from "node:test";
import assert from "node:assert/strict";
import { distanciaKm, distribuirNosDias, encaixarNaFolga, estimarRota, ordemDaCor } from "../src/programacao-diaria.mjs";

let n = 0;
const pedido = (rota, metros, prazo, cor = "Sem pintura", perfil = "TR25", cola = false) => ({
  numero: ++n, codigo: `PD ${n}`, cidade: `Cidade ${rota}`, rotaNumero: rota, prazo, bobinaKg: metros * 3.2,
  itens: [{ perfil, cor, bobinaKg: metros * 3.2, metros, colaTubos: cola ? metros / 25 : 0 }],
});
const CAP = { corte: 1500, pintura: 1000, colagem: 1000, expedicao: 1500, logistica: 1500 };

test("divide nos dias pela capacidade de cada setor, região mais urgente primeiro e junta", () => {
  const pedidos = [pedido(1, 600, "2026-12-20"), pedido(1, 600, "2026-12-20"), pedido(11, 600, "2026-11-01"), pedido(11, 600, "2026-11-02"), pedido(14, 600, "2026-12-30")];
  const r = distribuirNosDias(pedidos, ["2026-12-07", "2026-12-08", "2026-12-09"], CAP);
  assert.deepEqual(r.dias.map((d) => d.regioes), [["Grande SP / capital"], ["Sorocaba e região"], ["Litoral"]]);
  assert.deepEqual(r.dias.map((d) => d.setores.corte.m2), [1200, 1200, 600]);
  assert.equal(r.dias[0].setores.corte.ocupacao, 80);
  assert.equal(r.naoCouberam.length, 0);
});

test("colagem limita o dia; o que não cabe em nenhum dia volta para a carteira; pedido menor aproveita a folga", () => {
  const pedidos = [pedido(1, 600, "2026-11-01", "Sem pintura", "TR40", true), pedido(1, 600, "2026-11-02", "Sem pintura", "TR40", true), pedido(1, 600, "2026-11-03", "Sem pintura", "TR40", true), pedido(1, 300, "2026-11-04")];
  const r = distribuirNosDias(pedidos, ["2026-12-07", "2026-12-08"], CAP);
  assert.deepEqual(r.dias.map((d) => d.setores.colagem.m2), [600, 600]);
  assert.equal(r.naoCouberam.length, 1);
  assert.equal(r.dias.reduce((t, d) => t + d.pedidos.length, 0), 3);
  assert.ok(r.dias.every((d) => d.setores.corte.m2 <= 1500));
  assert.ok(r.avisos.some((a) => a.includes("voltaram para a próxima semana")));
});

test("pedido maior que um dia é dividido em dias seguidos, sem passar a capacidade", () => {
  const grande = pedido(1, 2600, null);
  const r = distribuirNosDias([pedido(1, 200, null), grande], ["2026-12-07", "2026-12-08", "2026-12-09"], CAP);
  assert.ok(r.dias.every((d) => d.setores.corte.m2 <= 1500));
  const partes = r.dias.flatMap((d) => d.pedidos.filter((p) => p.parte));
  assert.deepEqual(partes.map((p) => `${p.parte.numero}/${p.parte.de}`), ["1/2", "2/2"]);
  assert.equal(partes[0].parte.pedido, grande);
  assert.equal(partes.reduce((t, p) => t + p.itens[0].metros, 0), 2600);
  assert.equal(r.naoCouberam.length, 0);
  assert.ok(r.avisos.some((a) => a.includes("dividido em 2 dias")));
});

test("pedido dividido que não cabe inteiro na semana volta todo para a carteira", () => {
  const grande = pedido(1, 2600, null);
  const r = distribuirNosDias([grande], ["2026-12-07"], CAP);
  assert.deepEqual(r.naoCouberam, [grande]);
  assert.equal(r.dias[0].pedidos.length, 0);
});

test("encaixa pedidos da reserva na folga dos dias, na região dele e com preferência", () => {
  const r = distribuirNosDias([pedido(11, 1400, "2026-11-01"), pedido(1, 1000, "2026-11-05")], ["2026-12-07", "2026-12-08"], CAP);
  const semRecebivel = pedido(1, 400, null);
  const comRecebivel = { ...pedido(1, 400, null), aReceber: 500 };
  const grande = pedido(1, 900, null);
  const encaixados = encaixarNaFolga(r, [grande, semRecebivel, comRecebivel], { preferir: (p) => p.aReceber > 1 });
  assert.deepEqual(encaixados.map((p) => p.codigo), [comRecebivel.codigo]); // preferido; depois disso não cabe mais nada
  assert.equal(r.dias[1].setores.corte.m2, 1400); // foi para o dia da região Sorocaba
  assert.ok(r.dias.every((d) => d.setores.corte.m2 <= 1500));
});

test("sequência do dia: perfil, depois cor do claro ao escuro", () => {
  const r = distribuirNosDias([pedido(1, 10, null, "Preto"), pedido(1, 10, null, "Branco"), pedido(1, 10, null, "Sem pintura")], ["2026-12-07"], CAP);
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
