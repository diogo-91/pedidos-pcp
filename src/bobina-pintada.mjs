// Pedidos cuja bobina é comprada já na cor do pedido: não passam pela pintura nem gastam tinta.
// Decisão da GFERRO em 09/12/2026 (pedidos de telha verde). Para incluir outro pedido, acrescente o número e a cor.
// A bobina deles aparece à parte na lista de material ("TR40 · bobina Verde bandeira") e a cor aparece na programação.
export const BOBINA_PINTADA = new Map([
  [2525, "Verde folha"],
  [2657, "Verde bandeira"],
  [2314, "Verde esmeralda"],
  [2415, "Verde esmeralda"],
  [2615, "Verde escuro"],
]);

/** Cor da bobina comprada pronta do pedido, ou null se o pedido é pintado normalmente. */
export const corDaBobinaPintada = (numero) => BOBINA_PINTADA.get(Number(numero)) ?? null;

/** Cor que a programação mostra no lugar da tinta: "Sem pintura" no começo faz o pedido valer como não pintado. */
export const corNaProgramacao = (cor) => `Sem pintura · bobina ${cor}`;
