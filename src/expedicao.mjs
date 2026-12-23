// Pedidos que já chegaram na expedição, pelo quadro do Apontamento de Produção. Um pedido de semana encerrada que continua
// aberto no Nomus volta para a fila; se o chão de fábrica já o levou à expedição, ele está produzido e não volta.
// O que foi visto fica guardado (pedido_feito): o quadro pode deixar de mostrar ordens antigas.

const DEPOIS_DA_PRODUCAO = new Set(["EXPEDIÇÃO", "LOGÍSTICA"]);
const chegou = (c) => c.status === "CONCLUIDO" || DEPOIS_DA_PRODUCAO.has(String(c.coluna).toUpperCase());
const comecou = (c) => c.status !== "AGUARDANDO" || c.etapasConcluidas > 0;

/** Do quadro: `feitos` = todas as ordens do pedido chegaram na expedição; `naoFeitos` = aparece com alguma ordem sem chegar. */
export function separarPedidos(quadro) {
  const ordens = new Map();
  for (const card of [...quadro.colunas.flatMap((c) => c.cards), ...(quadro.filaAguardando ?? []), ...(quadro.concluidos ?? [])]) {
    const numero = Number(/\d+/.exec(card.pedido ?? "")?.[0]);
    if (numero) ordens.set(numero, [...(ordens.get(numero) ?? []), card]);
  }
  const feitos = [], naoFeitos = [];
  // Ordem só de expedição (acessório) que ninguém tocou não conta: ali nada foi produzido nem separado.
  for (const [numero, cards] of ordens) (cards.every(chegou) && cards.some(comecou) ? feitos : naoFeitos).push(numero);
  return { feitos, naoFeitos };
}

/** Guarda o que o quadro mostrou e tira quem voltou a ter ordem por fazer. Devolve true se a lista mudou. */
export function guardarFeitos(escrita, quadro, agora = new Date().toISOString()) {
  const { feitos, naoFeitos } = separarPedidos(quadro);
  const incluir = escrita.prepare("INSERT OR IGNORE INTO pedido_feito (numero, visto_em) VALUES (?, ?)");
  const tirar = escrita.prepare("DELETE FROM pedido_feito WHERE numero = ?");
  let mudou = 0;
  for (const n of feitos) mudou += Number(incluir.run(n, agora).changes);
  for (const n of naoFeitos) mudou += Number(tirar.run(n).changes);
  return mudou > 0;
}

export function lerFeitos(db) {
  try {
    return new Set(db.prepare("SELECT numero FROM pedido_feito").all().map((l) => l.numero));
  } catch {
    return new Set(); // tabela ainda não criada
  }
}

/** Lê o quadro do Apontamento. `base` = endereço do app de Apontamento (APONTAMENTO_BASE_URL). */
async function lerQuadro(base, buscar) {
  const resposta = await buscar(`${base.replace(/\/+$/, "")}/api/kanban`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
  if (!resposta.ok) throw new Error(`o Apontamento respondeu ${resposta.status}`);
  const quadro = await resposta.json();
  if (!Array.isArray(quadro?.colunas)) throw new Error("o Apontamento não devolveu o quadro");
  return quadro;
}

/** Guarda quem o quadro mostra em produção (ele pode esquecer ordens antigas). Devolve true se entrou alguém novo. */
function guardarIniciados(escrita, quadro, agora) {
  const incluir = escrita.prepare("INSERT OR IGNORE INTO pedido_iniciado (numero, visto_em) VALUES (?, ?)");
  let mudou = 0;
  for (const n of pedidosIniciados(quadro)) mudou += Number(incluir.run(n, agora).changes);
  return mudou > 0;
}

/** Lê o quadro no Apontamento e guarda quem começou e quem ficou pronto. Devolve true se algo mudou. */
export async function atualizarFeitos(escrita, base, { buscar = fetch, agora = new Date().toISOString() } = {}) {
  const quadro = await lerQuadro(base, buscar);
  const comecaram = guardarIniciados(escrita, quadro, agora);
  return guardarFeitos(escrita, quadro, agora) || comecaram;
}

/** Do quadro: os pedidos que já entraram em produção (alguma ordem começada ou já na expedição). */
export function pedidosIniciados(quadro) {
  const iniciados = new Set();
  for (const card of [...quadro.colunas.flatMap((c) => c.cards), ...(quadro.filaAguardando ?? []), ...(quadro.concluidos ?? [])]) {
    const numero = Number(/\d+/.exec(card.pedido ?? "")?.[0]);
    if (numero && (comecou(card) || chegou(card))) iniciados.add(numero);
  }
  return iniciados;
}

/**
 * Pedidos que entraram em produção: os do quadro de agora mais os já vistos antes (o quadro pode esquecer ordens antigas).
 * Dá erro se o Apontamento não responde: sem ele não se sabe quem começou.
 */
export async function lerIniciados(escrita, base, { buscar = fetch, agora = new Date().toISOString() } = {}) {
  const quadro = await lerQuadro(base, buscar);
  guardarFeitos(escrita, quadro, agora);
  guardarIniciados(escrita, quadro, agora);
  const doQuadro = pedidosIniciados(quadro);
  const guardados = escrita.prepare("SELECT numero FROM pedido_iniciado").all().map((l) => l.numero);
  const feitos = lerFeitos(escrita); // todas as ordens já chegaram na expedição
  return { iniciados: new Set([...guardados, ...doQuadro, ...feitos]), feitos };
}
