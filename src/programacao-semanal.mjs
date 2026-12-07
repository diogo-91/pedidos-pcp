// Programação semanal de produção (regras da GFERRO de 04/12/2026, ver conhecimento/11-programacao-semanal.md).
// Funções puras: recebem a carteira já lida do banco e devolvem a proposta da semana. Nada é gravado aqui.

export const PARAMETROS_SEMANA = {
  bobinaKgPorSemana: 30_000,
  kgPorMetroDeChapa: 3.2,
  dataDeCorte: "2026-12-03", // emitido antes = antigo; a partir desta data = novo
  maximoAntigos: 0.3, // fração dos pedidos da semana
  minimoComRecebivel: 0.7, // fração dos pedidos da semana
  recebivelMinimo: 1, // R$: abaixo disso o pedido conta como quitado
};

/**
 * Capacidade de cada setor por dia, em metros (informada pela GFERRO em 07/12/2026). A semana pode programar até
 * capacidade × dias úteis em cada setor, além do limite de bobina.
 */
export const CAPACIDADE_DIARIA = { corte: 1500, corteForro: 300, pintura: 1000, colagem: 1000, expedicao: 1500, logistica: 1750 };
export const NOMES_DOS_SETORES = { corte: "Corte", corteForro: "Corte/Forro", pintura: "Pintura", colagem: "Colagem", expedicao: "Expedição", logistica: "Logística" };

/** Capacidade de uma semana com `dias` dias úteis. */
export function capacidadeDaSemana(dias, diaria = CAPACIDADE_DIARIA) {
  return Object.fromEntries(Object.entries(diaria).map(([setor, m]) => [setor, m * dias]));
}

/**
 * Metros que o pedido ocupa em cada setor: corte = telha (item que consome bobina); corteForro = chapa forro (item de
 * telha forro, que além da chapa de cima tem a forro); pintura = item com tinta (inclui serviço de pintura); colagem = item com cola (sanduíche, semi, forro); expedição e logística = tudo que sai da fábrica
 * produzido (telha e serviço de pintura).
 */
export function cargaDosSetores(pedido) {
  const c = Object.fromEntries(Object.keys(CAPACIDADE_DIARIA).map((s) => [s, 0]));
  for (const i of pedido.itens ?? []) {
    const m = i.metros ?? 0;
    const pintado = i.tintas ? i.tintas.length > 0 : Boolean(i.cor) && !/sem pintura/i.test(i.cor);
    if (i.bobinaKg > 0) c.corte += m;
    if (i.categoria === "FORRO") c.corteForro += m;
    if (pintado) c.pintura += m;
    if (i.colaTubos > 0) c.colagem += m;
    if (i.bobinaKg > 0 || pintado) {
      c.expedicao += m;
      c.logistica += m;
    }
  }
  return c;
}

const somarSetores = (pedidos) => {
  const total = Object.fromEntries(Object.keys(CAPACIDADE_DIARIA).map((s) => [s, 0]));
  for (const p of pedidos) for (const [s, m] of Object.entries(cargaDosSetores(p))) total[s] += m;
  return total;
};

/** Uso de cada setor frente à capacidade: { corte: { m2, capacidade, ocupacao }, ... }. */
export function usoDosSetores(pedidos, capacidade) {
  const total = somarSetores(pedidos);
  return Object.fromEntries(Object.entries(capacidade).map(([s, cap]) => [s, {
    m2: Math.round(total[s] * 10) / 10,
    capacidade: cap,
    ocupacao: cap ? Math.round((total[s] / cap) * 1000) / 10 : 0,
  }]));
}

/** Região de entrega a partir do número da rota (1 a 23). */
export function regiaoDaRota(numero) {
  if (numero == null) return "Sem rota";
  if ([1, 2, 3, 4, 5].includes(numero)) return "Sorocaba e região";
  if ([10, 11, 12, 13].includes(numero)) return "Grande SP / capital";
  if ([14, 15, 18].includes(numero)) return "Litoral";
  if (numero === 19) return "Outros estados";
  return "Interior";
}

/** TR25, TR40 ou "Outros perfis", pela descrição do produto. */
export function perfilDoProduto(descricao) {
  const m = /\bTR\s*-?\s*(25|40)\b/i.exec(String(descricao ?? ""));
  return m ? `TR${m[1]}` : "Outros perfis";
}

