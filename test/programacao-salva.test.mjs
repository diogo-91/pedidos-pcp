import test from "node:test";
import assert from "node:assert/strict";
import { abrirBanco } from "../src/db.mjs";
import { excluirSemana, gerarProgramacao, registrarAdiantados, salvarSemana, transferirPedido } from "../src/programacao.mjs";
import { atualizarDoNomus, atualizarDoPcp, lerCancelados, tirarReativados } from "../src/cancelados.mjs";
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
  // o corte do 1º dia é na semana anterior: leva só a 1ª parte, e a 2ª é cortada na segunda
  assert.deepEqual(s.dias.map((d) => d.setores.corte.m2), [100, 100]);
  assert.equal(s.dias[0].adiantados.corte.length, 0);
  assert.equal(s.dias[1].pedidos[0].cortadoEm, null);
  assert.equal(s.setores.corte.m2, 200);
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
  // fica na semana, mas não entra mais na matéria-prima
  assert.equal(s.bobinaKg, 0);
  assert.equal(s.materiais.bobinaKg, 0);
  assert.equal(s.dias[0].bobinaKg, 0);
  assert.equal(s.dias[0].materiais.bobinaKg, 0);
  assert.equal(s.dias[0].pedidos[0].bobinaKg, 0);
  assert.deepEqual(s.pedidos[0].consumo, {});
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

test("transfere para outra semana e para outro mês, gravando as duas", () => {
  const db = banco([[1500, 100, 1000, 0], [1501, 100, 300, 0]]);
  const transferir = (de, para, numero = 1500) => transferirPedido(db, db, { numero, de, para, por: "pcp@teste", hoje: HOJE });
  const semana = (m, inicio) => gerarProgramacao(db, { mes: m, hoje: HOJE }).semanas.find((s) => s.inicio === inicio);
  const numeros = (s) => s.dias.flatMap((d) => d.pedidos.map((p) => p.numero));
  const diaDe = (s, n) => s.dias.find((d) => d.pedidos.some((p) => p.numero === n))?.dia;

  // semana 1 (calculada) → terça da semana 2 (calculada): as duas ficam gravadas
  transferir({ inicio: "2026-12-07", dia: diaDe(semana("2026-12", "2026-12-07"), 1500) }, { inicio: "2026-12-14", dia: "2026-12-15" });
  assert.deepEqual(numeros(semana("2026-12", "2026-12-07")), [1501]);
  assert.equal(diaDe(semana("2026-12", "2026-12-14"), 1500), "2026-12-15");
  assert.ok(semana("2026-12", "2026-12-07").salva && semana("2026-12", "2026-12-14").salva);

  // semana gravada → outro mês
  transferir({ inicio: "2026-12-14" }, { inicio: "2027-01-04", dia: "2027-01-06" });
  assert.deepEqual(numeros(semana("2026-12", "2026-12-14")), []);
  assert.equal(diaDe(semana("2027-01", "2027-01-04"), 1500), "2027-01-06");

  // dentro da mesma semana
  transferir({ inicio: "2027-01-04", dia: "2027-01-06" }, { inicio: "2027-01-04", dia: "2027-01-08" });
  assert.equal(diaDe(semana("2027-01", "2027-01-04"), 1500), "2027-01-08");

  assert.throws(() => transferir({ inicio: "2026-12-14" }, { inicio: "2026-12-21", dia: "2026-12-21" }), /não está mais nessa semana/);
  assert.throws(() => transferir({ inicio: "2027-01-04" }, { inicio: "2026-12-14", dia: "2026-12-30" }), /da própria semana/);
});

test("lista os destinos de transferência até 3 meses à frente", () => {
  const destinos = mes(banco([[1500, 100, 0, 0]])).destinos;
  assert.equal(destinos[0].inicio, "2026-12-07");
  assert.deepEqual(destinos[0].dias, ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
  assert.ok(destinos.some((d) => d.inicio.startsWith("2027-03")));
});

test("o corte adiantado de hoje é registrado e não volta para a lista no dia seguinte", () => {
  const db = banco([[1500, 100, 1000, 0], [1501, 100, 300, 0]]);
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { "2026-12-08": [1500], "2026-12-10": [1501] }, hoje: HOJE });
  const naSegunda = mes(db, "2026-12-07"); // segunda: corta para terça e adianta o de quinta
  assert.deepEqual(naSegunda.registro.deHoje.find((r) => r.etapa === "corte").chaves, ["1500", "1501"]);
  registrarAdiantados(db, naSegunda.registro);
  const naTerca = mes(db, "2026-12-08").semanas[0];
  assert.equal(naTerca.dias[1].pedidos[0].cortadoEm, "2026-12-07");
  assert.equal(naTerca.dias[1].setores.corte.m2, 0);
});

