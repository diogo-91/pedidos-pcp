// Programação diária: divide a semana nos dias por rota/região (cada dia produz a carga de uma ou duas regiões; produz
// hoje, carrega no dia útil seguinte) e estima a rota de entrega de cada carga. Funções puras, nada é gravado.
import { regiaoDaRota } from "./programacao-semanal.mjs";

/** Parâmetros de logística. Diesel e consumo são PROVISÓRIOS até a GFERRO informar os reais. */
export const PARAMETROS_LOGISTICA = {
  origem: { nome: "Fábrica (Sorocaba/SP)", lat: -23.4969, lng: -47.4451 },
  fatorDeEstrada: 1.3, // distância por estrada ≈ linha reta × 1,3
  kmUrbanoPorEntregaExtra: 5, // cada entrega a mais na mesma cidade
  kmPorLitro: 4.0, // PROVISÓRIO
  precoDiesel: 6.0, // R$/l, PROVISÓRIO
  toleranciaDoDia: 0.05, // um dia pode passar 5% da meta diária para não quebrar a região
};

/** Ordem de pintura: do claro ao escuro (menos limpeza na troca de cor). Sem pintura primeiro, cor a definir por último. */
export function ordemDaCor(cor) {
  const valor = (c) => {
    const t = String(c ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (t.includes("sem pintura")) return 0;
    if (t.includes("a definir")) return 99;
    if (t.includes("branc")) return 1;
    if (t.includes("natural")) return 2;
    if (t.includes("bege")) return 3;
    if (t.includes("amarel")) return 4;
    if (t.includes("cinza") && !t.includes("grafite")) return 5;
    if (t.includes("amadeirado claro")) return 6;
    if (t.includes("laranja") || t.includes("ceramic")) return 7;
    if (t.includes("azul")) return 8;
    if (t.includes("verde")) return 9;
    if (t.includes("vermelh")) return 10;
    if (t.includes("marrom") || t.includes("corten")) return 11;
    if (t.includes("amadeirado")) return 12;
    if (t.includes("grafite")) return 13;
    if (t.includes("preto")) return 14;
    return 50;
  };
  return Math.max(...String(cor ?? "").split(" + ").map(valor));
}

const corPrincipal = (p) => [...p.itens].filter((i) => i.bobinaKg > 0).sort((a, b) => b.bobinaKg - a.bobinaKg)[0]?.cor ?? "Sem pintura";
const perfilPrincipal = (p) => [...p.itens].filter((i) => i.bobinaKg > 0).sort((a, b) => b.bobinaKg - a.bobinaKg)[0]?.perfil ?? "Outros perfis";

/**
 * Distribui os pedidos da semana nos dias. Regiões mais urgentes (prazo mais antigo) primeiro; dentro da região, por
 * rota; cada região fica junta (contígua) e um dia recebe a meta diária (kg da semana ÷ dias). Dentro do dia, a
 * sequência de produção é por perfil e cor (claro → escuro).
 */
export function distribuirNosDias(pedidos, dias, kgDaSemana, params = PARAMETROS_LOGISTICA) {
  const meta = kgDaSemana / dias.length;
  const regiao = (p) => regiaoDaRota(p.rotaNumero);
  const urgencia = new Map();
  const peso = new Map();
  for (const p of pedidos) {
    const r = regiao(p);
    const prazo = p.prazo ?? "9999-12-31";
    if (!urgencia.has(r) || prazo < urgencia.get(r)) urgencia.set(r, prazo);
    peso.set(r, (peso.get(r) ?? 0) + p.bobinaKg);
  }
  const ordemRegioes = [...urgencia.keys()].sort((a, b) => urgencia.get(a).localeCompare(urgencia.get(b)) || peso.get(b) - peso.get(a));
  const fila = [...pedidos].sort((a, b) =>
    ordemRegioes.indexOf(regiao(a)) - ordemRegioes.indexOf(regiao(b)) ||
    (a.rotaNumero ?? 99) - (b.rotaNumero ?? 99) ||
    String(a.cidade).localeCompare(String(b.cidade), "pt-BR") ||
    (a.prazo ?? "9999").localeCompare(b.prazo ?? "9999"),
  );

  const resultado = dias.map((dia) => ({ dia, pedidos: [], bobinaKg: 0 }));
  // Limites acumulados (dia 1 até 1× a meta, dia 2 até 2×...): o que sobra de um dia não empurra a semana inteira.
  let d = 0;
  let acumulado = 0;
  for (const p of fila) {
    while (d < resultado.length - 1 && resultado[d].pedidos.length && acumulado + p.bobinaKg > (d + 1) * meta * (1 + params.toleranciaDoDia)) d++;
    resultado[d].pedidos.push(p);
    resultado[d].bobinaKg += p.bobinaKg;
    acumulado += p.bobinaKg;
  }
  for (const r of resultado) {
    r.bobinaKg = Math.round(r.bobinaKg * 10) / 10;
    r.regioes = [...new Set(r.pedidos.map(regiao))]; // na ordem da carga (urgência)
    // Sequência de produção do dia: perfil, depois cor do claro ao escuro.
    r.pedidos.sort((a, b) => perfilPrincipal(a).localeCompare(perfilPrincipal(b)) || ordemDaCor(corPrincipal(a)) - ordemDaCor(corPrincipal(b)) || a.numero - b.numero);
  }
  return { meta: Math.round(meta), dias: resultado };
}

/** Distância em linha reta (km) entre dois pontos. */
export function distanciaKm(a, b) {
  const rad = (g) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Rota estimada de uma carga: paradas por cidade (vizinho mais próximo a partir da fábrica e volta), km por estrada
 * (linha reta × fator), litros e custo de diesel. `paradas`: [{ cidade, lat, lng, entregas, kg }]. Cidades sem
 * coordenada ficam de fora do km e são listadas em `semCoordenada`.
 */
export function estimarRota(paradas, params = PARAMETROS_LOGISTICA) {
  const comCoordenada = paradas.filter((p) => p.lat != null && p.lng != null);
  const semCoordenada = paradas.filter((p) => p.lat == null || p.lng == null).map((p) => p.cidade);
  const ordem = [];
  let atual = params.origem;
  const restantes = [...comCoordenada];
  let retas = 0;
  while (restantes.length) {
    let melhor = 0;
    for (let i = 1; i < restantes.length; i++) if (distanciaKm(atual, restantes[i]) < distanciaKm(atual, restantes[melhor])) melhor = i;
    const prox = restantes.splice(melhor, 1)[0];
    retas += distanciaKm(atual, prox);
    ordem.push(prox);
    atual = prox;
  }
  if (ordem.length) retas += distanciaKm(atual, params.origem);
  const entregasExtras = paradas.reduce((t, p) => t + Math.max(0, p.entregas - 1), 0);
  const km = Math.round(retas * params.fatorDeEstrada + entregasExtras * params.kmUrbanoPorEntregaExtra);
  const litros = km / params.kmPorLitro;
  return {
    paradas: ordem,
    semCoordenada,
    km,
    litros: Math.round(litros * 10) / 10,
    diesel: Math.round(litros * params.precoDiesel * 100) / 100,
    pedagio: null, // pendente: Google Routes
  };
}