/** "AMADEIRADO ESCURO" -> "Amadeirado escuro"; "A DEFINIR" -> "Cor a definir". */
export function nomeDaCor(cor) {
  const t = String(cor ?? "").trim();
  if (!t || /^a definir$/i.test(t)) return "Cor a definir";
  const minusculo = t.toLocaleLowerCase("pt-BR");
  return minusculo.charAt(0).toLocaleUpperCase("pt-BR") + minusculo.slice(1);
}

const temRecebivel = (p, params) => p.aReceber > params.recebivelMinimo;
const ehNovo = (p, params) => p.dataEmissao >= params.dataDeCorte;

/** Antigos: prazo mais vencido primeiro, depois emissão; novos: emissão, depois prazo. */
function ordenar(lista, novos) {
  const prazo = (p) => p.prazo ?? "9999-12-31";
  return [...lista].sort((a, b) =>
    novos
      ? a.dataEmissao.localeCompare(b.dataEmissao) || prazo(a).localeCompare(prazo(b)) || a.numero - b.numero
      : prazo(a).localeCompare(prazo(b)) || a.dataEmissao.localeCompare(b.dataEmissao) || a.numero - b.numero,
  );
}

/**
 * Monta a semana a partir da carteira. Cada pedido: { numero, codigo, cliente, dataEmissao, prazo, bobinaKg,
 * aReceber, rotaNumero, rota, itens: [{ perfil, cor, bobinaKg, metros }] }. Pedidos sem bobina são ignorados.
 */
export function montarSemana(carteira, params = PARAMETROS_SEMANA) {
  const candidatos = carteira.filter((p) => p.bobinaKg > 0);
  const filas = {
    novos: ordenar(candidatos.filter((p) => ehNovo(p, params)), true),
    antigos: ordenar(candidatos.filter((p) => !ehNovo(p, params)), false),
  };
  const escolhidos = [];
  const avisos = [];
  let kg = 0;
  const limites = params.capacidadeDaSemana ?? null;
  const usoSetores = Object.fromEntries(Object.keys(CAPACIDADE_DIARIA).map((s) => [s, 0]));
  const carga = new Map(candidatos.map((p) => [p, cargaDosSetores(p)]));
  const conta = () => ({
    total: escolhidos.length,
    antigos: escolhidos.filter((p) => !ehNovo(p, params)).length,
    semRecebivel: escolhidos.filter((p) => !temRecebivel(p, params)).length,
  });
  const cabe = (p) =>
    kg + p.bobinaKg <= params.bobinaKgPorSemana &&
    (!limites || Object.entries(limites).every(([setor, cap]) => usoSetores[setor] + carga.get(p)[setor] <= cap + 1e-9));

  /** Próximo da fila que cabe; se pedirRecebivel, prefere o primeiro que cabe e tem recebível. */
  const proximo = (fila, pedirRecebivel) => {
    const queCabem = fila.filter(cabe);
    if (!queCabem.length) return null;
    if (pedirRecebivel) return queCabem.find((p) => temRecebivel(p, params)) ?? queCabem[0];
    return queCabem[0];
  };

  for (;;) {
    const c = conta();
    // Antigo só se continuar dentro de 30% (ou se não houver novo que caiba: completa com antigos).
    const antigoDentroDoLimite = (c.antigos + 1) / (c.total + 1) <= params.maximoAntigos + 1e-9;
    const semRecebivelEstoura = (c.semRecebivel + 1) / (c.total + 1) > 1 - params.minimoComRecebivel + 1e-9;
    const novo = proximo(filas.novos, semRecebivelEstoura);
    const antigo = proximo(filas.antigos, semRecebivelEstoura);
    let escolhido = null;
    if (antigo && antigoDentroDoLimite && (!novo || prioridadeDoAntigo(antigo, novo))) escolhido = antigo;
    else if (novo) escolhido = novo;
    else if (antigo) escolhido = antigo; // acabaram os novos: completa com antigos
    if (!escolhido) break;
    escolhidos.push(escolhido);
    kg += escolhido.bobinaKg;
    for (const [setor, m] of Object.entries(carga.get(escolhido))) usoSetores[setor] += m;
    for (const fila of Object.values(filas)) {
      const i = fila.indexOf(escolhido);
      if (i >= 0) fila.splice(i, 1);
    }
  }

  const maiores = candidatos.filter((p) => p.bobinaKg > params.bobinaKgPorSemana);
  const toneladas = (params.bobinaKgPorSemana / 1000).toLocaleString("pt-BR");
  for (const p of maiores) avisos.push(`${p.codigo} sozinho passa de ${toneladas} t (${Math.round(p.bobinaKg)} kg): precisa ser dividido pelo PCP.`);
  const { resumo, avisos: avisosDoResumo } = resumirSemana(escolhidos, params);
  return { pedidos: escolhidos, sobra: { novos: filas.novos, antigos: filas.antigos }, resumo, avisos: [...avisosDoResumo, ...avisos] };
}