/** Pedidos que ainda aparecem para cortar a partir de `data`. */
const aCortar = (semana, data) => [...new Set(semana.dias.filter((d) => d.corte >= data).flatMap((d) => [
  ...d.pedidos.filter((p) => !p.cortadoEm).map((p) => p.numero), ...d.adiantados.corte.map((a) => a.numero),
]))];
const comSegunda = () => {
  const db = banco([[1500, 100, 10, 0], [1501, 100, 10, 0]]);
  salvarSemana(db, db, { inicio: "2026-12-14", dias: { "2026-12-14": [1500], "2026-12-16": [1501] }, hoje: "2026-12-08" });
  const ver = (hoje) => {
    const r = mes(db, hoje);
    registrarAdiantados(db, r.registro);
    return r.semanas.find((s) => s.inicio === "2026-12-14");
  };
  return { db, ver };
};

test("o que foi para o corte de sexta não volta, mesmo que ninguém abra a tela na sexta", () => {
  const { ver } = comSegunda();
  ver("2026-12-10"); // quinta: a lista da sexta (só o 1500, de segunda) já fica guardada
  assert.deepEqual(aCortar(ver("2026-12-14"), "2026-12-14"), [1501]);
});

test("pedido já cortado e depois movido de dia não é cortado de novo", () => {
  const { db, ver } = comSegunda();
  ver("2026-12-10");
  ver("2026-12-11");
  salvarSemana(db, db, { inicio: "2026-12-14", dias: { "2026-12-16": [1501], "2026-12-17": [1500] }, hoje: "2026-12-14" });
  const s = ver("2026-12-14");
  assert.deepEqual(aCortar(s, "2026-12-14"), [1501]);
  assert.equal(s.dias.find((d) => d.dia === "2026-12-17").pedidos[0].cortadoEm, "2026-12-11");
});

test("com o Apontamento lido, pedido levado adiante sem ter começado volta a ser cortado", () => {
  const { db, ver } = comSegunda();
  const comecou = (n) => db.prepare("INSERT INTO pedido_iniciado (numero, visto_em) VALUES (?, ?)").run(n, AGORA);
  comecou(9999); // o quadro foi lido, mas o 1500 não aparece em produção
  ver("2026-12-10");
  ver("2026-12-11"); // o 1500 foi mandado cortar na sexta
  salvarSemana(db, db, { inicio: "2026-12-14", dias: { "2026-12-16": [1501], "2026-12-17": [1500] }, hoje: "2026-12-14" });
  assert.deepEqual(aCortar(ver("2026-12-14"), "2026-12-14").sort(), [1500, 1501]); // o corte de sexta não aconteceu
  comecou(1500);
  const cortado = ver("2026-12-14").dias.find((d) => d.dia === "2026-12-17");
  assert.equal(cortado.pedidos[0].cortadoEm, "2026-12-11");
});

test("a sexta leva a lista de corte da segunda seguinte, mesmo de outro mês", () => {
  const db = banco([[1500, 100, 10, 0]]);
  salvarSemana(db, db, { inicio: "2027-01-04", dias: { "2027-01-04": [1500] }, hoje: HOJE });
  const quinta = mes(db, "2026-12-31").semanas.at(-1).dias.at(-1); // 31/12 (01/01 é feriado)
  assert.equal(quinta.dia, "2026-12-31");
  assert.equal(quinta.corteNesteDia.para, "2027-01-04");
  assert.deepEqual(quinta.corteNesteDia.linhas.corte.map((l) => [l.numero, l.m, l.producao]), [[1500, 100, "2027-01-04"]]);
  assert.equal(quinta.corteNesteDia.setores.corte.m2, 100);
});

