import test from "node:test";
import assert from "node:assert/strict";
import { abrirBanco } from "../src/db.mjs";
import { atualizarFeitos, lerFeitos, separarPedidos } from "../src/expedicao.mjs";

const ordem = (pedido, coluna, status = "AGUARDANDO", etapasConcluidas = 0) => ({ pedido, coluna, status, etapasConcluidas });
const quadro = (cards, concluidos = []) => ({ colunas: [{ nome: "X", cards }], filaAguardando: [], concluidos });

test("só é feito o pedido com todas as ordens na expedição ou concluídas", () => {
  const { feitos, naoFeitos } = separarPedidos(quadro(
    [ordem("PD 00010", "EXPEDIÇÃO", "AGUARDANDO", 2), ordem("PD 00011", "LOGÍSTICA", "AGUARDANDO", 3), ordem("PD 00012", "COLAGEM", "AGUARDANDO", 1), ordem("PD 00013", "EXPEDIÇÃO"), ordem("PD 00014", "EXPEDIÇÃO", "AGUARDANDO", 1)],
    [ordem("PD 00011", "LOGÍSTICA", "CONCLUIDO", 4), ordem("PD 00012", "LOGÍSTICA", "CONCLUIDO", 4)],
  ));
  assert.deepEqual(feitos.sort(), [10, 11, 14]);
  assert.deepEqual(naoFeitos.sort(), [12, 13]); // 13: ordem de expedição que ninguém tocou
});

test("guarda o que já viu mesmo que saia do quadro, e tira quem ganhou ordem nova", async () => {
  const db = abrirBanco(":memory:");
  let atual = quadro([], [ordem("PD 00020", "LOGÍSTICA", "CONCLUIDO", 4)]);
  const buscar = async (url) => { assert.equal(url, "http://apontamento/api/kanban"); return { ok: true, json: async () => atual }; };
  assert.equal(await atualizarFeitos(db, "http://apontamento/", { buscar }), true);
  atual = quadro([]);
  assert.equal(await atualizarFeitos(db, "http://apontamento", { buscar }), false);
  assert.deepEqual([...lerFeitos(db)], [20]);
  atual = quadro([ordem("PD 00020", "CORTE")]);
  assert.equal(await atualizarFeitos(db, "http://apontamento", { buscar }), true);
  assert.deepEqual([...lerFeitos(db)], []);
  await assert.rejects(atualizarFeitos(db, "http://apontamento", { buscar: async () => ({ ok: false, status: 500 }) }), /500/);
});