/** Resumo e avisos de um conjunto de pedidos da semana (proporções, bobina, metragem, recebíveis e setores). */
export function resumirSemana(pedidos, params = PARAMETROS_SEMANA) {
  const total = pedidos.length;
  const antigos = pedidos.filter((p) => !ehNovo(p, params)).length;
  const comRecebivel = pedidos.filter((p) => temRecebivel(p, params)).length;
  const kg = pedidos.reduce((t, p) => t + p.bobinaKg, 0);
  const avisos = [];
  // Numa semana editada à mão (params.manual) o aviso não explica o motivo: a escolha foi do PCP.
  const percentual = (v) => `${Math.round(v * 100)}%`;
  if (total && antigos / total > params.maximoAntigos + 1e-9) {
    avisos.push(`Antigos acima de ${percentual(params.maximoAntigos)} (${antigos} de ${total})${params.manual ? "." : ": não havia pedidos novos suficientes; a semana foi completada com antigos."}`);
  }
  if (total && comRecebivel / total < params.minimoComRecebivel - 1e-9) {
    avisos.push(`Só ${comRecebivel} de ${total} pedidos com recebível (meta: ${percentual(params.minimoComRecebivel)})${params.manual ? "." : ": faltaram pedidos com valor a receber."}`);
  }
  const setores = params.capacidadeDaSemana ? usoDosSetores(pedidos, params.capacidadeDaSemana) : null;
  if (setores) {
    const cheios = Object.entries(setores).filter(([, u]) => u.ocupacao >= 95).map(([s, u]) => `${NOMES_DOS_SETORES[s]} (${u.ocupacao.toLocaleString("pt-BR")}%)`);
    if (!params.manual && cheios.length && kg < params.bobinaKgPorSemana * 0.95) {
      avisos.push(`A capacidade de ${cheios.join(", ")} limitou a semana antes das ${(params.bobinaKgPorSemana / 1000).toLocaleString("pt-BR")} t de bobina.`);
    }
  }
  return {
    resumo: {
      pedidos: total,
      antigos,
      novos: total - antigos,
      comRecebivel,
      bobinaKg: Math.round(kg * 10) / 10,
      metrosDeChapa: Math.round((kg / params.kgPorMetroDeChapa) * 10) / 10,
      metrosDeTelha: Math.round(pedidos.reduce((t, p) => t + p.itens.reduce((s, i) => s + (i.bobinaKg > 0 ? i.metros ?? 0 : 0), 0), 0) * 10) / 10,
      aReceber: Math.round(pedidos.reduce((t, p) => t + Math.max(0, p.aReceber), 0) * 100) / 100,
      ocupacao: Math.round((kg / params.bobinaKgPorSemana) * 1000) / 10,
      setores,
    },
    avisos,
  };
}

/** Entre um antigo e um novo (ambos permitidos), o antigo vai antes se já estiver atrasado e o novo não. */
function prioridadeDoAntigo(antigo, novo) {
  return (antigo.prazo ?? "9999") <= (novo.prazo ?? "9999");
}

/** Agrupa os pedidos da semana por perfil, cor e região (um pedido aparece em cada grupo em que tem itens). */
export function agruparSemana(pedidos) {
  const porChave = (chaveDoItem) => {
    const grupos = new Map();
    for (const p of pedidos) {
      for (const item of p.itens) {
        if (!(item.bobinaKg > 0)) continue; // agrupa só o que é telha (consome bobina)
        const chave = chaveDoItem(item, p);
        if (!grupos.has(chave)) grupos.set(chave, new Map());
        const g = grupos.get(chave);
        const atual = g.get(p.numero) ?? { codigo: p.codigo, cliente: p.cliente, rota: p.rotaNumero, bobinaKg: 0, metros: 0 };
        atual.bobinaKg += item.bobinaKg ?? 0;
        atual.metros += item.metros ?? 0;
        g.set(p.numero, atual);
      }
    }
    return [...grupos].map(([nome, g]) => {
      const lista = [...g.values()];
      return {
        nome,
        pedidos: lista,
        bobinaKg: Math.round(lista.reduce((t, x) => t + x.bobinaKg, 0) * 10) / 10,
        metros: Math.round(lista.reduce((t, x) => t + x.metros, 0) * 10) / 10,
      };
    }).sort((a, b) => b.bobinaKg - a.bobinaKg || a.nome.localeCompare(b.nome, "pt-BR"));
  };
  return {
    porPerfil: porChave((i) => i.perfil),
    porCor: porChave((i) => i.cor),
    porRegiao: porChave((_i, p) => regiaoDaRota(p.rotaNumero)),
  };
}