/** Põe mais um pedido liberado no banco do teste (como se tivesse chegado do Nomus). */
function chegou(db, numero, metros) {
  const rodar = (sql, ...v) => db.prepare(sql).run(...v);
  rodar("INSERT INTO pedido (id, numero, codigo, id_cliente, data_emissao, valor_total, raw_json, atualizado_em) VALUES (?, ?, ?, 1, '2026-12-04', 100, '{}', ?)", numero, numero, `PD 0${numero}`, AGORA);
  rodar("INSERT INTO pedido_material (pedido_id, bobina_kg, calculado_em) VALUES (?, ?, ?)", numero, metros * 3.2, AGORA);
  rodar("INSERT INTO pedido_item (id, pedido_id, id_produto, status, raw_json) VALUES (?, ?, 1, 2, '{}')", numero, numero);
  rodar("INSERT INTO item_calculo (item_id, pedido_id, categoria, situacao, metros, bobina_kg, calculado_em) VALUES (?, ?, 'SIMPLES', 'calculado', ?, ?, ?)", numero, numero, metros, metros * 3.2, AGORA);
}
/** Abre a tela como o servidor faz (guarda a fila) e devolve { numero: [dias] } de dezembro. */
function lugares(db, hoje = HOJE) {
  const r = mes(db, hoje);
  registrarAdiantados(db, r.registro);
  const onde = {};
  for (const s of r.semanas) for (const d of s.dias) for (const p of d.pedidos) (onde[p.numero] ??= []).push(d.dia);
  return onde;
}
/** 12 pedidos de 700 m: dois por dia, então enchem seis dias e sobram 100 m em cada um. */
const cheia = () => banco(Array.from({ length: 12 }, (_, k) => [1500 + k, 700, 100, 0]));

test("pedido novo entra no primeiro dia com espaço, sem mudar ninguém de lugar", () => {
  const db = cheia();
  const antes = lugares(db);
  chegou(db, 1600, 700); // não cabe nas sobras de 100 m
  chegou(db, 1601, 100); // cabe na primeira sobra
  const depois = lugares(db);
  for (const n of Object.keys(antes)) assert.deepEqual(depois[n], antes[n], `PD ${n} mudou de dia`);
  assert.deepEqual(depois[1601], ["2026-12-07"]);
  assert.ok(depois[1600][0] > "2026-12-07");
  assert.deepEqual(lugares(db), depois); // abrir de novo não muda nada
});

test("pedido novo não entra em dia que já foi para o corte", () => {
  const db = cheia();
  lugares(db, "2026-12-04");
  chegou(db, 1600, 100);
  assert.deepEqual(lugares(db, "2026-12-08")[1600], ["2026-12-10"]); // 08 e 09 já foram cortados (07 e 08)
});

test("pedido que sai da carteira deixa o espaço para o próximo que chegar; os outros ficam", () => {
  const db = cheia();
  const antes = lugares(db);
  const saiu = Number(Object.keys(antes).find((n) => antes[n][0] === "2026-12-08"));
  db.prepare("UPDATE pedido SET liberado = 0 WHERE numero = ?").run(saiu);
  const sem = lugares(db);
  for (const n of Object.keys(sem)) assert.deepEqual(sem[n], antes[n]);
  chegou(db, 1600, 700);
  assert.deepEqual(lugares(db)[1600], ["2026-12-08"]);
});

test("mudar a capacidade monta a fila de novo", () => {
  const db = cheia();
  lugares(db);
  salvarConfig(db, { capacidade: { corte: 700, corteForro: 300, pintura: 1000, colagem: 1000, expedicao: 700, logistica: 1750 } });
  const onde = lugares(db);
  const porDia = Object.values(onde).reduce((t, [d]) => ({ ...t, [d]: (t[d] ?? 0) + 1 }), {});
  assert.ok(Object.values(porDia).every((n) => n === 1));
});

test("pedido de semana encerrada fica só com a primeira data: não volta para a fila, tenha ou não chegado na expedição", () => {
  const db = banco([[1500, 100, 1000, 200], [1501, 100, 500, 500], [1502, 100, 500, 500]]);
  salvarSemana(db, db, { inicio: "2026-12-07", dias: dias1, hoje: HOJE });
  db.prepare("INSERT INTO pedido_feito (numero, visto_em) VALUES (1500, ?), (1502, ?)").run(AGORA, AGORA);
  const depois = gerarProgramacao(db, { mes: "2026-12", hoje: "2026-12-14" });
  const numeros = (semanas) => semanas.flatMap((s) => s.dias.flatMap((d) => d.pedidos.map((p) => p.numero)));
  const [passada, ...seguintes] = depois.semanas;
  assert.deepEqual(numeros([passada]).sort(), [1500, 1501, 1502]); // a semana gravada continua como foi feita
  assert.deepEqual(numeros(seguintes), []); // 1501 não chegou na expedição, mas já tem a data da semana gravada
  assert.ok(depois.disponiveis.some((p) => p.numero === 1500)); // o PCP ainda consegue incluir à mão
});

test("pedido feito que não esteve em semana encerrada continua sendo programado", () => {
  const db = banco([[1600, 100, 1000, 200]]);
  db.prepare("INSERT INTO pedido_feito (numero, visto_em) VALUES (1600, ?)").run(AGORA);
  assert.ok(mes(db).semanas.some((s) => s.dias.some((d) => d.pedidos.some((p) => p.numero === 1600))));
});

