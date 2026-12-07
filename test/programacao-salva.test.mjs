import test from "node:test";
import assert from "node:assert/strict";
import { abrirBanco } from "../src/db.mjs";
import { excluirSemana, gerarProgramacao, salvarSemana } from "../src/programacao.mjs";
import { lerConfig, restaurarConfig, salvarConfig, validarConfig } from "../src/programacao-config.mjs";

const AGORA = "2026-12-04T12:00:00Z";
/** Banco em memória com pedidos liberados: [numero, metros, valorTotal, recebido]. Cada metro = 3,2 kg de bobina. */
function banco(pedidos) {
  const db = abrirBanco(":memory:");
  const rodar = (sql, ...v) => db.prepare(sql).run(...v);
  rodar("INSERT INTO cliente (id, nome, municipio, uf, raw_json, atualizado_em) VALUES (1, 'Cliente', 'Sorocaba', 'SP', '{}', ?)", AGORA);
  rodar("INSERT INTO produto (id, descricao, raw_json, atualizado_em) VALUES (1, 'TELHA SIMPLES TR25', '{}', ?)", AGORA);
  for (const [numero, metros, valor, recebido] of pedidos) {
    rodar("INSERT INTO pedido (id, numero, codigo, id_cliente, data_emissao, valor_total, raw_json, atualizado_em) VALUES (?, ?, ?, 1, '2026-11-01', ?, '{}', ?)", numero, numero, `PD 0${numero}`, valor, AGORA);
    rodar("INSERT INTO pedido_material (pedido_id, bobina_kg, calculado_em) VALUES (?, ?, ?)", numero, metros * 3.2, AGORA);
    rodar("INSERT INTO pedido_item (id, pedido_id, id_produto, status, raw_json) VALUES (?, ?, 1, 2, '{}')", numero, numero);
    rodar("INSERT INTO item_calculo (item_id, pedido_id, categoria, situacao, metros, bobina_kg, calculado_em) VALUES (?, ?, 'SIMPLES', 'calculado', ?, ?, ?)", numero, numero, metros, metros * 3.2, AGORA);
    if (recebido) rodar("INSERT INTO conta_receber (id, pedido_numero, recebido, raw_json, atualizado_em) VALUES (?, ?, ?, '{}', ?)", numero, numero, recebido, AGORA);
  }
  return db;
}
const HOJE = "2026-12-04";
const mes = (db, hoje = HOJE) => gerarProgramacao(db, { mes: "2026-12", hoje });
const dias1 = { "2026-12-07": [1500, 1501], "2026-12-08": [1502], "2026-12-09": [], "2026-12-10": [], "2026-12-11": [] };

test("valor a receber por dia, por pedido e por carga", () => {
  const db = banco([[1500, 100, 1000, 200], [1501, 100, 500, 500]]);
  const s = mes(db).semanas[0];
  const comPedidos = s.dias.filter((d) => d.pedidos.length);
  assert.equal(s.dias.reduce((t, d) => t + d.aReceber, 0), 800);
  assert.equal(comPedidos[0].pedidos.find((p) => p.numero === 1500).aReceberNoDia, 800);
  assert.equal(comPedidos[0].cargas[0].aReceber, comPedidos[0].aReceber);
});

test("semana gravada fica como o PCP deixou e seus pedidos saem das outras semanas", () => {
  const db = banco([[1500, 100, 1000, 0], [1501, 100, 300, 0], [1502, 100, 700, 0], [1503, 100, 100, 0]]);
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { ...dias1, "2026-12-07": [1501, 1500] }, por: "pcp@teste", hoje: HOJE });
  const r = mes(db);
  const s1 = r.semanas[0];
  assert.equal(s1.salva.por, "pcp@teste");
  assert.deepEqual(s1.dias[0].pedidos.map((p) => p.numero), [1501, 1500]); // ordem do PCP, sem reordenar
  assert.equal(s1.dias.length, 5);
  assert.equal(s1.dias[0].aReceber, 1300);
  assert.equal(s1.dias[1].aReceber, 700);
  assert.deepEqual(r.semanas[1].pedidos.map((p) => p.numero), [1503]); // o que não está gravado vai para a próxima
  assert.equal(r.disponiveis.find((p) => p.numero === 1500).onde.gravada, true);
  excluirSemana(db, "2026-12-07");
  assert.equal(mes(db).semanas[0].salva, null);
});

