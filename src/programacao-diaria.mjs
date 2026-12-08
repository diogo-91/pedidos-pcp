// Programação diária: enche cada dia até o máximo da capacidade dos setores (produz hoje, carrega no dia útil seguinte)
// e estima a rota de entrega de cada carga. Funções puras, nada é gravado.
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

// Pesos da escolha do dia. A nota é a soma das ocupações dos setores (cada setor cheio vale 1), mais um pouco por juntar
// as entregas em duas regiões, menos um pouco por passar na frente de quem está antes na fila.
const PESO_DA_FILA = 0.6;
const PESO_DA_REGIAO = 0.15;
const OBRIGATORIOS = 1; // o primeiro da fila entra sempre (pedido difícil de encaixar não fica para trás)
const TENTATIVAS = 120;

/** Números pseudoaleatórios com semente: a mesma carteira gera sempre a mesma programação. */
function sorteio(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Escolhe os pedidos de um dia entre os candidatos (na ordem da fila): a combinação que mais ocupa os setores sem
 * passar de nenhum. `uso` é o que o dia já tem.
 */
function escolherDia(candidatos, uso, capacidade, semente) {
  const setores = Object.keys(capacidade);
  const itens = candidatos.map((p, posicao) => {
    const c = cargaDosSetores(p);
    return { p, posicao: posicao / candidatos.length, carga: setores.map((s) => c[s]), regiao: regiaoDaRota(p.rotaNumero) };
  });
  const limite = setores.map((s) => capacidade[s] + 1e-9);
  const inicial = setores.map((s) => uso[s]);
  const cabe = (usado, x) => x.carga.every((m, k) => usado[k] + m <= limite[k]);
  const somar = (usado, x, sinal = 1) => x.carga.forEach((m, k) => { usado[k] += sinal * m; });

  const fixos = [];
  const base = [...inicial];
  for (const x of itens) {
    if (fixos.length >= OBRIGATORIOS) break;
    if (!cabe(base, x)) continue;
    fixos.push(x);
    somar(base, x);
  }
  const livres = itens.filter((x) => !fixos.includes(x));

  const completar = (escolhidos, usado, ordem) => {
    const dentro = new Set(escolhidos);
    for (const x of ordem) {
      if (!dentro.has(x) && cabe(usado, x)) {
        escolhidos.push(x);
        somar(usado, x);
      }
    }
    return escolhidos;
  };
  // Todas as parcelas crescem ao incluir um pedido que cabe: deixar espaço vazio nunca melhora a nota.
  const maior = Math.max(...limite);
  const nota = (escolhidos) => {
    const usado = [...inicial];
    const regioes = new Map();
    let fila = 0;
    for (const x of [...fixos, ...escolhidos]) {
      somar(usado, x);
      const m = Math.max(...x.carga);
      fila += x.posicao * m;
      regioes.set(x.regiao, (regioes.get(x.regiao) ?? 0) + m);
    }
    const ocupacao = usado.reduce((t, m, k) => t + (capacidade[setores[k]] ? m / capacidade[setores[k]] : 0), 0);
    const duas = [...regioes.values()].sort((a, b) => b - a).slice(0, 2).reduce((t, m) => t + m, 0);
    return ocupacao + (PESO_DA_REGIAO * duas - PESO_DA_FILA * fila) / maior;
  };

  const aleatorio = sorteio(semente);
  let melhor = completar([], [...base], livres);
  let melhorNota = nota(melhor);
  for (let t = 0; t < TENTATIVAS; t++) {
    const ruido = 0.1 + (t % 6) * 0.3;
    const ordem = livres.map((x) => [x.posicao + aleatorio() * ruido, x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const tentativa = completar([], [...base], ordem);
    const n = nota(tentativa);
    if (n > melhorNota) [melhor, melhorNota] = [tentativa, n];
  }
  // Troca fina: tira um pedido de cada vez e completa o buraco com outros, enquanto melhorar.
  for (let volta = 0, mudou = true; mudou && volta < 4; volta++) {
    mudou = false;
    for (const fora of [...melhor]) {
      if (!melhor.includes(fora)) continue;
      const resto = melhor.filter((x) => x !== fora);
      const usado = [...base];
      for (const x of resto) somar(usado, x);
      const tentativa = completar(resto, usado, livres.filter((x) => x !== fora));
      const n = nota(tentativa);
      if (n > melhorNota + 1e-9) [melhor, melhorNota, mudou] = [tentativa, n, true];
    }
  }
  return [...fixos, ...melhor].map((x) => x.p);
}

/**
 * Enche os dias até o máximo da capacidade de cada setor com os pedidos da `fila` (já na ordem de prioridade). Nenhum
 * dia passa da capacidade. Pedido maior que um dia, quando chega a vez dele, é dividido em partes iguais em dias
 * seguidos, com `parte: { numero, de, pedido }`. Dentro do dia, a sequência de produção é por perfil e cor.
 */
export function encherDias(fila, dias, capacidade = CAPACIDADE_DIARIA) {
  const setores = Object.keys(capacidade);
  const resultado = dias.map((dia) => ({ dia, pedidos: [] }));
  const uso = dias.map(() => Object.fromEntries(setores.map((s) => [s, 0])));
  const colocar = (d, p) => {
    resultado[d].pedidos.push(p);
    const c = cargaDosSetores(p);
    for (const s of setores) uso[d][s] += c[s];
  };
  const avisos = [];
  const usados = new Set();
  const metros = (v) => Math.round(v).toLocaleString("pt-BR");

  // Pedidos maiores que um dia, só os que a fila alcança nesta semana.
  let antes = 0;
  for (const p of fila) {
    const c = cargaDosSetores(p);
    const vezes = setores.map((s) => (capacidade[s] ? c[s] / capacidade[s] : 0));
    const partes = Math.ceil(Math.max(...vezes) - 1e-9);
    if (antes >= dias.length) break;
    antes += Math.max(...vezes);
    if (partes <= 1) continue;
    usados.add(p); // não entra inteiro em nenhum dia
    const parte = Array.from({ length: partes }, (_, k) => dividirPedido(p, k + 1, partes));
    const cabeEm = (d, x) => setores.every((s) => uso[d][s] + cargaDosSetores(x)[s] <= capacidade[s] + 1e-9);
    const inicio = resultado.findIndex((_, d) => d + partes <= dias.length && parte.every((x, k) => cabeEm(d + k, x)));
    if (inicio < 0) {
      avisos.push(`${p.codigo} passa a capacidade de um dia e não coube em dias seguidos desta semana: fica para a próxima.`);
      continue;
    }
    parte.forEach((x, k) => colocar(inicio + k, x));
    const apertado = setores[vezes.indexOf(Math.max(...vezes))];
    avisos.push(`${p.codigo} passa a capacidade de um dia (${NOMES_DOS_SETORES[apertado] ?? apertado}: ${metros(c[apertado])} de ${metros(capacidade[apertado])} m): dividido em ${partes} dias (${dias.slice(inicio, inicio + partes).map((x) => x.slice(8, 10) + "/" + x.slice(5, 7)).join(", ")}); cada parte carrega no dia útil seguinte (entrega parcial).`);
  }

  resultado.forEach((r, d) => {
    const candidatos = fila.filter((p) => !usados.has(p) && Object.entries(cargaDosSetores(p)).every(([s, m]) => !(s in capacidade) || m <= capacidade[s] + 1e-9));
    for (const p of escolherDia(candidatos, uso[d], capacidade, Number(r.dia.replaceAll("-", "")))) {
      usados.add(p);
      colocar(d, p);
    }
  });
  for (const r of resultado) fecharDia(r, capacidade);
  return { capacidade, dias: resultado, avisos };
}

/**
 * Encaixa pedidos em dias que já têm os seus, sem tirar nem mudar ninguém: cada um, na ordem da `fila`, vai para o
 * primeiro dia `aberto` em que todos os setores que ele usa comportam; maior que um dia, em partes iguais em dias
 * seguidos. `dias` = [{ dia, pedidos, aberto }] (é alterado). Devolve Map(pedido → datas em que entrou).
 */
export function encaixar(fila, dias, capacidade = CAPACIDADE_DIARIA) {
  const setores = Object.keys(capacidade);
  const uso = dias.map((x) => Object.fromEntries(setores.map((s) => [s, x.pedidos.reduce((t, p) => t + cargaDosSetores(p)[s], 0)])));
  const cabe = (k, p) => {
    const c = cargaDosSetores(p);
    return dias[k].aberto && setores.every((s) => !c[s] || uso[k][s] + c[s] <= capacidade[s] + 1e-9);
  };
  const entrou = new Map();
  for (const p of fila) {
    const c = cargaDosSetores(p);
    const partes = Math.max(1, Math.ceil(Math.max(...setores.map((s) => (capacidade[s] ? c[s] / capacidade[s] : 0))) - 1e-9));
    const pedacos = partes === 1 ? [p] : Array.from({ length: partes }, (_, k) => dividirPedido(p, k + 1, partes));
    const inicio = dias.findIndex((_, i) => i + partes <= dias.length && pedacos.every((x, k) => cabe(i + k, x)));
    if (inicio < 0) continue;
    pedacos.forEach((x, k) => {
      dias[inicio + k].pedidos.push(x);
      const carga = cargaDosSetores(x);
      for (const s of setores) uso[inicio + k][s] += carga[s];
    });
    entrou.set(p, pedacos.map((_, k) => dias[inicio + k].dia));
  }
  return entrou;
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
      bobinaForroKg: (i.bobinaForroKg ?? 0) / n,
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
  r.regioes = [...new Set(r.pedidos.map((p) => regiaoDaRota(p.rotaNumero)))];
  ordenarSequencia(r.pedidos);
}

/** Sequência de produção do dia: por perfil, depois cor do claro ao escuro. */
export function ordenarSequencia(pedidos) {
  return pedidos.sort((a, b) => perfilPrincipal(a).localeCompare(perfilPrincipal(b)) || ordemDaCor(corPrincipal(a)) - ordemDaCor(corPrincipal(b)) || a.numero - b.numero);
}

/**
 * Corte, corte/forro e pintura não precisam andar junto com a colagem: o setor com folga faz o serviço dos próximos
 * dias (processo: corte → pintura → colagem → expedição). `dias` em ordem de data: { dia, corte (data do corte),
 * entradas: [{ chave, carga }] }, onde cada entrada é um pedido (ou parte) da produção daquele dia.
 *
 * Primeiro entra o que é do próprio dia e ainda não foi feito; depois, o dos dias seguintes que cabe, na ordem, desde que
 * seja produzido na MESMA SEMANA em que o serviço é feito: nada fica no chão esperando a outra semana. Por isso a sexta
 * (ou o sábado) corta só o que é da segunda, que é o corte do próprio dia. Só se
 * pinta o que já foi cortado em dia anterior. Dia que já passou não recebe adiantamento. `registrado`
 * ({ corte: { data: [chave] }, corteForro: {...}, pintura: {...} }) é tudo o que foi mandado fazer em cada data: o de
 * datas passadas não volta para a lista (mesmo que o pedido mude de dia), e a lista adiantada de hoje não muda.
 *
 * Devolve, para cada dia, { corte, corteForro, pintura } com { uso, adiantados: [entrada com `producao`], feitosAntes: Map(chave →
 * data) }, e em `planejado` o que cada data a partir de hoje manda fazer, no formato de `registrado`.
 */
export function adiantarEtapas(dias, capacidade, { hoje, registrado = {} }) {
  const semanaDe = (data) => {
    const d = new Date(`${data}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10); // a segunda-feira
  };
  const ETAPAS = {
    // A telha e a chapa forro são cortadas em separado. No corte, puxa primeiro o que ainda vai ser pintado.
    corte: { setor: "corte", quando: (d) => d.corte, liberada: () => true, primeiro: (e) => e.carga.pintura > 0 },
    corteForro: { setor: "corteForro", quando: (d) => d.corte, liberada: () => true },
    // Serviço de pintura não passa pelo corte; telha só vai para a pintura depois de cortada.
    pintura: { setor: "pintura", quando: (d) => d.dia, liberada: (e, data, feito) => !(e.carga.corte > 0) || (feito.corte.get(e.chave) ?? feito.corte.get(e.chave.split("/")[0]) ?? "9999") < data },
  };
  const feito = { corte: new Map(), corteForro: new Map(), pintura: new Map() }; // chave → data em que é feito
  for (const etapa of Object.keys(ETAPAS)) {
    for (const [data, chaves] of Object.entries(registrado[etapa] ?? {})) {
      if (data < hoje) for (const c of chaves) feito[etapa].set(c, data);
    }
  }
  const planejado = { corte: {}, corteForro: {}, pintura: {} };
  // Pedido feito inteiro e depois dividido em partes continua feito.
  const quandoFoi = (etapa, chave) => feito[etapa].get(chave) ?? feito[etapa].get(chave.split("/")[0]);
  const resultado = dias.map(() => ({}));

  dias.forEach((dia, i) => {
    for (const [etapa, { setor, quando, liberada, primeiro = () => false }] of Object.entries(ETAPAS)) {
      const data = quando(dia);
      let uso = 0;
      const feitosAntes = new Map();
      const adiantados = [];
      for (const e of dia.entradas.filter((e) => e.carga[setor] > 0)) {
        const antes = quandoFoi(etapa, e.chave);
        if (antes && antes < data) feitosAntes.set(e.chave, antes);
        else {
          uso += e.carga[setor];
          feito[etapa].set(e.chave, data);
        }
      }
      if (data >= hoje) {
        const congelada = data === hoje && registrado[etapa]?.[hoje] ? new Set(registrado[etapa][hoje]) : null;
        // A lista de hoje que o setor já recebeu vale como está; as outras só adiantam dentro da semana.
        const proximos = dias.slice(i + 1)
          .flatMap((depois) => depois.entradas.map((e) => ({ e, producao: depois.dia })))
          .filter(({ e, producao }) => (congelada ? congelada.has(e.chave) : semanaDe(producao) === semanaDe(data)));
        for (const { e, producao } of [...proximos.filter((x) => primeiro(x.e)), ...proximos.filter((x) => !primeiro(x.e))]) {
          if (!(e.carga[setor] > 0) || quandoFoi(etapa, e.chave)) continue;
          if (!liberada(e, data, feito) || uso + e.carga[setor] > capacidade[setor] + 1e-9) continue;
          uso += e.carga[setor];
          feito[etapa].set(e.chave, data);
          adiantados.push({ ...e, producao });
        }
        const doDia = dia.entradas.filter((e) => e.carga[setor] > 0 && !feitosAntes.has(e.chave));
        planejado[etapa][data] = [...(planejado[etapa][data] ?? []), ...doDia.map((e) => e.chave), ...adiantados.map((e) => e.chave)];
      }
      resultado[i][etapa] = { uso, adiantados, feitosAntes };
    }
  });
  return { dias: resultado, planejado };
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
