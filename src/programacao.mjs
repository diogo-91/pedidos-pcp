// Programação de produção: lê a carteira do banco local, monta as semanas do mês com as regras de
// conhecimento/11-programacao-semanal.md (alteráveis na tela), divide cada semana nos dias pela capacidade dos setores e
// estima as cargas de entrega. A semana que o PCP editar ou gravar fica na tabela programacao_semana e deixa de ser
// recalculada. Usado pela rota /api/programacao (tela da intranet) e pelo scripts/simular-programacao.mjs.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.mjs";
import { PARAMETROS_PADRAO } from "./calculo.mjs";
import { rotaDaCidade } from "./rotas.mjs";
import { corDaBobinaPintada, corNaProgramacao } from "./bobina-pintada.mjs";
import { CONFIG_PADRAO, lerConfig } from "./programacao-config.mjs";
import { lerCancelados } from "./cancelados.mjs";
import { adiantarEtapas, dividirPedido, encaixar, encherDias, estimarRota, ordenarSequencia, PARAMETROS_LOGISTICA } from "./programacao-diaria.mjs";
import {
  agruparSemana, capacidadeDaSemana, cargaDosSetores, consumoDoPedido, corDoForro, materiaisComMargem, materiaisDaSemana, nomeDaCor, NOMES_DOS_SETORES, ordemDePrioridade,
  perfilDoProduto, regiaoDaRota, resumirSemana, usoDosSetores, PARAMETROS_SEMANA,
} from "./programacao-semanal.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let coordenadas = null;
/** Coordenadas das cidades ("UF|CIDADE" → [lat, lng]), de config/municipios.json. */
function coordenadasDasCidades() {
  coordenadas ??= JSON.parse(readFileSync(path.join(raiz, "config", "municipios.json"), "utf8"));
  return coordenadas;
}
const chaveMunicipio = (cidade, uf) => `${String(uf ?? "").toUpperCase()}|${String(cidade ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim()}`;