test("mesmo pedido em dois dias vira partes iguais e o valor entra na última", () => {
  const db = banco([[1500, 200, 1000, 0]]);
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { "2026-12-07": [1500], "2026-12-08": [1500] }, hoje: HOJE });
  const s = mes(db).semanas[0];
  assert.deepEqual(s.dias.map((d) => d.pedidos[0].parte), [{ numero: 1, de: 2 }, { numero: 2, de: 2 }]);
  assert.deepEqual(s.dias.map((d) => d.setores.corte.m2), [100, 100]);
  assert.deepEqual(s.dias.map((d) => d.aReceber), [0, 1000]);
  assert.equal(s.pedidos.length, 1);
});

test("à mão pode passar da capacidade, mas avisa; pedido que sai da carteira continua na semana gravada", () => {
  const db = banco([[1500, 1600, 1000, 0]]);
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { "2026-12-07": [1500] }, hoje: HOJE });
  assert.ok(mes(db).semanas[0].avisos.some((a) => a.includes("acima da capacidade")));
  db.prepare("UPDATE pedido SET liberado = 0 WHERE numero = 1500").run();
  const s = mes(db).semanas[0];
  assert.equal(s.dias[0].pedidos[0].foraDaCarteira, true);
  assert.ok(s.avisos.some((a) => a.includes("Saíram da carteira")));
  // continua dando para editar a semana com ele
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { "2026-12-07": [], "2026-12-08": [1500] }, hoje: HOJE });
  assert.equal(mes(db).semanas[0].dias[1].pedidos.length, 1);
});

test("recusa plano inválido, pedido fora da carteira e pedido já gravado em outra semana", () => {
  const db = banco([[1500, 100, 0, 0]]);
  const gravar = (inicio, dias) => salvarSemana(db, db, { inicio, dias, hoje: HOJE });
  assert.throws(() => gravar("2026-12-08", { "2026-12-08": [1500] }), /Semana inválida/);
  assert.throws(() => gravar("2026-12-07", { "2026-12-14": [1500] }), /da própria semana/);
  assert.throws(() => gravar("2026-12-07", { "2026-12-07": [9999] }), /não está na carteira/);
  gravar("2026-12-07", { "2026-12-07": [1500] });
  assert.throws(() => gravar("2026-12-14", { "2026-12-14": [1500] }), /já está na semana gravada de 07\/12/);
});

test("regras editáveis: capacidade, dias sem produção e validação", () => {
  const db = banco([[1500, 100, 0, 0]]);
  salvarConfig(db, { capacidade: { corte: 2000 }, feriados: ["2026-12-08"], precoDiesel: 7 }, "pcp@teste");
  const r = mes(db);
  assert.equal(r.parametros.capacidadeDiaria.corte, 2000);
  assert.equal(r.parametros.capacidadeDiaria.colagem, 1000);
  assert.equal(r.logistica.precoDiesel, 7);
  assert.equal(r.semanas[0].dias.length, 4);
  assert.equal(r.regras.alteradoPor, "pcp@teste");
  assert.throws(() => validarConfig({ capacidade: { corte: 0 } }), /Capacidade de Corte/);
  assert.throws(() => validarConfig({ maximoAntigos: 2 }), /antigos/);
  assert.throws(() => validarConfig({ feriados: ["2026-02-30"] }), /datas válidas/);
  restaurarConfig(db);
  assert.equal(lerConfig(db).config.capacidade.corte, 1500);
});
