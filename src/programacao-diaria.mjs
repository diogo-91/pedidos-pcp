// Programação diária: divide a semana nos dias por rota/região (cada dia produz a carga de uma ou duas regiões; produz
// hoje, carrega no dia útil seguinte) e estima a rota de entrega de cada carga. Funções puras, nada é gravado.
import { CAPACIDADE_DIARIA, cargaDosSetores, NOMES_DOS_SETORES, regiaoDaRota, usoDosSetores } from "./programacao-semanal.mjs";

/** Material de cada dia com 10% a mais por segurança (perda, refugo, retrabalho). */
export const MARGEM_DE_MATERIAL = 0.1;

/** Parâmetros de logística. Diesel e consumo são PROVISÓRIOS até a GFERRO informar os reais. */
export const PARAMETROS_LOGISTICA = {
  origem: { nome: "Fábrica (Sorocaba/SP)", lat: -23.4969, lng: -47.4451 },
  fatorDeEstrada: 1.3, // distância por estrada ≈ linha reta × 1,3
  kmUrbanoPorEntregaExtra: 5, // cada entrega a mais na mesma cidade
  kmPorLitro: 4.0, // PROVISÓRIO
  precoDiesel: 6.0, // R$/l, PROVISÓRIO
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
 * Distribui os pedidos da semana nos dias respeitando a capacidade diária de cada setor (corte, pintura, colagem,
 * expedição, logística). Regiões mais urgentes (prazo mais antigo) primeiro; dentro da região, por rota e cidade, para a
 * região sair junta. Um pedido vai para o primeiro dia (a partir do dia atual) em que cabe em todos os setores; se não
 * couber em nenhum dia seguinte, tenta um dia anterior com folga; se não couber em nenhum, volta para a carteira
 * (`naoCouberam`). Pedido maior que a capacidade de um dia é dividido em partes iguais (o menor número de dias que
 * cabe), uma por dia, com `parte: { numero, de, pedido }` (cada parte carrega no dia seguinte); se alguma parte não couber, o pedido inteiro volta para a
 * carteira. Dentro do dia, a sequência de produção é por perfil e cor (claro → escuro).
 */
export function distribuirNosDias(pedidos, dias, capacidade = CAPACIDADE_DIARIA) {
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

  const setores = Object.keys(capacidade);
  const resultado = dias.map((dia) => ({ dia, pedidos: [], uso: Object.fromEntries(setores.map((s) => [s, 0])) }));
  const naoCouberam = [];
  const avisos = [];
  const cabeNoDia = (d, c) => setores.every((s) => resultado[d].uso[s] + c[s] <= capacidade[s] + 1e-9);
  // Pedido maior que um dia vira partes (uma por dia), na mesma posição da fila.
  const filaComPartes = fila.flatMap((p) => {
    const c = cargaDosSetores(p);
    const partes = Math.ceil(Math.max(...setores.map((s) => (capacidade[s] ? c[s] / capacidade[s] : 0))) - 1e-9);
    if (partes <= 1) return [p];
    return Array.from({ length: partes }, (_, k) => dividirPedido(p, k + 1, partes));
  });
  let atual = 0;
  for (const p of filaComPartes) {
    const c = cargaDosSetores(p);
    let alvo = -1;
    // a parte seguinte de um pedido dividido vai para um dia depois da anterior
    const inicio = p.parte && p.parte.numero > 1 ? resultado.findIndex((r) => r.pedidos.some((x) => x.parte?.pedido === p.parte.pedido)) + 1 : atual;
    for (let d = Math.max(inicio, 0); d < resultado.length && alvo < 0; d++) if (cabeNoDia(d, c)) alvo = d;
    if (!p.parte) for (let d = 0; d < atual && alvo < 0; d++) if (cabeNoDia(d, c)) alvo = d;
    if (alvo < 0) {
      if (!p.parte) naoCouberam.push(p);
      else if (!naoCouberam.includes(p.parte.pedido)) naoCouberam.push(p.parte.pedido);
      continue;
    }
    if (alvo > atual) atual = alvo;
    resultado[alvo].pedidos.push(p);
    for (const s of setores) resultado[alvo].uso[s] += c[s];
  }
  // Pedido dividido com alguma parte fora: sai inteiro (não se programa meio pedido sem querer).
  for (const r of resultado) r.pedidos = r.pedidos.filter((p) => !(p.parte && naoCouberam.includes(p.parte.pedido)));
  for (const p of fila) {
    const partes = resultado.flatMap((r) => r.pedidos.filter((x) => x.parte?.pedido === p).map((x) => r.dia));
    if (!partes.length) continue;
    const c = cargaDosSetores(p);
    const apertado = setores.reduce((a, b) => (c[b] / capacidade[b] > c[a] / capacidade[a] ? b : a));
    const metros = (v) => Math.round(v).toLocaleString("pt-BR");
    avisos.push(`${p.codigo} passa a capacidade de um dia (${NOMES_DOS_SETORES[apertado] ?? apertado}: ${metros(c[apertado])} de ${metros(capacidade[apertado])} m): dividido em ${partes.length} dias (${partes.map((d) => d.slice(8, 10) + "/" + d.slice(5, 7)).join(", ")}); cada parte carrega no dia útil seguinte (entrega parcial).`);
  }
  if (naoCouberam.length) {
    avisos.push(`${naoCouberam.length} pedido(s) não couberam na capacidade dos dias e voltaram para a próxima semana: ${naoCouberam.map((p) => p.codigo).join(", ")}.`);
  }
  for (const r of resultado) fecharDia(r, capacidade);
  return { capacidade, dias: resultado, naoCouberam, avisos };
}

/** Uma parte (k de n) de um pedido: bobina, metros, EPS, cola e tinta divididos por n. */
export function dividirPedido(p, k, n) {
  return {
    ...p,
    bobinaKg: p.bobinaKg / n,
    itens: p.itens.map((i) => ({
      ...i,
      metros: (i.metros ?? 0) / n,
      bobinaKg: (i.bobinaKg ?? 0) / n,
      epsM: (i.epsM ?? 0) / n,
      colaTubos: (i.colaTubos ?? 0) / n,
      ...(i.tintas ? { tintas: i.tintas.map((t) => ({ ...t, kg: t.kg / n })) } : {}),
    })),
    parte: { numero: k, de: n, pedido: p },
  };
}

/** Totais, uso dos setores, regiões e sequência de produção (perfil, depois cor do claro ao escuro) de um dia. */
function fecharDia(r, capacidade) {
  r.bobinaKg = Math.round(r.pedidos.reduce((t, p) => t + p.bobinaKg, 0) * 10) / 10;
  r.setores = usoDosSetores(r.pedidos, capacidade);
  delete r.uso;
  r.regioes = [...new Set(r.pedidos.map((p) => regiaoDaRota(p.rotaNumero)))];
  r.pedidos.sort((a, b) => perfilPrincipal(a).localeCompare(perfilPrincipal(b)) || ordemDaCor(corPrincipal(a)) - ordemDaCor(corPrincipal(b)) || a.numero - b.numero);
}

/**
 * Aproveita a folga dos dias: tenta encaixar pedidos da `reserva` (já na ordem de prioridade) onde ainda há capacidade
 * em todos os setores. `podeEntrar(p)` aplica as regras da semana (bobina, proporções); `preferir(p)`, quando devolve
 * true para algum pedido que cabe, faz esse ser escolhido antes (ex.: com recebível quando a semana está abaixo de 70%).
 * `aoEncaixar(p)` é chamado a cada pedido encaixado (para quem chama atualizar os totais que as regras usam).
 * O pedido vai de preferência para um dia que já tem a região dele. Altera `diario` e devolve os pedidos encaixados.
 */
export function encaixarNaFolga(diario, reserva, { podeEntrar = () => true, preferir = null, aoEncaixar = () => {} } = {}) {
  const { capacidade, dias } = diario;
  const setores = Object.keys(capacidade);
  const uso = dias.map((d) => {
    const u = Object.fromEntries(setores.map((s) => [s, 0]));
    for (const p of d.pedidos) for (const [s, m] of Object.entries(cargaDosSetores(p))) if (s in u) u[s] += m;
    return u;
  });
  const carga = new Map(reserva.map((p) => [p, cargaDosSetores(p)]));
  const cabe = (d, p) => setores.every((s) => uso[d][s] + carga.get(p)[s] <= capacidade[s] + 1e-9);
  const diaPara = (p) => {
    const livres = dias.map((_, d) => d).filter((d) => cabe(d, p));
    const regiao = regiaoDaRota(p.rotaNumero);
    return livres.find((d) => dias[d].pedidos.some((x) => regiaoDaRota(x.rotaNumero) === regiao)) ?? livres[0] ?? -1;
  };
  const restantes = [...reserva];
  const encaixados = [];
  for (;;) {
    const candidatos = restantes.filter((p) => podeEntrar(p) && diaPara(p) >= 0);
    if (!candidatos.length) break;
    const p = (preferir && candidatos.find(preferir)) ?? candidatos[0];
    const d = diaPara(p);
    dias[d].pedidos.push(p);
    for (const s of setores) uso[d][s] += carga.get(p)[s];
    restantes.splice(restantes.indexOf(p), 1);
    encaixados.push(p);
    aoEncaixar(p);
  }
  for (const r of dias) fecharDia(r, capacidade);
  return encaixados;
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
