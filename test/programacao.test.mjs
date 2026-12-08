import test from "node:test";
import assert from "node:assert/strict";
import { diaDoCorte, feriadosDoAno, gerarProgramacao, semanasDoMes } from "../src/programacao.mjs";

test("feriados nacionais: fixos, Sexta-feira Santa e extras", () => {
  const f = feriadosDoAno(2027, "2027-08-15");
  assert.ok(f.has("2027-01-01") && f.has("2027-12-25") && f.has("2027-11-20"));
  assert.ok(f.has("2027-03-26")); // Páscoa 28/03/2027
  assert.ok(f.has("2027-08-15"));
  assert.ok(feriadosDoAno(2026, "").has("2026-04-03")); // Páscoa 05/04/2026
});

test("semanas do mês: Semana 1 na primeira segunda-feira, segunda a sexta, sem feriados", () => {
  const dez = semanasDoMes("2026-12");
  assert.deepEqual(dez.map((s) => s.nome), ["Semana 1", "Semana 2", "Semana 3", "Semana 4"]);
  assert.equal(dez[0].inicio, "2026-12-07");
  assert.equal(dez[0].dias.length, 5);
  assert.deepEqual(dez[2].dias, ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]); // 25/12
  assert.deepEqual(dez[3].dias, ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]); // 01/01 no mês seguinte
  assert.equal(dez[3].periodo, "28/12 a 31/12");
  assert.equal(semanasDoMes("2027-03").length, 5); // segundas 1, 8, 15, 22 e 29
});

test("programação só para o mês atual ou próximos (até 2 meses)", () => {
  const db = { prepare: () => ({ all: () => [], get: () => ({ m: null }) }) };
  assert.throws(() => gerarProgramacao(db, { mes: "2026-11", hoje: "2026-12-04" }), /Mês inválido/);
  assert.throws(() => gerarProgramacao(db, { mes: "2027-03", hoje: "2026-12-04" }), /2 meses/);
  assert.throws(() => gerarProgramacao(db, { mes: "dez", hoje: "2026-12-04" }), /Mês inválido/);
  const r = gerarProgramacao(db, { mes: "2026-12", hoje: "2026-12-04" });
  assert.equal(r.semanas.length, 4);
  assert.deepEqual(r.semanasOcultas, []);
  // 05/12: o corte da Semana 1 começou, ela continua na tela marcada como em andamento
  const sabado = gerarProgramacao(db, { mes: "2026-12", hoje: "2026-12-05" });
  assert.deepEqual(sabado.semanas.map((s) => s.emAndamento), [true, false, false, false]);
  assert.match(sabado.semanas[0].avisos[0], /Semana em andamento/);
  // 15/12: a Semana 1 encerrou (some), a 2 está em andamento
  const meio = gerarProgramacao(db, { mes: "2026-12", hoje: "2026-12-15" });
  assert.deepEqual(meio.semanas.map((s) => s.nome), ["Semana 2 (14/12 a 18/12)", "Semana 3 (21/12 a 24/12)", "Semana 4 (28/12 a 31/12)"]);
  assert.equal(meio.semanas[0].emAndamento, true);
  assert.deepEqual(meio.semanasOcultas, ["Semana 1 (07/12 a 11/12)"]);
});

test("corte adiantado em 1 dia útil: o último sábado foi 05/12, depois a sexta corta o de segunda", () => {
  assert.equal(diaDoCorte("2026-12-07"), "2026-12-05"); // segunda → sábado (já passou)
  assert.equal(diaDoCorte("2026-12-08"), "2026-12-07"); // terça → segunda
  assert.equal(diaDoCorte("2026-12-14"), "2026-12-11"); // não há mais sábado: segunda → sexta
  assert.equal(diaDoCorte("2026-12-21"), "2026-12-18"); // segunda → sexta
  assert.equal(diaDoCorte("2026-12-28"), "2026-12-24"); // sexta é Natal → quinta
  assert.equal(diaDoCorte("2027-01-04"), "2026-12-31"); // sexta é 01/01 → quinta
  // nenhum dia de produção nem de corte de dezembro cai em domingo ou feriado
  for (const s of semanasDoMes("2026-12")) {
    for (const d of s.dias) {
      assert.notEqual(d, "2026-12-25");
      assert.notEqual(diaDoCorte(d), "2026-12-25");
      assert.notEqual(new Date(`${diaDoCorte(d)}T12:00:00Z`).getUTCDay(), 0);
    }
  }
});
