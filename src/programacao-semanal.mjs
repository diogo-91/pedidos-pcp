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
  const conta = () => ({
    total: escolhidos.length,
    antigos: escolhidos.filter((p) => !ehNovo(p, params)).length,
    semRecebivel: escolhidos.filter((p) => !temRecebivel(p, params)).length,
  });
  const cabe = (p) => kg + p.bobinaKg <= params.bobinaKgPorSemana;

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
    for (const fila of Object.values(filas)) {
      const i = fila.indexOf(escolhido);
      if (i >= 0) fila.splice(i, 1);
    }
  }

  const c = conta();
  if (c.total && c.antigos / c.total > params.maximoAntigos + 1e-9) {
    avisos.push(`Antigos acima de 30% (${c.antigos} de ${c.total}): não havia pedidos novos suficientes; a semana foi completada com antigos.`);
  }
  if (c.total && (c.total - c.semRecebivel) / c.total < params.minimoComRecebivel - 1e-9) {
    avisos.push(`Só ${c.total - c.semRecebivel} de ${c.total} pedidos com recebível (meta: 70%): faltaram pedidos com valor a receber.`);
  }
  const maiores = candidatos.filter((p) => p.bobinaKg > params.bobinaKgPorSemana);
  for (const p of maiores) avisos.push(`${p.codigo} sozinho passa de 30 t (${Math.round(p.bobinaKg)} kg): precisa ser dividido pelo PCP.`);

  return {
    pedidos: escolhidos,
    sobra: { novos: filas.novos, antigos: filas.antigos },
    resumo: {
      pedidos: c.total,
      antigos: c.antigos,
      novos: c.total - c.antigos,
      comRecebivel: c.total - c.semRecebivel,
      bobinaKg: Math.round(kg * 10) / 10,
      metrosDeChapa: Math.round((kg / params.kgPorMetroDeChapa) * 10) / 10,
      metrosDeTelha: Math.round(escolhidos.reduce((t, p) => t + p.itens.reduce((s, i) => s + (i.bobinaKg > 0 ? i.metros ?? 0 : 0), 0), 0) * 10) / 10,
      aReceber: Math.round(escolhidos.reduce((t, p) => t + Math.max(0, p.aReceber), 0) * 100) / 100,
      ocupacao: Math.round((kg / params.bobinaKgPorSemana) * 1000) / 10,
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
