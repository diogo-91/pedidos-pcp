import test from "node:test";
import assert from "node:assert/strict";
import { agenteLigado, criarAgente, montarPedidoAoAgente, segurarParaOAgente, vagasEPendentes } from "../src/agente.mjs";
import { abrirBanco } from "../src/db.mjs";
import { contextoDaProgramacao, programarComFila, semanasDoMes } from "../src/programacao.mjs";

const pedido = (numero, metros, prazo = "2026-12-31") => ({
  numero, codigo: `PD ${String(numero).padStart(5, "0")}`, cliente: `Cliente ${numero}`, cidade: "Sorocaba/SP", municipio: "Sorocaba", uf: "SP",
  dataEmissao: "2026-12-04", prazo, valorTotal: 1000, recebido: 0, aReceber: 1000, bobinaKg: metros * 3.2, rotaNumero: 1, rota: "Rota 1",
  itens: [{ perfil: "TR25", cor: "Sem pintura", categoria: "SIMPLES", produto: "TELHA TR25", metros, bobinaKg: metros * 3.2, bobinaForroKg: 0, epsM: 0, colaTubos: 0, tintas: [] }],
});
const HOJE = "2026-12-04";

/** Banco em memória e uma carteira que muda: devolve o agente com uma IA falsa que faz as chamadas dadas. */
function montar({ chamadas = () => [], falha = null, planos = new Map() } = {}) {
  const db = abrirBanco(":memory:");
  const ctx = contextoDaProgramacao();
  const carteira = [pedido(1500, 900)];
  const semanas = semanasDoMes("2026-12", ctx.feriados);
  let atual = [];
  const regenerar = () => {
    const guardada = db.prepare("SELECT dados FROM programacao_fila WHERE id = 1").get();
    const r = programarComFila(carteira, semanas, ctx, { fila: guardada ? JSON.parse(guardada.dados) : null, hoje: HOJE, segurar: agenteLigado(db) ? segurarParaOAgente() : undefined });
    atual = r.semanas.map((s) => ({ ...s, salva: planos.has(s.inicio) ? { por: "PCP" } : null }));
    db.prepare("INSERT OR REPLACE INTO programacao_fila (id, dados) VALUES (1, ?)").run(JSON.stringify(r.fila));
  };
  const fontes = { doMes: (m) => ({ semanas: m === "2026-12" ? atual : [] }), carteira: () => carteira, planos: () => planos, contexto: () => ctx, hoje: () => HOJE };
  let vezes = 0;
  const assistente = {
    estado: () => ({ pronto: true, motivo: null }),
    agir: async ({ ferramentas, pedido: texto }) => {
      vezes++;
      if (falha) throw new Error(falha);
      return { resposta: "feito", uso: {}, retornos: chamadas(JSON.parse(texto)).map((c) => ferramentas.executar("encaixar_pedido", c)) };
    },
  };
  const agente = criarAgente({ db, escrita: () => db, assistente, fontes, regenerar });
  const diaDe = (numero) => atual.flatMap((s) => s.dias).filter((d) => d.pedidos.some((p) => p.numero === numero)).map((d) => d.dia);
  return { db, agente, carteira, regenerar, fontes, diaDe, vezes: () => vezes };
}

test("sem pedido esperando a IA nem é chamada", async () => {
  const t = montar();
  t.regenerar(); // monta a fila do zero
  await t.agente.rodar("teste");
  assert.equal(t.vezes(), 0);
  assert.match(t.agente.estado().resultado, /Nada a encaixar/);
});

test("pedido novo espera o agente, vai para o dia que a IA escolheu e ninguém muda de lugar", async () => {
  const t = montar({ chamadas: () => [{ codigo: "PD 01501", dia: "2026-12-09", motivo: "mesma rota" }] });
  t.regenerar();
  const antigo = t.diaDe(1500);
  t.carteira.push(pedido(1501, 400));
  t.regenerar();
  assert.deepEqual(t.diaDe(1501), [], "reservado para o agente");
  await t.agente.rodar("teste");
  assert.deepEqual(t.diaDe(1501), ["2026-12-09"]);
  assert.deepEqual(t.diaDe(1500), antigo);
  t.regenerar();
  assert.deepEqual(t.diaDe(1501), ["2026-12-09"], "a fila fixa mantém o dia escolhido");
  assert.equal(t.agente.estado().rodadas[0].encaixes[0].codigo, "PD 01501");
});

test("não passa da capacidade nem encaixa quem não está esperando", async () => {
  let retornos;
  const t = montar();
  t.regenerar();
  const [dia] = t.diaDe(1500);
  t.carteira.push(pedido(1501, 900));
  t.regenerar();
  const { ferramentas, entrada } = montarPedidoAoAgente(vagasEPendentes(t.db, t.fontes));
  retornos = [ferramentas.executar("encaixar_pedido", { codigo: "PD 01501", dia }), ferramentas.executar("encaixar_pedido", { codigo: "PD 01500", dia: "2026-12-09" }), ferramentas.executar("encaixar_pedido", { codigo: "PD 01501", dia: "2026-12-25" })];
  assert.match(retornos[0].erro, /Não cabe/);
  assert.match(retornos[1].erro, /não está na lista/);
  assert.match(retornos[2].erro, /Dia inválido/);
  assert.deepEqual(entrada.pedidos_esperando.map((p) => p.codigo), ["PD 01501"]);
});

test("semana gravada e dia que já foi para o corte não recebem pedido", () => {
  const t = montar({ planos: new Map([["2026-12-07", { dias: { "2026-12-07": [] }, pedidos: {} }]]) });
  t.regenerar();
  const { dias } = vagasEPendentes(t.db, t.fontes);
  assert.ok(![...dias.keys()].some((d) => d < "2026-12-14"));
  assert.deepEqual(t.agente.estado().semanasGravadas, ["2026-12-07"]);
});

test("se a IA falha, a fila fixa encaixa como sempre", async () => {
  const t = montar({ falha: "sem saldo" });
  t.regenerar();
  t.carteira.push(pedido(1501, 400));
  await t.agente.rodar("teste");
  assert.equal(t.diaDe(1501).length, 1);
  assert.match(t.agente.estado().rodadas[0].erro, /sem saldo/);
});

test("desligado: não reserva nem chama a IA", async () => {
  const t = montar();
  t.regenerar();
  t.agente.ligar(false, "PCP");
  t.carteira.push(pedido(1501, 400));
  await t.agente.rodar("teste");
  assert.equal(t.diaDe(1501).length, 1);
  assert.equal(t.vezes(), 0);
  assert.equal(t.agente.estado().ligado, false);
});
