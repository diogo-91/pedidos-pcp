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
 * Ordem em que os pedidos devem entrar na produção, mantendo as proporções da semana (no máximo 30% antigos, no mínimo
 * 70% com recebível) enquanto houver pedidos dos dois tipos. Cada pedido: { numero, codigo, dataEmissao, prazo,
 * bobinaKg, aReceber, rotaNumero, itens: [{ perfil, cor, bobinaKg, metros }] }. Quem não ocupa nenhum setor fica de fora.
 */
export function ordemDePrioridade(carteira, params = PARAMETROS_SEMANA) {
  const candidatos = carteira.filter((p) => Object.values(cargaDosSetores(p)).some((m) => m > 0));
  const filas = {
    novos: ordenar(candidatos.filter((p) => ehNovo(p, params)), true),
    antigos: ordenar(candidatos.filter((p) => !ehNovo(p, params)), false),
  };
  const ordem = [];
  let antigos = 0;
  let semRecebivel = 0;
  while (filas.novos.length || filas.antigos.length) {
    const antigoDentroDoLimite = (antigos + 1) / (ordem.length + 1) <= params.maximoAntigos + 1e-9;
    const pedirRecebivel = (semRecebivel + 1) / (ordem.length + 1) > 1 - params.minimoComRecebivel + 1e-9;
    const proximo = (fila) => (pedirRecebivel && fila.find((p) => temRecebivel(p, params))) || fila[0];
    const novo = proximo(filas.novos);
    const antigo = proximo(filas.antigos);
    const escolhido = antigo && (!novo || (antigoDentroDoLimite && prioridadeDoAntigo(antigo, novo))) ? antigo : novo;
    ordem.push(escolhido);
    if (!ehNovo(escolhido, params)) antigos++;
    if (!temRecebivel(escolhido, params)) semRecebivel++;
    const fila = ehNovo(escolhido, params) ? filas.novos : filas.antigos;
    fila.splice(fila.indexOf(escolhido), 1);
  }
  return ordem;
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
    avisos.push(`Antigos acima de ${percentual(params.maximoAntigos)} (${antigos} de ${total})${params.manual ? "." : ": entraram para encher a capacidade dos dias."}`);
  }
  if (total && comRecebivel / total < params.minimoComRecebivel - 1e-9) {
    avisos.push(`Só ${comRecebivel} de ${total} pedidos com recebível (meta: ${percentual(params.minimoComRecebivel)})${params.manual ? "." : ": os demais entraram para encher a capacidade dos dias."}`);
  }
  const setores = params.capacidadeDaSemana ? usoDosSetores(pedidos, params.capacidadeDaSemana) : null;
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

/** Cor do forro de baixo pela descrição ("TELHA FORRO METÁLICO (AMADEIRADO ESCURO + PIR) ..." -> "Amadeirado escuro"). */
export function corDoForro(descricao) {
  const m = /FORRO\s+(?:MET[AÁ]LICO|PVC)\s*\(([^)+]+)/i.exec(String(descricao ?? ""));
  return m ? nomeDaCor(m[1]) : "Cor do forro não informada";
}

/** Linha da bobina na lista de material: o perfil, ou "TR40 · bobina Verde bandeira" quando a bobina é comprada já pintada. */
const nomeDaBobina = (i) => (i.bobinaPronta ? `${i.perfil} · bobina ${i.bobinaPronta}` : i.perfil);

/**
 * Material para produzir os pedidos da semana. Cada item pode trazer: categoria, metros, bobinaKg, perfil, epsM,
 * colaTubos, tintas [{ cor, kg }], produto (descrição).
 */
export function materiaisDaSemana(pedidos) {
  const somar = (mapa, chave, v) => mapa.set(chave, (mapa.get(chave) ?? 0) + (v || 0));
  const bobinaPorPerfil = new Map();
  const forroPorCor = new Map();
  const bobinaForroPorCor = new Map();
  const pvcPorCor = new Map();
  const tintaPorCor = new Map();
  let bobina = 0, eps = 0, pir = 0, cola = 0, forro = 0, pvc = 0;
  for (const p of pedidos) {
    if (p.foraDaCarteira) continue; // entregue, cancelado ou baixado: não há mais o que comprar
    for (const i of p.itens) {
      bobina += i.bobinaKg ?? 0;
      somar(bobinaPorPerfil, nomeDaBobina(i), i.bobinaKg);
      if (i.bobinaForroKg > 0) somar(bobinaForroPorCor, corDoForro(i.produto), i.bobinaForroKg);
      if (i.categoria === "TELHA_PVC") {
        pvc += i.metros ?? 0;
        somar(pvcPorCor, corDoForro(i.produto), i.metros);
      }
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
    bobinaForroKg: Math.round([...bobinaForroPorCor.values()].reduce((t, v) => t + v, 0) * 10) / 10,
    bobinaForroPorCor: lista(bobinaForroPorCor),
    forroPvcM: Math.round(pvc * 10) / 10,
    forroPvcPorCor: lista(pvcPorCor),
    epsM: Math.ceil(eps - 1e-9),
    pirM: Math.ceil(pir - 1e-9),
    colaTubos: Math.ceil(cola - 1e-9),
    tintaKg: Math.round([...tintaPorCor.values()].reduce((t, v) => t + v, 0) * 10) / 10,
    tintaPorCor: lista(tintaPorCor),
  };
}

/**
 * Quanto um pedido consome de cada material, sem margem nem arredondamento para cima, para a tela listar os pedidos de uma
 * linha do material. Chaves: "bobina:TR40", "bobinaForro:Branco", "forroPvc:Cumaru", "eps", "pir", "cola", "tinta:Branco".
 */
export function consumoDoPedido(pedido) {
  if (pedido.foraDaCarteira) return {};
  const c = {};
  const somar = (chave, v) => { if (v > 0) c[chave] = Math.round(((c[chave] ?? 0) + v) * 1000) / 1000; };
  for (const i of pedido.itens ?? []) {
    somar(`bobina:${nomeDaBobina(i)}`, i.bobinaKg);
    somar(`bobinaForro:${corDoForro(i.produto)}`, i.bobinaForroKg);
    if (i.categoria === "TELHA_PVC") somar(`forroPvc:${corDoForro(i.produto)}`, i.metros);
    somar(nucleoDoProduto(i.produto) === "PIR" ? "pir" : "eps", i.epsM);
    somar("cola", i.colaTubos);
    for (const t of i.tintas ?? []) somar(`tinta:${nomeDaCor(t.cor)}`, t.kg);
  }
  return c;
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
    bobinaForroKg: Math.round((m.bobinaForroKg ?? 0) * f * 10) / 10,
    bobinaForroPorCor: lista(m.bobinaForroPorCor ?? []),
    forroPvcM: Math.round((m.forroPvcM ?? 0) * f * 10) / 10,
    forroPvcPorCor: lista(m.forroPvcPorCor ?? []),
    epsM: Math.ceil(m.epsM * f - 1e-9),
    pirM: Math.ceil(m.pirM * f - 1e-9),
    colaTubos: Math.ceil(m.colaTubos * f - 1e-9),
    tintaKg: Math.round(m.tintaKg * f * 10) / 10,
    tintaPorCor: lista(m.tintaPorCor),
  };
}
