import test from "node:test";
import assert from "node:assert/strict";
import { criarFerramentas } from "../src/assistente-ferramentas.mjs";
import { contextoDaProgramacao, programarSemanas, semanasDoMes } from "../src/programacao.mjs";

const pedido = (numero, metros, prazo = "2026-12-31") => ({
  numero, codigo: `PD ${String(numero).padStart(5, "0")}`, cliente: `Cliente ${numero}`, cidade: "Sorocaba/SP", municipio: "Sorocaba", uf: "SP",
  dataEmissao: "2026-12-04", prazo, valorTotal: 1000, recebido: 0, aReceber: 1000, bobinaKg: metros * 3.2, rotaNumero: 1, rota: "Rota 1",
  itens: [{ perfil: "TR25", cor: "Sem pintura", categoria: "SIMPLES", produto: "TELHA TR25", metros, bobinaKg: metros * 3.2, bobinaForroKg: 0, epsM: 0, colaTubos: 0, tintas: [] }],
});

function montar(carteira) {
  const ctx = contextoDaProgramacao();
  const { semanas } = programarSemanas(carteira, semanasDoMes("2026-12", ctx.feriados), ctx);
  const doMes = (mes) => ({ semanas: mes === "2026-12" ? semanas.map((s) => ({ ...s, salva: null })) : [], semanasOcultas: [], regras: { capacidade: ctx.capacidade }, carteira: { sobraPedidos: 0, sobraBobinaKg: 0 }, ultimaSync: null });
  const f = criarFerramentas({
    listaAguardando: () => ({ hoje: "2026-12-07", pedidos: [{ numero: 9000 }] }),
    listaEncerrados: () => ({ hoje: "2026-12-07", pedidos: [] }),
    programacao: { doMes, carteira: () => carteira, planos: () => new Map(), contexto: () => ctx, hoje: () => "2026-12-07" },
  });
  return { f, semanas };
}

test("sem a programação ligada as ferramentas dela não aparecem", () => {
  assert.equal(criarFerramentas({}).paraApi().some((t) => /programacao/.test(t.function.name)), false);
});

test("ver_programacao e ver_dia devolvem a folga dos setores", () => {
  const { f } = montar([pedido(1500, 400), pedido(1501, 600)]);
  const mes = f.executar("ver_programacao", {});
  assert.equal(mes.semanas.length, 4);
  assert.equal(mes.semanas[0].dias[0].setores.Corte.livre_m, 500);
  const dia = f.executar("ver_dia_da_programacao", { data: "2026-12-07" });
  assert.deepEqual(dia.pedidos.map((p) => p.codigo).sort(), ["PD 01500", "PD 01501"]);
  assert.match(f.executar("ver_dia_da_programacao", { data: "2026-12-12" }).erro, /não tem produção/);
});

test("localizar diz onde está e por que não está", () => {
  const { f } = montar([pedido(1500, 400)]);
  const r = f.executar("localizar_pedidos_na_programacao", { codigos: ["PD 01500", "9000", "7"] }).pedidos;
  assert.equal(r[0].programado_em[0].dia, "2026-12-07");
  assert.match(r[1].fora_da_programacao, /aguardando/);
  assert.match(r[2].fora_da_programacao, /não encontrado/);
});

test("prazos lista quem carrega depois do prazo", () => {
  const { f } = montar([pedido(1500, 400, "2026-12-07")]);
  const r = f.executar("prazos_na_programacao", {});
  assert.equal(r.total_atrasados, 1);
  assert.equal(r.atrasados[0].dias_de_atraso, 1);
});

test("simulação mostra antes e depois, o excesso de capacidade e não grava nada", () => {
  const { f, semanas } = montar([pedido(1500, 900), pedido(1501, 900)]);
  const antes = JSON.stringify(semanas[0].dias.map((d) => d.pedidos.map((p) => p.numero)));
  const r = f.executar("simular_mudanca_na_programacao", { colocar: [{ codigo: "PD 01501", dia: "2026-12-07" }] });
  assert.equal(r.gravado, false);
  assert.equal(r.dias[0].setores.Corte.depois_m, 1800);
  assert.equal(r.dias[0].setores.Corte.passa_da_capacidade_em_m, 300);
  assert.equal(r.dias[1].pedidos_depois, 0);
  assert.equal(JSON.stringify(semanas[0].dias.map((d) => d.pedidos.map((p) => p.numero))), antes);
  assert.match(f.executar("simular_mudanca_na_programacao", { colocar: [{ codigo: "PD 01501", dia: "2026-12-19" }] }).erro, /fora|dia desta semana|não está/);
});