test("dá para tirar um pedido de semana encerrada mesmo com outros dela já gravados em semana seguinte", () => {
  const db = banco([[1500, 100, 1000, 0], [1501, 100, 300, 0], [1502, 100, 700, 0]]);
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { "2026-12-07": [1500, 1501] }, hoje: HOJE });
  const depois = "2026-12-14";
  salvarSemana(db, db, { inicio: "2026-12-14", dias: { "2026-12-14": [1500, 1502] }, hoje: depois });
  db.prepare("UPDATE pedido SET liberado = 0 WHERE numero = 1501").run(); // cancelado
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { "2026-12-07": [1500] }, hoje: depois });
  const s = gerarProgramacao(db, { mes: "2026-12", hoje: depois }).semanas.find((x) => x.inicio === "2026-12-07");
  assert.deepEqual(s.dias[0].pedidos.map((p) => p.numero), [1500]);
  // pedido que não estava nela continua sem poder entrar se já está em outra semana
  assert.throws(() => salvarSemana(db, db, { inicio: "2026-12-07", dias: { "2026-12-07": [1500, 1502] }, hoje: depois }), /já está na semana gravada/);
});

test("cancelado sai dos dias, das contas e da carteira, aparece à parte e continua gravado quando a semana é editada", async () => {
  const db = banco([[1500, 100, 1000, 0], [1501, 100, 300, 0], [1502, 100, 700, 0]]);
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { ...dias1, "2026-12-07": [1500, 1501], "2026-12-08": [] }, hoje: HOJE });
  const lista = (statusDo1500) => async () => ({ ok: true, json: async () => ({ pedidos: [{ numero: 1500, statusPcp: statusDo1500 }, { numero: 1502, statusPcp: "CANCELADO" }] }) });
  assert.equal(await atualizarDoPcp(db, "http://pcp", { buscar: lista("CANCELADO") }), true);
  let r = mes(db);
  const s = r.semanas[0];
  assert.deepEqual(s.dias[0].pedidos.map((p) => p.numero), [1501]);
  assert.deepEqual(s.cancelados.map((p) => [p.numero, p.dia, p.m2]), [[1500, "2026-12-07", 100]]);
  assert.equal(s.bobinaKg, 320);
  assert.equal(s.materiais.bobinaKg, 320);
  assert.equal(s.dias[0].aReceber, 300);
  assert.equal(s.dias[0].setores.corte.m2 <= 100, true);
  assert.equal(r.disponiveis.some((p) => p.numero === 1500 || p.numero === 1502), false);
  assert.equal(r.semanas.some((x) => x.pedidos.some((p) => p.numero === 1502)), false);
  // a tela grava sem o cancelado; ele continua no dia
  salvarSemana(db, db, { inicio: "2026-12-07", dias: { ...dias1, "2026-12-07": [1501], "2026-12-08": [] }, hoje: HOJE });
  assert.deepEqual(mes(db).semanas[0].cancelados.map((p) => p.numero), [1500]);
  // desfeito no PCP, volta para o dia
  await atualizarDoPcp(db, "http://pcp", { buscar: lista("EM PRODUÇÃO") });
  assert.deepEqual(mes(db).semanas[0].dias[0].pedidos.map((p) => p.numero).sort(), [1500, 1501]);
});

test("cancelado no Nomus: só quando todos os itens estão cancelados ou devolvidos", async () => {
  const db = banco([]);
  const consultas = [];
  const nomus = { todasAsPaginas: async (_e, { query }) => (consultas.push(query), [
    { codigoPedido: "PD 01500", idEmpresa: 3, itensPedido: [{ status: 6 }, { status: 8 }] },
    { codigoPedido: "PD 01501", idEmpresa: 3, itensPedido: [{ status: 6 }, { status: 4 }] },
    { codigoPedido: "PD 01500", idEmpresa: 1, itensPedido: [{ status: 4 }] },
  ]) };
  const pedidos = [{ numero: 1500, codigo: "PD 01500" }, { numero: 1501, codigo: "PD 01501" }];
  const vistos = new Map();
  assert.equal(await atualizarDoNomus(db, nomus, pedidos, { vistos, idEmpresa: 3 }), true);
  assert.deepEqual([...lerCancelados(db)], [1500]);
  await atualizarDoNomus(db, nomus, pedidos, { vistos, idEmpresa: 3 }); // perguntado há pouco: não consulta de novo
  assert.equal(consultas.length, 1);
  // reativado no Nomus: volta para a carteira e deixa de contar como cancelado
  assert.equal(tirarReativados(db, [1500], vistos), true);
  assert.deepEqual([...lerCancelados(db)], []);
  assert.equal(vistos.has(1500), false);
});
