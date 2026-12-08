import test from "node:test";
import assert from "node:assert/strict";
import { adiantarEtapas, distanciaKm, encherDias, estimarRota, ordemDaCor } from "../src/programacao-diaria.mjs";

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

const entrada = (chave, corte, pintura = 0, corteForro = 0) => ({ chave, carga: { corte, corteForro, pintura } });
const semanaDeCorte = () => [
  { dia: "2026-12-08", corte: "2026-12-07", entradas: [entrada("1", 1000, 400)] },
  { dia: "2026-12-09", corte: "2026-12-08", entradas: [entrada("2", 800, 800), entrada("3", 400)] },
  { dia: "2026-12-10", corte: "2026-12-09", entradas: [entrada("4", 900, 500), entrada("S", 0, 100)] },
];
const CAPACIDADE = { corte: 1500, corteForro: 300, pintura: 1000 };

test("corte com folga adianta os próximos dias, sem passar a capacidade", () => {
  const r = adiantarEtapas(semanaDeCorte(), CAPACIDADE, { hoje: "2026-12-07" });
  assert.deepEqual(r.dias[0].corte.adiantados.map((e) => [e.chave, e.producao]), [["3", "2026-12-09"]]);
  assert.equal(r.dias[0].corte.uso, 1400);
  assert.equal(r.dias[1].corte.uso, 800); // só o 2: o 3 já foi cortado e o 4 não cabe junto
  assert.equal(r.dias[1].corte.feitosAntes.get("3"), "2026-12-07");
  assert.deepEqual(r.planejado.corte["2026-12-07"], ["1", "3"]);
});

test("pintura só adianta o que já foi cortado; serviço de pintura não precisa de corte", () => {
  const r = adiantarEtapas(semanaDeCorte(), CAPACIDADE, { hoje: "2026-12-07" });
  // Em 08/12 o pedido 2 ainda não passaria (800 não cabe com os 400 do dia) e o 4 não foi cortado: entra o serviço.
  assert.deepEqual(r.dias[0].pintura.adiantados.map((e) => e.chave), ["S"]);
  assert.equal(r.dias[0].pintura.uso, 500);
  assert.equal(r.dias[2].pintura.feitosAntes.get("S"), "2026-12-08");
});

test("dia que já passou não recebe adiantamento; o registrado continua valendo e a lista de hoje não muda", () => {
  const passou = adiantarEtapas(semanaDeCorte(), CAPACIDADE, { hoje: "2026-12-08" });
  assert.equal(passou.dias[0].corte.adiantados.length, 0);
  const comRegistro = adiantarEtapas(semanaDeCorte(), CAPACIDADE, { hoje: "2026-12-08", registrado: { corte: { "2026-12-07": ["3"] } } });
  assert.equal(comRegistro.dias[1].corte.feitosAntes.get("3"), "2026-12-07");
  const congelada = adiantarEtapas(semanaDeCorte(), CAPACIDADE, { hoje: "2026-12-07", registrado: { corte: { "2026-12-07": [] } } });
  assert.equal(congelada.dias[0].corte.adiantados.length, 0);
});

test("só adianta o que é produzido na mesma semana: a sexta corta só o de segunda", () => {
  const dias = [
    { dia: "2026-12-18", corte: "2026-12-17", entradas: [entrada("qui", 100, 100)] },
    { dia: "2026-12-21", corte: "2026-12-18", entradas: [entrada("seg", 100, 100)] },
    { dia: "2026-12-22", corte: "2026-12-21", entradas: [entrada("ter", 100, 100)] },
  ];
  const r = adiantarEtapas(dias, CAPACIDADE, { hoje: "2026-12-17" });
  assert.deepEqual(r.planejado.corte["2026-12-17"], ["qui"]); // quinta não puxa a semana que vem
  assert.deepEqual(r.planejado.corte["2026-12-18"], ["seg"]); // sexta: só a segunda
  assert.deepEqual(r.planejado.corte["2026-12-21"], ["ter"]);
  assert.equal(r.dias.flatMap((d) => d.pintura.adiantados).length, 0);
  // o que já estava na lista de hoje continua nela, para não sumir do controle do que foi cortado
  const jaRecebida = adiantarEtapas(dias, CAPACIDADE, { hoje: "2026-12-17", registrado: { corte: { "2026-12-17": ["qui", "ter"] } } });
  assert.deepEqual(jaRecebida.dias[0].corte.adiantados.map((e) => e.chave), ["ter"]);
});

test("a chapa forro adianta sozinha mesmo com o corte da telha cheio; no corte, o que vai ser pintado vem antes", () => {
  const r = adiantarEtapas([
    { dia: "2026-12-08", corte: "2026-12-07", entradas: [entrada("1", 1500)] },
    { dia: "2026-12-09", corte: "2026-12-08", entradas: [entrada("F", 200, 0, 200)] },
  ], CAPACIDADE, { hoje: "2026-12-07" });
  assert.deepEqual(r.dias[0].corteForro.adiantados.map((e) => e.chave), ["F"]);
  assert.equal(r.dias[0].corte.adiantados.length, 0);
  const p = adiantarEtapas([
    { dia: "2026-12-08", corte: "2026-12-07", entradas: [entrada("1", 1000)] },
    { dia: "2026-12-09", corte: "2026-12-08", entradas: [entrada("2", 500), entrada("3", 500, 500)] },
  ], CAPACIDADE, { hoje: "2026-12-07" });
  assert.deepEqual(p.dias[0].corte.adiantados.map((e) => e.chave), ["3"]);
});
