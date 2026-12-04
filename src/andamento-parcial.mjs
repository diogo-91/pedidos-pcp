// Pedidos que o Nomus ainda tem como Liberados, mas dos quais parte já foi produzida e entregue (lançamentos manuais do
// app de Apontamento). Aqui eles continuam na carteira só com o saldo: o cálculo de material usa o que falta, e a tela
// mostra o progresso. Quando o resto for entregue (ou o Nomus der a baixa), retire a linha daqui.
export const ANDAMENTO_PARCIAL = [
  { numero: 2396, total: 4002, entregue: 3120, data: "2026-11-20" }, // PD 02396, em m²
];

/** { total, entregue, saldo, data } do pedido, ou null quando ele não é parcial. */
export function andamentoParcialDoPedido(numero, lista = ANDAMENTO_PARCIAL) {
  const a = lista.find((x) => x.numero === Number(numero));
  return a ? { total: a.total, entregue: a.entregue, saldo: Math.max(0, a.total - a.entregue), data: a.data } : null;
}

/** A quantidade de um item que ainda falta produzir: o saldo quando o item é o pedido parcial inteiro; senão a própria quantidade. */
export function quantidadeRestante(numero, quantidade, lista = ANDAMENTO_PARCIAL) {
  const a = andamentoParcialDoPedido(numero, lista);
  return a && Number(quantidade) === a.total ? a.saldo : quantidade;
}