const iso = (d) => d.toISOString().slice(0, 10);
const somarDias = (dataIso, n) => {
  const d = new Date(`${dataIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const diaDaSemana = (dataIso) => new Date(`${dataIso}T12:00:00Z`).getUTCDay(); // 0 = domingo

/** Domingo de Páscoa (algoritmo de Meeus). */
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/**
 * Feriados nacionais do ano (fixos + Sexta-feira Santa) e os extras de PCP_FERIADOS ("AAAA-MM-DD,AAAA-MM-DD", para
 * feriado municipal, ponte ou férias coletivas).
 */
export function feriadosDoAno(ano, extras = process.env.PCP_FERIADOS ?? "") {
  const fixos = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((md) => `${ano}-${md}`);
  return new Set([...fixos, somarDias(pascoa(ano), -2), ...String(extras).split(",").map((s) => s.trim()).filter(Boolean)]);
}

/**
 * Semanas do mês "AAAA-MM": a Semana 1 começa na primeira segunda-feira; cada semana vai de segunda a sexta, sem os
 * feriados (a última pode entrar no mês seguinte). Semana sem dia útil fica de fora.
 */
export function semanasDoMes(mes, extras) {
  const [ano, m] = mes.split("-").map(Number);
  const feriados = new Set([...feriadosDoAno(ano, extras), ...feriadosDoAno(ano + 1, extras)]);
  let dia = `${mes}-01`;
  while (diaDaSemana(dia) !== 1) dia = somarDias(dia, 1);
  const semanas = [];
  for (let n = 1; Number(dia.slice(5, 7)) === m; dia = somarDias(dia, 7)) {
    const dias = [0, 1, 2, 3, 4].map((k) => somarDias(dia, k)).filter((d) => !feriados.has(d));
    if (!dias.length) continue;
    const br = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    semanas.push({ nome: `Semana ${n++}`, periodo: `${br(dias[0])} a ${br(dias.at(-1))}`, inicio: dia, dias });
  }
  return semanas;
}

const feriadosPerto = (dataIso, extras) => {
  const ano = Number(dataIso.slice(0, 4));
  return new Set([...feriadosDoAno(ano - 1, extras), ...feriadosDoAno(ano, extras), ...feriadosDoAno(ano + 1, extras)]);
};

/** Decisão da GFERRO em 08/12/2026: não há mais corte no sábado (o de 05/12 foi o último); a sexta corta o que é de segunda. */
export const ULTIMO_SABADO_COM_CORTE = "2026-12-05";

/**
 * Dia do corte da produção de `dataIso`: o corte é adiantado em 1 dia útil (segunda a sexta, sem feriado). Produção de
 * segunda → corte na sexta; de terça → segunda; depois de feriado, volta mais um dia. Sábado só teve corte até
 * ULTIMO_SABADO_COM_CORTE.
 */
export function diaDoCorte(dataIso, diasAntes = 1, extras) {
  const feriados = feriadosPerto(dataIso, extras);
  let d = dataIso;
  for (let n = 0; n < diasAntes; n++) {
    do d = somarDias(d, -1); while (diaDaSemana(d) === 0 || feriados.has(d) || (diaDaSemana(d) === 6 && d > ULTIMO_SABADO_COM_CORTE));
  }
  return d;
}

/** Próximo dia útil (carregamento da produção de um dia). */
function proximoDiaUtil(dataIso, extras) {
  const feriados = feriadosPerto(dataIso, extras);
  let d = dataIso;
  do d = somarDias(d, 1); while ([0, 6].includes(diaDaSemana(d)) || feriados.has(d));
  return d;
}

/** Carteira candidata (pedidos liberados, sem baixa local) com os itens já calculados. Somente leitura. */
export function lerCarteira(db) {
  const todos = (sql, p = {}) => db.prepare(sql).all(p);
  const pedidos = todos(
    `SELECT p.id, p.numero, p.codigo, c.nome AS cliente, c.municipio, c.uf, p.data_emissao, p.valor_total,
            (SELECT MIN(i.data_entrega) FROM pedido_item i WHERE i.pedido_id = p.id AND i.status = :lib) AS prazo,
            COALESCE((SELECT SUM(x.recebido) FROM conta_receber x WHERE x.pedido_numero = p.numero), 0) AS recebido,
            COALESCE(m.bobina_kg, 0) AS bobina_kg
     FROM pedido p LEFT JOIN cliente c ON c.id = p.id_cliente LEFT JOIN pedido_material m ON m.pedido_id = p.id
     WHERE p.liberado = 1 AND p.numero >= :minimo AND NOT EXISTS (SELECT 1 FROM baixa_pedido b WHERE b.numero = p.numero)`,
    { lib: config.statusLiberado, minimo: config.pedidoMinimo },
  );
  const itens = todos(
    `SELECT k.pedido_id, k.item_id, k.categoria, k.metros, k.bobina_kg, k.eps_m, k.cola_tubos, pr.descricao,
            (SELECT group_concat(t.cor, ' + ') FROM item_tinta t WHERE t.item_id = k.item_id) AS cores
     FROM item_calculo k JOIN pedido_item i ON i.id = k.item_id LEFT JOIN produto pr ON pr.id = i.id_produto
     WHERE k.bobina_kg > 0 OR k.eps_m > 0 OR k.cola_tubos > 0 OR k.tinta_kg > 0`,
  );
  const tintas = new Map();
  for (const t of todos("SELECT item_id, cor, kg FROM item_tinta")) {
    if (!tintas.has(t.item_id)) tintas.set(t.item_id, []);
    tintas.get(t.item_id).push({ cor: t.cor, kg: t.kg });
  }
  const calculo = { ...PARAMETROS_PADRAO, ...Object.fromEntries(todos("SELECT chave, valor FROM parametro_calculo").map((r) => [r.chave, r.valor])) };
  const itensPorPedido = new Map();
  for (const i of itens) {
    if (!itensPorPedido.has(i.pedido_id)) itensPorPedido.set(i.pedido_id, []);
    itensPorPedido.get(i.pedido_id).push({
      perfil: perfilDoProduto(i.descricao),
      cor: i.cores ? i.cores.split(" + ").map(nomeDaCor).join(" + ") : "Sem pintura",
      bobinaKg: i.bobina_kg ?? 0,
      // bobina da chapa forro (uma por cor): é outra bobina, fora de bobinaKg
      bobinaForroKg: i.categoria === "FORRO" ? (i.metros ?? 0) * calculo.chapas_forro * calculo.bobina_kg_por_metro : 0,
      metros: i.metros ?? 0,
      produto: i.descricao,
      categoria: i.categoria,
      epsM: i.eps_m ?? 0,
      colaTubos: i.cola_tubos ?? 0,
      tintas: tintas.get(i.item_id) ?? [],
    });
  }
  return pedidos.map((p) => {
    const rota = rotaDaCidade(p.municipio, p.uf);
    // Bobina comprada já na cor: a cor sai como "Sem pintura · bobina ..." e a bobina vira uma linha própria do material.
    const corPronta = corDaBobinaPintada(p.numero);
    const itensDoPedido = (itensPorPedido.get(p.id) ?? []).map((i) => (corPronta && i.bobinaKg > 0 ? { ...i, cor: corNaProgramacao(corPronta), bobinaPronta: corPronta } : i));
    return {
      numero: p.numero, codigo: p.codigo, cliente: p.cliente ?? "", cidade: [p.municipio, p.uf].filter(Boolean).join("/"), municipio: p.municipio ?? "", uf: p.uf ?? "",
      dataEmissao: p.data_emissao, prazo: p.prazo ?? null, valorTotal: p.valor_total, recebido: p.recebido,
      aReceber: Math.round((p.valor_total - p.recebido) * 100) / 100,
      bobinaKg: p.bobina_kg, rotaNumero: rota?.numero ?? null, rota: rota?.nome ?? "Sem rota", itens: itensDoPedido,
    };
  });
}

const telha = (p) => p.itens.reduce((t, i) => t + (i.bobinaKg > 0 ? i.metros : 0), 0);
const unicos = (p, campo) => [...new Set(p.itens.filter((i) => i.bobinaKg > 0).map((i) => i[campo]))].join(" / ");

/** Valor que entra na entrega deste dia: pedido dividido recebe quando a última parte sai. */
const aReceberNoDia = (p) => (!p.parte || p.parte.numero === p.parte.de ? Math.max(0, p.aReceber) : 0);
const somaReais = (lista, valor) => Math.round(lista.reduce((t, p) => t + valor(p), 0) * 100) / 100;

/** Junta as regras (padrão ou alteradas na tela) no formato que o cálculo usa. */
export function contextoDaProgramacao(cfg = CONFIG_PADRAO) {
  return {
    semana: { ...PARAMETROS_SEMANA, bobinaKgPorSemana: cfg.bobinaKgPorSemana, maximoAntigos: cfg.maximoAntigos, minimoComRecebivel: cfg.minimoComRecebivel, dataDeCorte: cfg.dataDeCorte },
    capacidade: { ...cfg.capacidade },
    margem: cfg.margemDeMaterial,
    logistica: { ...PARAMETROS_LOGISTICA, precoDiesel: cfg.precoDiesel, kmPorLitro: cfg.kmPorLitro },
    feriados: [process.env.PCP_FERIADOS ?? "", ...cfg.feriados].join(","),
  };
}

/** Uma carga (viagem) por rota: a região junta rotas de direções diferentes, a rota não. */
function cargas(pedidosDoDia, logistica) {
  const porRota = new Map();
  for (const p of pedidosDoDia) {
    const r = p.rotaNumero ?? "sem";
    if (!porRota.has(r)) porRota.set(r, []);
    porRota.get(r).push(p);
  }
  const coords = coordenadasDasCidades();
  return [...porRota].sort((a, b) => (a[0] === "sem" ? 99 : a[0]) - (b[0] === "sem" ? 99 : b[0])).map(([numero, lista]) => {
    const porCidade = new Map();
    for (const p of lista) {
      const chave = chaveMunicipio(p.municipio, p.uf);
      if (!porCidade.has(chave)) {
        const c = coords[chave];
        porCidade.set(chave, { cidade: p.cidade || "Cidade não informada", lat: c?.[0] ?? null, lng: c?.[1] ?? null, entregas: 0, kg: 0, m2: 0, pedidos: [] });
      }
      const parada = porCidade.get(chave);
      parada.entregas += 1;
      parada.kg += p.bobinaKg;
      parada.m2 += telha(p);
      parada.pedidos.push(p.codigo);
    }
    return {
      regiao: regiaoDaRota(lista[0].rotaNumero), rota: numero === "sem" ? "Sem rota cadastrada" : lista[0].rota, rotaNumero: numero === "sem" ? null : numero,
      pedidos: lista.length, kg: Math.round(lista.reduce((t, p) => t + p.bobinaKg, 0)), m2: Math.round(lista.reduce((t, p) => t + telha(p), 0)),
      aReceber: somaReais(lista, aReceberNoDia),
      ...estimarRota([...porCidade.values()], logistica),
    };
  });
}

/** Um dia pronto para a tela, a partir dos pedidos (ou partes) na ordem de produção. */
/** Metros de cada produto do pedido (ou da parte dele neste dia), para a tela somar a metragem por tipo de telha. */
function metrosPorProduto(p) {
  const somas = new Map();
  for (const i of p.itens) if (i.metros > 0) somas.set(i.produto, (somas.get(i.produto) ?? 0) + i.metros);
  return [...somas].map(([produto, metros]) => ({ produto, metros: Math.round(metros * 100) / 100 }));
}

function montarDia(dia, pedidosDoDia, ctx) {
  const materiais = materiaisDaSemana(pedidosDoDia);
  return {
    corte: diaDoCorte(dia, 1, ctx.feriados), dia, carrega: proximoDiaUtil(dia, ctx.feriados),
    bobinaKg: Math.round(pedidosDoDia.reduce((t, p) => t + p.bobinaKg, 0) * 10) / 10,
    m2: Math.round(pedidosDoDia.reduce((t, p) => t + telha(p), 0)),
    aReceber: somaReais(pedidosDoDia, aReceberNoDia),
    regioes: [...new Set(pedidosDoDia.map((p) => regiaoDaRota(p.rotaNumero)))],
    setores: usoDosSetores(pedidosDoDia, ctx.capacidade),
    materiais, materiaisComMargem: materiaisComMargem(materiais, ctx.margem),
    pedidos: pedidosDoDia.map((p) => ({
      numero: p.numero, codigo: p.codigo, cliente: p.cliente, cidade: p.cidade, rotaNumero: p.rotaNumero, regiao: regiaoDaRota(p.rotaNumero), prazo: p.prazo, bobinaKg: p.bobinaKg, m2: telha(p),
      perfil: unicos(p, "perfil"), cor: unicos(p, "cor"), novo: p.dataEmissao >= ctx.semana.dataDeCorte, temRecebivel: p.aReceber > ctx.semana.recebivelMinimo,
      aReceber: Math.max(0, p.aReceber), aReceberNoDia: aReceberNoDia(p), foraDaCarteira: Boolean(p.foraDaCarteira),
      parte: p.parte ? { numero: p.parte.numero, de: p.parte.de } : null,
      forroM: Math.round(cargaDosSetores(p).corteForro * 10) / 10,
      telhas: metrosPorProduto(p),
    })),
    // Cada pedido (ou parte) do dia, para adiantar corte e pintura; sai antes de ir para a tela.
    entradas: pedidosDoDia.map((p) => ({
      chave: p.parte ? `${p.numero}/${p.parte.numero}` : String(p.numero), numero: p.numero, codigo: p.codigo, cliente: p.cliente, perfil: unicos(p, "perfil"), cor: unicos(p, "cor"),
      bobinaKg: Math.round(p.bobinaKg * 10) / 10, parte: p.parte ? { numero: p.parte.numero, de: p.parte.de } : null, carga: cargaDosSetores(p),
      bobinaForroKg: p.foraDaCarteira ? 0 : Math.round(p.itens.reduce((t, i) => t + (i.bobinaForroKg ?? 0), 0) * 10) / 10,
      corForro: [...new Set(p.itens.filter((i) => i.categoria === "FORRO").map((i) => corDoForro(i.produto)))].join(" / "),
    })),
    // Pedido dividido em dias carrega parte a parte (o inteiro não caberia na logística de um dia).
    cargas: cargas(pedidosDoDia, ctx.logistica),
  };
}

/** Uma semana pronta: resumo, material, grupos e os dias. `programados` = pedidos inteiros (sem partes). */
function montarSemanaPronta({ nome, periodo, inicio }, dias, programados, resumo, avisos, ctx) {
  const materiais = materiaisDaSemana(programados);
  const temRecebivel = (p) => p.aReceber > ctx.semana.recebivelMinimo;
  return {
    nome: periodo ? `${nome} (${periodo})` : nome, inicio, capacidadeDiaria: ctx.capacidade, margemDeMaterial: ctx.margem, dias, ...resumo,
    avisos, grupos: agruparSemana(programados), materiais, materiaisComMargem: materiaisComMargem(materiais, ctx.margem),
    pedidos: programados.map((p) => ({ ...p, regiao: regiaoDaRota(p.rotaNumero), novo: p.dataEmissao >= ctx.semana.dataDeCorte, temRecebivel: temRecebivel(p) })),
  };
}

const toneladas = (kg) => (kg / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const metrosInteiros = (v) => Math.round(v).toLocaleString("pt-BR");

/** Uma semana calculada pelo agente, a partir dos pedidos (ou partes) de cada dia. */
function semanaCalculada(info, diasComPedidos, avisosDosDias, ctx) {
  const paramsSemana = { ...ctx.semana, capacidadeDaSemana: capacidadeDaSemana(info.dias.length, ctx.capacidade) };
  const programados = [...new Set(diasComPedidos.flatMap((d) => d.pedidos.map((p) => p.parte?.pedido ?? p)))];
  const { resumo, avisos } = resumirSemana(programados, paramsSemana);
  return montarSemanaPronta(info, diasComPedidos.map((d) => montarDia(d.dia, d.pedidos, ctx)), programados, resumo, [
    ...(resumo.bobinaKg > ctx.semana.bobinaKgPorSemana ? [`A semana pede ${toneladas(resumo.bobinaKg)} t de bobina, acima das ${toneladas(ctx.semana.bobinaKgPorSemana)} t de referência: confira o estoque.`] : []),
    ...avisos, ...avisosDosDias,
  ], ctx);
}

/** Dia em que algum setor passa da capacidade (semana gravada à mão, ou pedido que aumentou depois de colocado). */
function acimaDaCapacidade(dias) {
  return dias.flatMap((d) => Object.entries(d.setores)
    .filter(([, u]) => u.m2 > u.capacidade + 0.5)
    .map(([setor, u]) => `${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}: ${NOMES_DOS_SETORES[setor]} com ${metrosInteiros(u.m2)} de ${metrosInteiros(u.capacidade)} m (acima da capacidade).`));
}

/**
 * Programa as semanas em sequência (o que entra numa semana sai da carteira da seguinte). `semanas`:
 * [{ nome, periodo?, inicio, dias: ["AAAA-MM-DD", ...] }]. Devolve as semanas completas (com os pedidos e seus itens).
 */
export function programarSemanas(carteiraInicial, semanas, ctx = contextoDaProgramacao()) {
  let carteira = carteiraInicial;
  const resultado = [];
  for (const info of semanas) {
    const diario = encherDias(ordemDePrioridade(carteira, ctx.semana), info.dias, ctx.capacidade);
    const semana = semanaCalculada(info, diario.dias, diario.avisos, ctx);
    resultado.push(semana);
    const usados = new Set(semana.pedidos.map((p) => p.numero));
    carteira = carteira.filter((p) => !usados.has(p.numero));
  }
  return { semanas: resultado, sobra: carteira };
}

/** O que, mudando, obriga a montar a fila de novo: capacidades, dias sem produção e as proporções da semana. */
const assinaturaDasRegras = (ctx) => JSON.stringify([ctx.capacidade, ctx.feriados, ctx.semana.maximoAntigos, ctx.semana.minimoComRecebivel, ctx.semana.dataDeCorte]);

/**
 * Fila fixa (decisão da GFERRO em 08/12/2026): o pedido que o agente já colocou num dia fica nele; pedido novo entra no
 * primeiro dia com espaço que ainda não foi para o corte, sem tirar ninguém do lugar. Só semana inteiramente vazia (um
 * mês que entrou no horizonte, ou semana devolvida ao automático) é montada do zero.
 *
 * `fila` = { assinatura, itens: { numero: { posicao, dias } } } guardada da vez anterior (null = montar tudo).
 * `reservados` são os pedidos presos em semana gravada: guardam a posição para o dia em que voltarem.
 */
export function programarComFila(carteira, semanas, ctx, { fila = null, hoje, reservados = new Set(), segurar = () => null }) {
  const assinatura = assinaturaDasRegras(ctx);
  const anteriores = fila?.assinatura === assinatura ? fila.itens : null;
  const itens = {};
  for (const n of reservados) if (anteriores?.[n]) itens[n] = { posicao: anteriores[n].posicao, dias: [] };
  let ultima = Math.max(0, ...Object.values(anteriores ?? {}).map((x) => x.posicao));
  const anotar = (numero, dias) => {
    itens[numero] ??= { posicao: ++ultima, dias: [] };
    itens[numero].dias = dias;
  };

  if (!anteriores) {
    const { semanas: calculadas, sobra } = programarSemanas(carteira, semanas, ctx);
    for (const s of calculadas) {
      const doPedido = new Map();
      for (const d of s.dias) for (const p of d.pedidos) doPedido.set(p.numero, [...(doPedido.get(p.numero) ?? []), d.dia]);
      for (const [numero, dias] of doPedido) anotar(numero, dias);
    }
    for (const p of ordemDePrioridade(sobra, ctx.semana)) anotar(p.numero, []);
    return { semanas: calculadas, fila: { assinatura, itens } };
  }

  const semanaDoDia = new Map(semanas.flatMap((s) => s.dias.map((d) => [d, s.inicio])));
  const doDia = new Map([...semanaDoDia.keys()].map((d) => [d, []]));
  const esperando = [];
  for (const p of [...carteira].sort((a, b) => a.numero - b.numero)) {
    const guardado = anteriores[p.numero];
    // Só vale o lugar guardado se os dias ainda são de uma mesma semana a calcular (não gravada nem encerrada).
    const dias = guardado?.dias.every((d) => semanaDoDia.has(d) && semanaDoDia.get(d) === semanaDoDia.get(guardado.dias[0])) ? guardado.dias : [];
    const desde = dias.length ? null : segurar(guardado); // pedido reservado para o agente autônomo (ver agente.mjs)
    itens[p.numero] = { posicao: guardado?.posicao ?? ++ultima, dias, ...(desde ? { desde } : {}), ...(guardado?.avaliado ? { avaliado: true } : {}) };
    if (!ordemDePrioridade([p], ctx.semana).length) continue; // sem serviço (ainda sem cálculo): guarda o lugar, não ocupa
    if (!dias.length) { if (!desde) esperando.push(p); }
    else dias.forEach((d, k) => doDia.get(d).push(dias.length === 1 ? p : dividirPedido(p, k + 1, dias.length)));
  }
  esperando.sort((a, b) => itens[a.numero].posicao - itens[b.numero].posicao);

  const resultado = semanas.map((info) => {
    const dias = info.dias.map((dia) => ({ dia, pedidos: doDia.get(dia), aberto: diaDoCorte(dia, 1, ctx.feriados) > hoje }));
    const avisos = [];
    const entraram = new Set();
    const abertos = dias.filter((d) => d.aberto);
    if (abertos.length && dias.every((d) => !d.pedidos.length)) {
      const diario = encherDias(ordemDePrioridade(esperando, ctx.semana), abertos.map((d) => d.dia), ctx.capacidade);
      avisos.push(...diario.avisos);
      for (const d of diario.dias) {
        for (const x of d.pedidos) {
          const p = x.parte?.pedido ?? x;
          dias.find((y) => y.dia === d.dia).pedidos.push(x);
          anotar(p.numero, entraram.has(p) ? [...itens[p.numero].dias, d.dia] : [d.dia]);
          entraram.add(p);
        }
      }
    } else {
      for (const [p, datas] of encaixar(esperando, dias, ctx.capacidade)) {
        anotar(p.numero, datas);
        entraram.add(p);
      }
    }
    for (let k = esperando.length - 1; k >= 0; k--) if (entraram.has(esperando[k])) esperando.splice(k, 1);
    for (const d of dias) ordenarSequencia(d.pedidos);
    const semana = semanaCalculada(info, dias, avisos, ctx);
    semana.avisos.push(...acimaDaCapacidade(semana.dias));
    return semana;
  });
  return { semanas: resultado, fila: { assinatura, itens } };
}

/** A fila guardada da última vez (null = ainda não há). */
export function lerFila(db) {
  try {
    return JSON.parse(db.prepare("SELECT dados FROM programacao_fila WHERE id = 1").get()?.dados ?? "null");
  } catch {
    return null; // tabela ainda não criada ou linha corrompida: monta de novo
  }
}

/**
 * Uma semana gravada pelo PCP: os dias e a ordem são os do plano (nada é reordenado). O mesmo pedido em mais de um dia
 * vira partes iguais. Pedido que saiu da carteira (entregue, cancelado, baixado) continua, com a cópia gravada, mas
 * não pede mais matéria-prima (bobina, forro, isolante, cola e tinta). O cancelado sai dos dias e vai para `cancelados`.
 */
export function montarSemanaSalva(info, plano, carteiraPorNumero, ctx, cancelados = new Set()) {
  const { dias: planoDosDias, fora: canceladosDaSemana } = separarCancelados(plano, carteiraPorNumero, cancelados);
  plano = { ...plano, dias: planoDosDias };
  const datas = Object.keys(plano.dias).sort();
  const vezes = new Map();
  for (const d of datas) for (const n of plano.dias[d]) vezes.set(n, (vezes.get(n) ?? 0) + 1);
  const bases = new Map([...vezes.keys()].map((n) => {
    const atual = carteiraPorNumero.get(n);
    return [n, atual ?? { ...plano.pedidos[n], foraDaCarteira: true, bobinaKg: 0 }];
  }));
  const vistos = new Map();
  const dias = datas.map((dia) => montarDia(dia, plano.dias[dia].map((n) => {
    const base = bases.get(n);
    if (vezes.get(n) === 1) return base;
    const k = (vistos.get(n) ?? 0) + 1;
    vistos.set(n, k);
    return dividirPedido(base, k, vezes.get(n));
  }), ctx));
  const programados = [...bases.values()];
  const { resumo, avisos } = resumirSemana(programados, { ...ctx.semana, capacidadeDaSemana: capacidadeDaSemana(datas.length, ctx.capacidade), manual: true });
  avisos.push(...acimaDaCapacidade(dias));
  if (resumo.bobinaKg > ctx.semana.bobinaKgPorSemana) avisos.push(`A semana tem ${metrosInteiros(resumo.bobinaKg)} kg de bobina, acima dos ${metrosInteiros(ctx.semana.bobinaKgPorSemana)} kg.`);
  const fora = programados.filter((p) => p.foraDaCarteira);
  if (fora.length) avisos.push(`Saíram da carteira depois de gravados (entregues, cancelados ou baixados): ${fora.map((p) => p.codigo).join(", ")}.`);
  return { ...montarSemanaPronta(info, dias, programados, resumo, avisos, ctx), cancelados: canceladosDaSemana };
}

/** Tira os cancelados dos dias do plano e devolve à parte, com o dia em que cada um estava. */
function separarCancelados(plano, carteiraPorNumero, cancelados) {
  const fora = [];
  const dias = {};
  for (const [dia, lista] of Object.entries(plano.dias).sort()) {
    dias[dia] = lista.filter((n) => !cancelados.has(n));
    for (const n of lista) {
      if (!cancelados.has(n)) continue;
      const p = carteiraPorNumero.get(n) ?? plano.pedidos[n];
      if (p) fora.push({ numero: n, codigo: p.codigo, cliente: p.cliente, cidade: p.cidade, dia, m2: Math.round(telha(p) * 10) / 10, perfil: unicos(p, "perfil"), cor: unicos(p, "cor") });
    }
  }
  return { dias, fora };
}

/** Planos gravados: Map(segunda-feira → { dias, pedidos, salvoEm, salvoPor }). */
export function lerPlanos(db) {
  const planos = new Map();
  for (const l of db.prepare("SELECT inicio, plano, salvo_em, salvo_por FROM programacao_semana ORDER BY inicio").all()) {
    try {
      const { dias, pedidos } = JSON.parse(l.plano);
      planos.set(l.inicio, { dias, pedidos, salvoEm: l.salvo_em, salvoPor: l.salvo_por });
    } catch {
      // linha corrompida: a semana volta a ser calculada
    }
  }
  return planos;
}

const numerosDoPlano = (plano) => new Set(Object.values(plano.dias).flat());
const ultimoDia = (plano) => Object.keys(plano.dias).sort().at(-1) ?? "";
const hojeEmSaoPaulo = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const erroDeEntrada = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });

const semanaValida = (inicio) => /^\d{4}-\d{2}-\d{2}$/.test(String(inicio)) && diaDaSemana(inicio) === 1;

/**
 * Valida a semana que o PCP montou e devolve o plano a gravar. `planos` é o estado que vale para conferir repetição:
 * pedido novo no plano precisa estar na carteira e fora de outra semana gravada que não encerrou. O que já estava
 * nesta semana pode ficar: semana encerrada tem pedidos que depois foram para outra, e ainda dá para tirar um dela.
 */
function montarPlano(planos, carteira, inicio, dias, hoje, cancelados = new Set()) {
  if (!semanaValida(inicio)) throw erroDeEntrada("Semana inválida.");
  const permitidos = new Set([0, 1, 2, 3, 4, 5].map((k) => somarDias(inicio, k)));
  const entradas = Object.entries(dias ?? {});
  if (!entradas.length || !entradas.every(([d, lista]) => permitidos.has(d) && Array.isArray(lista) && lista.length <= 300 && lista.every((n) => Number.isInteger(n) && n > 0))) {
    throw erroDeEntrada("Plano inválido: os dias precisam ser da própria semana.");
  }
  const plano = { dias: Object.fromEntries(entradas.sort().map(([d, lista]) => [d, [...new Set(lista)]])), pedidos: {} };
  const anterior = planos.get(inicio);
  const jaEstavam = anterior ? numerosDoPlano(anterior) : new Set();
  for (const numero of numerosDoPlano(plano)) {
    for (const [outra, p] of planos) {
      if (!jaEstavam.has(numero) && outra !== inicio && ultimoDia(p) >= hoje && numerosDoPlano(p).has(numero)) {
        throw erroDeEntrada(`O pedido ${p.pedidos[numero]?.codigo ?? numero} já está na semana gravada de ${outra.slice(8, 10)}/${outra.slice(5, 7)}: tire de lá primeiro.`);
      }
    }
    const pedido = carteira.get(numero) ?? anterior?.pedidos[numero];
    if (!pedido) throw erroDeEntrada(`O pedido ${numero} não está na carteira liberada.`);
    plano.pedidos[numero] = pedido;
  }
  // A tela não mostra os cancelados, então eles não vêm no plano novo: continuam gravados no dia em que estavam.
  for (const [dia, lista] of Object.entries(anterior?.dias ?? {})) {
    for (const numero of lista) {
      if (!cancelados.has(numero) || !plano.dias[dia] || plano.dias[dia].includes(numero)) continue;
      plano.dias[dia].push(numero);
      plano.pedidos[numero] = anterior.pedidos[numero];
    }
  }
  return plano;
}

const inserirPlano = (escrita, inicio, plano, por) => escrita
  .prepare("INSERT OR REPLACE INTO programacao_semana (inicio, plano, salvo_em, salvo_por) VALUES (?, ?, ?, ?)")
  .run(inicio, JSON.stringify(plano), new Date().toISOString(), String(por).slice(0, 120));

/**
 * Grava a semana que começa em `inicio` como o PCP montou: `dias` = { "AAAA-MM-DD": [numero, ...] } (segunda a sábado
 * dessa semana, na ordem de produção).
 */
export function salvarSemana(db, escrita, { inicio, dias, por = "", hoje = hojeEmSaoPaulo() }) {
  const carteira = new Map(lerCarteira(db).map((p) => [p.numero, p]));
  inserirPlano(escrita, inicio, montarPlano(lerPlanos(db), carteira, inicio, dias, hoje, lerCancelados(db)), por);
}

/**
 * Transfere um pedido para outro dia, na mesma semana ou em outra (inclusive de outro mês). `de` = { inicio, dia? },
 * `para` = { inicio, dia }. As semanas envolvidas partem do que aparece na tela (gravada ou calculada) e ficam
 * gravadas, as duas juntas. Entre semanas o pedido vai inteiro; semana de origem já encerrada não é alterada.
 */
export function transferirPedido(db, escrita, { numero, de, para, por = "", hoje = hojeEmSaoPaulo(), segurar }) {
  if (!Number.isInteger(numero) || !semanaValida(de?.inicio) || !semanaValida(para?.inicio)) throw erroDeEntrada("Transferência inválida.");
  const comoEstaNaTela = (inicio) => {
    const semana = gerarProgramacao(db, { mes: inicio.slice(0, 7), hoje, segurar }).semanas.find((s) => s.inicio === inicio);
    if (!semana) throw erroDeEntrada("Essa semana não está mais na programação: atualize a tela.");
    return Object.fromEntries(semana.dias.map((d) => [d.dia, d.pedidos.map((p) => p.numero)]));
  };
  const mesmaSemana = de.inicio === para.inicio;
  const destino = comoEstaNaTela(para.inicio);
  const origem = mesmaSemana ? destino : comoEstaNaTela(de.inicio);
  const encerrou = (dias) => (Object.keys(dias).sort().at(-1) ?? "") < hoje;
  if (encerrou(destino)) throw erroDeEntrada("Essa semana já encerrou: escolha uma que ainda vai acontecer.");
  if (!Object.values(origem).some((lista) => lista.includes(numero))) throw erroDeEntrada("O pedido não está mais nessa semana: atualize a tela.");

  const tirarDe = mesmaSemana && de.dia ? [de.dia] : Object.keys(origem);
  for (const d of tirarDe) if (origem[d]) origem[d] = origem[d].filter((n) => n !== numero);
  destino[para.dia] = [...(destino[para.dia] ?? []).filter((n) => n !== numero), numero];

  const planos = lerPlanos(db);
  const carteira = new Map(lerCarteira(db).map((p) => [p.numero, p]));
  const gravacoes = [];
  const preparar = (inicio, dias) => {
    const plano = montarPlano(planos, carteira, inicio, dias, hoje, lerCancelados(db));
    planos.set(inicio, plano);
    gravacoes.push([inicio, plano]);
  };
  if (!mesmaSemana && !encerrou(origem)) preparar(de.inicio, origem);
  preparar(para.inicio, destino);

  escrita.exec("BEGIN");
  try {
    for (const [inicio, plano] of gravacoes) inserirPlano(escrita, inicio, plano, por);
    escrita.exec("COMMIT");
  } catch (e) {
    escrita.exec("ROLLBACK");
    throw e;
  }
}

const ETAPAS_ADIANTAVEIS = ["corte", "corteForro", "pintura"];

/** Tudo que cada data mandou cortar e pintar: { corte: { data: [chave] }, corteForro: {...}, pintura: {...} }. */
function lerAdiantados(db) {
  const registrado = { corte: {}, corteForro: {}, pintura: {} };
  for (const l of db.prepare("SELECT dia, etapa, chaves FROM programacao_adiantado").all()) {
    if (registrado[l.etapa]) registrado[l.etapa][l.dia] = JSON.parse(l.chaves);
  }
  return registrado;
}

/**
 * Guarda o plano de corte e pintura e a fila (`registro` vem de gerarProgramacao). No corte, a próxima data é atualizada
 * até chegar o dia; no dia, vale a primeira gravação (a lista que o setor recebeu).
 */
export function registrarAdiantados(escrita, registro) {
  const gravar = (verbo, lista) => {
    const comando = escrita.prepare(`INSERT OR ${verbo} INTO programacao_adiantado (dia, etapa, chaves) VALUES (?, ?, ?)`);
    for (const { dia, etapa, chaves } of lista ?? []) comando.run(dia, etapa, JSON.stringify(chaves));
  };
  gravar("IGNORE", registro?.deHoje);
  gravar("REPLACE", registro?.proximas);
  if (registro?.fila) escrita.prepare("INSERT OR REPLACE INTO programacao_fila (id, dados) VALUES (1, ?)").run(JSON.stringify(registro.fila));
}

/** Do que foi planejado, o que gravar: a data de hoje e a próxima de cada etapa (a lista do dia seguinte já fica guardada na véspera). */
function registroDoPlano(planejado, hoje) {
  const registro = { deHoje: [], proximas: [] };
  for (const etapa of ETAPAS_ADIANTAVEIS) {
    const datas = Object.keys(planejado[etapa]).sort();
    const proxima = datas.find((d) => d > hoje);
    if (planejado[etapa][hoje]?.length) registro.deHoje.push({ dia: hoje, etapa, chaves: planejado[etapa][hoje] });
    if (proxima) registro.proximas.push({ dia: proxima, etapa, chaves: planejado[etapa][proxima] });
  }
  return registro;
}

/**
 * O registro guarda o que foi *mandado* fazer em cada data, não o que foi feito. Pedido levado adiante pela rolagem sem ter
 * entrado em produção não foi cortado: numa data que já passou só vale quem o Apontamento mostrou começado. Sem nenhuma
 * leitura do Apontamento, vale o registro.
 */
function soOQueComecou(db, registrado, hoje) {
  const comecaram = new Set(db.prepare("SELECT numero FROM pedido_iniciado UNION SELECT numero FROM pedido_feito").all().map((l) => l.numero));
  if (!comecaram.size) return registrado;
  return Object.fromEntries(Object.entries(registrado).map(([etapa, datas]) => [etapa, Object.fromEntries(
    Object.entries(datas).map(([data, chaves]) => [data, data < hoje ? chaves.filter((c) => comecaram.has(Number.parseInt(c, 10))) : chaves]),
  )]));
}

/** Aplica o corte e a pintura adiantados nas semanas (em ordem de data) e devolve o que registrar. */
function adiantarNasSemanas(semanas, ctx, hoje, registrado) {
  // Bobina de cada corte: a telha usa a das telhas; a chapa forro usa a bobina própria da cor dela.
  const bobinaDoCorte = (e, etapa) => (etapa === "corte" ? e.bobinaKg : etapa === "corteForro" ? e.bobinaForroKg : 0);
  // Na lista da chapa forro, a cor é a da chapa (a bobina a separar), não a pintura da telha.
  const corDoCorte = (e, etapa) => (etapa === "corteForro" ? e.corForro || e.cor : e.cor);
  const dias = semanas.flatMap((s) => s.dias).sort((a, b) => a.dia.localeCompare(b.dia));
  const plano = adiantarEtapas(dias, ctx.capacidade, { hoje, registrado });
  const metros = (v) => Math.round(v * 10) / 10;
  const usar = (setor, m2, capacidade) => ({ ...setor, m2: metros(m2), ocupacao: capacidade ? Math.round((m2 / capacidade) * 1000) / 10 : 0 });
  dias.forEach((d, i) => {
    d.adiantados = {};
    for (const etapa of ETAPAS_ADIANTAVEIS) {
      const { uso, adiantados } = plano.dias[i][etapa];
      d.setores[etapa] = usar(d.setores[etapa], uso, ctx.capacidade[etapa]);
      d.adiantados[etapa] = adiantados.map((e) => ({
        numero: e.numero, codigo: e.codigo, cliente: e.cliente, perfil: e.perfil, cor: corDoCorte(e, etapa), parte: e.parte, producao: e.producao, m: metros(e.carga[etapa]),
        // a bobina precisa estar disponível no dia deste corte
        bobinaKg: bobinaDoCorte(e, etapa),
      }));
    }
    const linha = (e, setor, producao, adiantado) => ({
      numero: e.numero, codigo: e.codigo, cliente: e.cliente, perfil: e.perfil, cor: corDoCorte(e, setor), parte: e.parte, producao,
      m: metros(e.carga[setor]), bobinaKg: bobinaDoCorte(e, setor), adiantado,
    });
    d.listaDeCorte = Object.fromEntries(["corte", "corteForro"].map((setor) => {
      const { feitosAntes, adiantados } = plano.dias[i][setor];
      const doDia = d.entradas.filter((e) => e.carga[setor] > 0 && !feitosAntes.has(e.chave));
      return [setor, [...doDia.map((e) => linha(e, setor, d.dia, false)), ...adiantados.map((e) => linha(e, setor, e.producao, true))]];
    }));
    d.entradas.forEach((e, k) => {
      d.pedidos[k].cortadoEm = plano.dias[i].corte.feitosAntes.get(e.chave) ?? null;
      d.pedidos[k].forroCortadoEm = plano.dias[i].corteForro.feitosAntes.get(e.chave) ?? null;
      d.pedidos[k].pintadoEm = plano.dias[i].pintura.feitosAntes.get(e.chave) ?? null;
    });
  });
  const cortadoNoDia = new Map(dias.map((d) => [d.corte, d]));
  for (const d of dias) {
    delete d.entradas;
    const seguinte = cortadoNoDia.get(d.dia);
    d.corteNesteDia = seguinte
      ? { para: seguinte.dia, setores: { corte: seguinte.setores.corte, corteForro: seguinte.setores.corteForro }, linhas: seguinte.listaDeCorte }
      : null;
  }
  for (const s of semanas) {
    if (!s.setores) continue;
    for (const setor of ETAPAS_ADIANTAVEIS) {
      s.setores[setor] = usar(s.setores[setor], s.dias.reduce((t, d) => t + d.setores[setor].m2, 0), s.setores[setor].capacidade);
    }
  }
  return registroDoPlano(plano.planejado, hoje);
}

/** Descarta o plano gravado: a semana volta a ser calculada pelo agente. */
export function excluirSemana(escrita, inicio) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(inicio))) throw erroDeEntrada("Semana inválida.");
  escrita.prepare("DELETE FROM programacao_semana WHERE inicio = ?").run(inicio);
}

/**
 * Programação do mês "AAAA-MM". Semana gravada aparece como o PCP deixou (mesmo encerrada); as outras são calculadas
 * pelo agente com o que sobra da carteira (sem os pedidos das semanas gravadas que não encerraram), pela fila fixa (ver
 * programarComFila). Semana encerrada e não gravada não aparece. Semana em andamento (corte começado) não gravada vem
 * marcada. Para um mês futuro, as semanas do mês atual são programadas antes (sem aparecer), para não repetir pedidos.
 */
export function gerarProgramacao(db, { mes, hoje = hojeEmSaoPaulo(), segurar }) {
  const mesAtual = hoje.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) || mes < mesAtual) throw erroDeEntrada("Mês inválido: escolha o mês atual ou um próximo.");
  // Calcula sempre o horizonte todo: o corte de um mês pode adiantar serviço do mês seguinte.
  const horizonte = [mesAtual, proximoMes(mesAtual), proximoMes(proximoMes(mesAtual)), proximoMes(proximoMes(proximoMes(mesAtual)))];
  if (mes > horizonte.at(-1)) throw erroDeEntrada("A programação vai até 3 meses à frente.");
  const { config: regras, alteradoEm, alteradoPor } = lerConfig(db);
  const ctx = contextoDaProgramacao(regras);
  const planos = lerPlanos(db);
  const todasDoPeriodo = horizonte.flatMap((m) => semanasDoMes(m, ctx.feriados).map((s) => ({ ...s, mes: m })));
  const naoEncerrou = (s) => (planos.has(s.inicio) ? ultimoDia(planos.get(s.inicio)) : s.dias.at(-1)) >= hoje;
  const emAndamento = (s) => diaDoCorte(s.dias[0], 1, ctx.feriados) <= hoje; // o corte do 1º dia é no dia útil anterior (sexta)

  const cancelados = lerCancelados(db);
  const carteira = lerCarteira(db).filter((p) => !cancelados.has(p.numero));
  const porNumero = new Map(carteira.map((p) => [p.numero, p]));
  const reservados = new Set([...planos.values()].filter((p) => ultimoDia(p) >= hoje).flatMap((p) => [...numerosDoPlano(p)]));
  // Pedido tem uma data só: o de semana gravada que já encerrou fica nela, mesmo que continue aberto, e não volta para a
  // fila. O PCP ainda pode incluir à mão (lista "disponiveis") se precisar mesmo de uma data nova.
  const encerradas = [...planos].filter(([, p]) => ultimoDia(p) < hoje);
  const jaProgramados = new Set(encerradas.flatMap(([, p]) => [...numerosDoPlano(p)]));
  const aProgramar = carteira.filter((p) => !jaProgramados.has(p.numero));
  const calculaveis = todasDoPeriodo.filter((s) => !planos.has(s.inicio) && naoEncerrou(s));
  const { semanas: calculadas, fila } = programarComFila(aProgramar.filter((p) => !reservados.has(p.numero)), calculaveis, ctx, { fila: lerFila(db), hoje, reservados, segurar });
  const calculadaPorInicio = new Map(calculaveis.map((s, i) => [s.inicio, calculadas[i]]));

  // Sobra do mês pedido: o que não entrou em nenhuma semana até ele.
  const usadosAteOMes = new Set(calculaveis.flatMap((s, i) => (s.mes <= mes ? calculadas[i].pedidos.map((p) => p.numero) : [])));
  const sobra = aProgramar.filter((p) => !reservados.has(p.numero) && !usadosAteOMes.has(p.numero));

  const todas = todasDoPeriodo.filter((s) => planos.has(s.inicio) || naoEncerrou(s)).map((s) => {
    const plano = planos.get(s.inicio);
    if (plano) {
      return { mes: s.mes, ...montarSemanaSalva(s, plano, porNumero, ctx, cancelados), emAndamento: naoEncerrou(s) && emAndamento(s), salva: { em: plano.salvoEm, por: plano.salvoPor } };
    }
    const semana = calculadaPorInicio.get(s.inicio);
    return {
      mes: s.mes,
      ...semana,
      emAndamento: emAndamento(s),
      salva: null,
      avisos: [
        ...(emAndamento(s) ? ["Semana em andamento e ainda não gravada: grave para fixar. Pedido novo só entra nos dias que ainda não foram para o corte."] : []),
        ...semana.avisos,
      ],
    };
  });
  const registro = { ...adiantarNasSemanas(todas, ctx, hoje, soOQueComecou(db, lerAdiantados(db), hoje)), fila };
  const doMes = todas.filter((s) => s.mes === mes).map(({ mes: _mes, ...s }) => s);

  // Onde cada pedido está hoje, para a lista de "incluir pedido".
  const onde = new Map();
  for (const s of doMes) for (const p of s.pedidos) onde.set(p.numero, { inicio: s.inicio, nome: s.nome.split(" (")[0], gravada: Boolean(s.salva) });
  const noMes = new Set(doMes.map((s) => s.inicio));
  for (const [inicio, plano] of planos) {
    if (noMes.has(inicio) || ultimoDia(plano) < hoje) continue; // semana gravada de outro mês também prende o pedido
    for (const n of numerosDoPlano(plano)) onde.set(n, { inicio, nome: `semana de ${inicio.slice(8, 10)}/${inicio.slice(5, 7)}`, gravada: true });
  }
  const comBobina = (lista) => lista.filter((p) => p.bobinaKg > 0);
  return {
    mes,
    registro,
    geradoEm: new Date().toISOString(),
    ultimaSync: db.prepare("SELECT MAX(finalizado_em) AS m FROM sync_run WHERE status = 'ok'").get().m,
    parametros: { ...ctx.semana, capacidadeDiaria: ctx.capacidade, margemDeMaterial: ctx.margem },
    logistica: ctx.logistica,
    regras: { ...regras, alteradoEm, alteradoPor },
    regrasPadrao: CONFIG_PADRAO,
    carteira: {
      pedidos: comBobina(carteira).length,
      bobinaKg: Math.round(comBobina(carteira).reduce((t, p) => t + p.bobinaKg, 0)),
      novos: comBobina(carteira).filter((p) => p.dataEmissao >= ctx.semana.dataDeCorte).length,
      sobraPedidos: comBobina(sobra).length,
      sobraBobinaKg: Math.round(comBobina(sobra).reduce((t, p) => t + p.bobinaKg, 0)),
    },
    // Para onde dá para transferir um pedido: todas as semanas que ainda não encerraram, até 3 meses à frente.
    destinos: horizonte
      .flatMap((m) => semanasDoMes(m, ctx.feriados))
      .map((s) => {
        const plano = planos.get(s.inicio);
        return { inicio: s.inicio, nome: s.nome, periodo: s.periodo, gravada: Boolean(plano), dias: plano ? [...new Set([...s.dias, ...Object.keys(plano.dias)])].sort() : s.dias };
      })
      .filter((s) => s.dias.at(-1) >= hoje),
    semanasOcultas: semanasDoMes(mes, ctx.feriados).filter((s) => !planos.has(s.inicio) && !naoEncerrou(s)).map((s) => `${s.nome} (${s.periodo})`),
    // Carteira para incluir à mão: o que consome bobina ou tem serviço, com a semana em que está (se estiver).
    disponiveis: carteira
      .filter((p) => p.itens.length)
      .sort((a, b) => (a.prazo ?? "9999").localeCompare(b.prazo ?? "9999") || a.numero - b.numero)
      .map((p) => ({
        numero: p.numero, codigo: p.codigo, cliente: p.cliente, cidade: p.cidade, rotaNumero: p.rotaNumero, prazo: p.prazo, bobinaKg: p.bobinaKg,
        m2: Math.round(telha(p) * 10) / 10, perfil: unicos(p, "perfil"), cor: unicos(p, "cor"), aReceber: Math.max(0, p.aReceber), onde: onde.get(p.numero) ?? null,
      })),
    // Para a tela: sem os itens (o material já vem somado) e sem o valor total do pedido.
    semanas: doMes.map((s) => ({
      ...s,
      pedidos: s.pedidos.map((p) => ({
        numero: p.numero, codigo: p.codigo, cliente: p.cliente, cidade: p.cidade, rotaNumero: p.rotaNumero, rota: p.rota, regiao: p.regiao, prazo: p.prazo, dataEmissao: p.dataEmissao,
        bobinaKg: p.bobinaKg, m2: Math.round(telha(p) * 10) / 10, perfil: unicos(p, "perfil"), cor: unicos(p, "cor"), novo: p.novo, temRecebivel: p.temRecebivel, aReceber: Math.max(0, p.aReceber), consumo: consumoDoPedido(p),
      })),
    })),
  };
}

function proximoMes(m) {
  const [a, mm] = m.split("-").map(Number);
  return mm === 12 ? `${a + 1}-01` : `${a}-${String(mm + 1).padStart(2, "0")}`;
}
