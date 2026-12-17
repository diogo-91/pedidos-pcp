// Pedidos cancelados. Saem da programação (não pedem material, não ocupam setor nem contam no recebível) e aparecem à
// parte na tela. Duas fontes, porque nenhuma tem todos: o status CANCELADO na Programação do PCP (manual ou do sync dela)
// e, para quem deixou a carteira, os itens cancelados/devolvidos no Nomus.

const CANCELADO_NO_NOMUS = new Set([6, 8]); // Cancelado, Devolvido totalmente
const REVER_APOS_MS = 6 * 60 * 60_000; // quem saiu da carteira e não estava cancelado é perguntado de novo depois disso

export const canceladoNoNomus = (pedido) => {
  const itens = pedido.itensPedido ?? [];
  return itens.length > 0 && itens.every((i) => CANCELADO_NO_NOMUS.has(i.status));
};

export function lerCancelados(db) {
  try {
    return new Set(db.prepare("SELECT numero FROM pedido_cancelado").all().map((l) => l.numero));
  } catch {
    return new Set(); // tabela ainda não criada
  }
}

/** Grava o que uma fonte disse dos cancelados. `continuam` = números que essa fonte viu e não estão cancelados. */
function guardar(escrita, origem, cancelados, continuam, agora) {
  const incluir = escrita.prepare("INSERT OR IGNORE INTO pedido_cancelado (numero, origem, visto_em) VALUES (?, ?, ?)");
  const tirar = escrita.prepare("DELETE FROM pedido_cancelado WHERE numero = ? AND origem = ?");
  let mudou = 0;
  for (const n of cancelados) mudou += Number(incluir.run(n, origem, agora).changes);
  for (const n of continuam) mudou += Number(tirar.run(n, origem).changes);
  return mudou > 0;
}

/** Cancelado no Nomus que voltou a ter item liberado (reativado) deixa de contar como cancelado. */
export function tirarReativados(escrita, naCarteira, vistos = new Map()) {
  let mudou = false;
  const tirar = escrita.prepare("DELETE FROM pedido_cancelado WHERE numero = ? AND origem = 'nomus'");
  for (const n of naCarteira) {
    vistos.delete(n); // se sair de novo, o Nomus é perguntado na hora
    mudou = Number(tirar.run(n).changes) > 0 || mudou;
  }
  return mudou;
}

/** Lê a lista do PCP (todos os pedidos de uma vez). A resposta traz dados do cliente: só o número e o status são usados. */
export async function atualizarDoPcp(escrita, base, { buscar = fetch, token = "", agora = new Date().toISOString() } = {}) {
  const resposta = await buscar(`${base.replace(/\/+$/, "")}/api/pedidos?finalizados=1&antigos=1`, {
    headers: token ? { "x-pcp-token": token } : {}, signal: AbortSignal.timeout(60_000),
  });
  if (!resposta.ok) throw new Error(`o PCP respondeu ${resposta.status}`);
  const { pedidos } = await resposta.json();
  if (!Array.isArray(pedidos)) throw new Error("o PCP não devolveu a lista de pedidos");
  const com = (cancelado) => pedidos.filter((p) => Number.isInteger(p.numero) && (p.statusPcp === "CANCELADO") === cancelado).map((p) => p.numero);
  return guardar(escrita, "pcp", com(true), com(false), agora);
}

/**
 * Pergunta ao Nomus, pelo código, como estão os pedidos que saíram da carteira (a baixa não muda a data de modificação,
 * então a sincronização não vê). `pedidos` = [{ numero, codigo }]; `vistos` guarda quando cada um foi perguntado.
 */
export async function atualizarDoNomus(escrita, nomus, pedidos, { vistos = new Map(), idEmpresa, agora = Date.now() } = {}) {
  const faltam = pedidos.filter((p) => /^[\w .\/-]+$/.test(p.codigo ?? "") && !(agora - vistos.get(p.numero) < REVER_APOS_MS));
  let mudou = false;
  for (let i = 0; i < faltam.length; i += 20) {
    const lote = faltam.slice(i, i + 20);
    const resposta = await nomus.todasAsPaginas("pedidos", { query: lote.map((p) => `codigoPedido=="${p.codigo}"`).join(",") });
    const cancelados = [], continuam = [];
    for (const p of resposta) {
      if (p.idEmpresa !== undefined && p.idEmpresa !== idEmpresa) continue; // instância compartilhada com a Constelha
      const numero = lote.find((x) => x.codigo === p.codigoPedido)?.numero;
      if (numero) (canceladoNoNomus(p) ? cancelados : continuam).push(numero);
    }
    mudou = guardar(escrita, "nomus", cancelados, continuam, new Date(agora).toISOString()) || mudou;
    for (const p of lote) vistos.set(p.numero, agora);
  }
  return mudou;
}