/** Núcleo isolante pela descrição: PIR quando o produto cita PIR; senão EPS. */
export function nucleoDoProduto(descricao) {
  return /\bPIR\b/i.test(String(descricao ?? "")) ? "PIR" : "EPS";
}

/** Cor da chapa forro pela descrição ("TELHA FORRO METÁLICO (AMADEIRADO ESCURO + PIR) ..." -> "Amadeirado escuro"). */
export function corDoForro(descricao) {
  const m = /FORRO\s+MET[AÁ]LICO\s*\(([^)+]+)/i.exec(String(descricao ?? ""));
  return m ? nomeDaCor(m[1]) : "Cor do forro não informada";
}

/**
 * Material para produzir os pedidos da semana. Cada item pode trazer: categoria, metros, bobinaKg, perfil, epsM,
 * colaTubos, tintas [{ cor, kg }], produto (descrição).
 */
export function materiaisDaSemana(pedidos) {
  const somar = (mapa, chave, v) => mapa.set(chave, (mapa.get(chave) ?? 0) + (v || 0));
  const bobinaPorPerfil = new Map();
  const forroPorCor = new Map();
  const tintaPorCor = new Map();
  let bobina = 0, eps = 0, pir = 0, cola = 0, forro = 0;
  for (const p of pedidos) {
    for (const i of p.itens) {
      bobina += i.bobinaKg ?? 0;
      somar(bobinaPorPerfil, i.perfil, i.bobinaKg);
      if (nucleoDoProduto(i.produto) === "PIR") pir += i.epsM ?? 0;
      else eps += i.epsM ?? 0;
      cola += i.colaTubos ?? 0;
      if (i.categoria === "FORRO") {
        forro += i.metros ?? 0;
        somar(forroPorCor, corDoForro(i.produto), i.metros);
      }
      for (const t of i.tintas ?? []) somar(tintaPorCor, nomeDaCor(t.cor), t.kg);
    }
  }
  const lista = (mapa, casas = 1) => [...mapa].map(([nome, v]) => ({ nome, quantidade: Math.round(v * 10 ** casas) / 10 ** casas })).filter((x) => x.quantidade > 0).sort((a, b) => b.quantidade - a.quantidade);
  return {
    bobinaKg: Math.round(bobina * 10) / 10,
    bobinaPorPerfil: lista(bobinaPorPerfil),
    chapaForroM: Math.round(forro * 10) / 10,
    chapaForroPorCor: lista(forroPorCor),
    epsM: Math.ceil(eps - 1e-9),
    pirM: Math.ceil(pir - 1e-9),
    colaTubos: Math.ceil(cola - 1e-9),
    tintaKg: Math.round([...tintaPorCor.values()].reduce((t, v) => t + v, 0) * 10) / 10,
    tintaPorCor: lista(tintaPorCor),
  };
}

/** Material com margem de segurança (ex.: 0,10 = 10% a mais). Isolante e cola arredondados para cima. */
export function materiaisComMargem(m, margem) {
  const f = 1 + margem;
  const lista = (l, casas = 1) => l.map((x) => ({ ...x, quantidade: Math.round(x.quantidade * f * 10 ** casas) / 10 ** casas }));
  return {
    bobinaKg: Math.round(m.bobinaKg * f * 10) / 10,
    bobinaPorPerfil: lista(m.bobinaPorPerfil),
    chapaForroM: Math.round(m.chapaForroM * f * 10) / 10,
    chapaForroPorCor: lista(m.chapaForroPorCor),
    epsM: Math.ceil(m.epsM * f - 1e-9),
    pirM: Math.ceil(m.pirM * f - 1e-9),
    colaTubos: Math.ceil(m.colaTubos * f - 1e-9),
    tintaKg: Math.round(m.tintaKg * f * 10) / 10,
    tintaPorCor: lista(m.tintaPorCor),
  };
}
