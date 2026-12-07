// Programação de produção: lê a carteira do banco local, monta as semanas do mês com as regras de
// conhecimento/11-programacao-semanal.md (alteráveis na tela), divide cada semana nos dias pela capacidade dos setores e
// estima as cargas de entrega. A semana que o PCP editar ou gravar fica na tabela programacao_semana e deixa de ser
// recalculada. Usado pela rota /api/programacao (tela da intranet) e pelo scripts/simular-programacao.mjs.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.mjs";
import { rotaDaCidade } from "./rotas.mjs";
import { CONFIG_PADRAO, lerConfig } from "./programacao-config.mjs";
import { dividirPedido, distribuirNosDias, encaixarNaFolga, estimarRota, PARAMETROS_LOGISTICA } from "./programacao-diaria.mjs";
import {
  agruparSemana, capacidadeDaSemana, materiaisComMargem, materiaisDaSemana, montarSemana, nomeDaCor, NOMES_DOS_SETORES, perfilDoProduto,
  regiaoDaRota, resumirSemana, usoDosSetores, PARAMETROS_SEMANA,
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

/**
 * Dia do corte da produção de `dataIso`: o corte é adiantado em 1 dia útil de corte (segunda a sábado, sem feriado).
 * Produção de segunda → corte no sábado; de terça → segunda; depois de feriado, volta mais um dia.
 */
export function diaDoCorte(dataIso, diasAntes = 1, extras) {
  const feriados = feriadosPerto(dataIso, extras);
  let d = dataIso;
  for (let n = 0; n < diasAntes; n++) {
    do d = somarDias(d, -1); while (diaDaSemana(d) === 0 || feriados.has(d));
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
  const itensPorPedido = new Map();
  for (const i of itens) {
    if (!itensPorPedido.has(i.pedido_id)) itensPorPedido.set(i.pedido_id, []);
    itensPorPedido.get(i.pedido_id).push({
      perfil: perfilDoProduto(i.descricao),
      cor: i.cores ? i.cores.split(" + ").map(nomeDaCor).join(" + ") : "Sem pintura",
      bobinaKg: i.bobina_kg ?? 0,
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
    return {
      numero: p.numero, codigo: p.codigo, cliente: p.cliente ?? "", cidade: [p.municipio, p.uf].filter(Boolean).join("/"), municipio: p.municipio ?? "", uf: p.uf ?? "",
      dataEmissao: p.data_emissao, prazo: p.prazo ?? null, valorTotal: p.valor_total, recebido: p.recebido,
      aReceber: Math.round((p.valor_total - p.recebido) * 100) / 100,
      bobinaKg: p.bobina_kg, rotaNumero: rota?.numero ?? null, rota: rota?.nome ?? "Sem rota", itens: itensPorPedido.get(p.id) ?? [],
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

/**
 * Programa as semanas em sequência (o que entra numa semana sai da carteira da seguinte). `semanas`:
 * [{ nome, periodo?, inicio, dias: ["AAAA-MM-DD", ...] }]. Devolve as semanas completas (com os pedidos e seus itens).
 */
export function programarSemanas(carteiraInicial, semanas, ctx = contextoDaProgramacao()) {
  let carteira = carteiraInicial;
  const resultado = [];
  for (const info of semanas) {
    const paramsSemana = { ...ctx.semana, capacidadeDaSemana: capacidadeDaSemana(info.dias.length, ctx.capacidade) };
    const semana = montarSemana(carteira, paramsSemana);
    const diario = distribuirNosDias(semana.pedidos, info.dias, ctx.capacidade);
    const foraDosDias = new Set(diario.naoCouberam);
    const programados = semana.pedidos.filter((p) => !foraDosDias.has(p));
    // Folga que sobrou nos dias: encaixa os próximos da fila (novos primeiro), dentro da bobina da semana, sem baixar do
    // mínimo com recebível (abaixo disso, só entra quem tem recebível).
    const temRecebivel = (p) => p.aReceber > ctx.semana.recebivelMinimo;
    let kgSemana = programados.reduce((t, p) => t + p.bobinaKg, 0);
    const reserva = [...semana.sobra.novos, ...semana.sobra.antigos].filter((p) => !foraDosDias.has(p));
    const encaixados = encaixarNaFolga(diario, reserva, {
      podeEntrar: (p) => kgSemana + p.bobinaKg <= ctx.semana.bobinaKgPorSemana &&
        (temRecebivel(p) || programados.filter(temRecebivel).length / (programados.length + 1) >= ctx.semana.minimoComRecebivel - 1e-9),
      preferir: (p) => temRecebivel(p) && programados.filter(temRecebivel).length / Math.max(1, programados.length) < ctx.semana.minimoComRecebivel,
      aoEncaixar: (p) => {
        programados.push(p);
        kgSemana += p.bobinaKg;
      },
    });
    const { resumo, avisos } = resumirSemana(programados, paramsSemana);
    resultado.push(montarSemanaPronta(info, diario.dias.map((d) => montarDia(d.dia, d.pedidos, ctx)), programados, resumo, [
      ...avisos, ...semana.avisos.filter((a) => a.includes("sozinho passa de")), ...diario.avisos,
      ...(encaixados.length ? [`${encaixados.length} pedido(s) da fila encaixados na folga dos dias: ${encaixados.map((p) => p.codigo).join(", ")}.`] : []),
    ], ctx));
    const usados = new Set(programados.map((p) => p.numero));
    carteira = carteira.filter((p) => !usados.has(p.numero));
  }
  return { semanas: resultado, sobra: carteira };
}

/**
 * Uma semana gravada pelo PCP: os dias e a ordem são os do plano (nada é reordenado). O mesmo pedido em mais de um dia
 * vira partes iguais. Pedido que saiu da carteira (entregue, cancelado, baixado) continua, com a cópia gravada.
 */
export function montarSemanaSalva(info, plano, carteiraPorNumero, ctx) {
  const datas = Object.keys(plano.dias).sort();
  const vezes = new Map();
  for (const d of datas) for (const n of plano.dias[d]) vezes.set(n, (vezes.get(n) ?? 0) + 1);
  const bases = new Map([...vezes.keys()].map((n) => {
    const atual = carteiraPorNumero.get(n);
    return [n, atual ?? { ...plano.pedidos[n], foraDaCarteira: true }];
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
  const br = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const metros = (v) => Math.round(v).toLocaleString("pt-BR");
  for (const d of dias) {
    for (const [setor, u] of Object.entries(d.setores)) {
      if (u.m2 > u.capacidade + 0.5) avisos.push(`${br(d.dia)}: ${NOMES_DOS_SETORES[setor]} com ${metros(u.m2)} de ${metros(u.capacidade)} m (acima da capacidade).`);
    }
  }
  if (resumo.bobinaKg > ctx.semana.bobinaKgPorSemana) avisos.push(`A semana tem ${metros(resumo.bobinaKg)} kg de bobina, acima dos ${metros(ctx.semana.bobinaKgPorSemana)} kg.`);
  const fora = programados.filter((p) => p.foraDaCarteira);
  if (fora.length) avisos.push(`Saíram da carteira depois de gravados (entregues, cancelados ou baixados): ${fora.map((p) => p.codigo).join(", ")}.`);
  return montarSemanaPronta(info, dias, programados, resumo, avisos, ctx);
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
 * pedido novo no plano precisa estar na carteira e fora de outra semana gravada que não encerrou.
 */
function montarPlano(planos, carteira, inicio, dias, hoje) {
  if (!semanaValida(inicio)) throw erroDeEntrada("Semana inválida.");
  const permitidos = new Set([0, 1, 2, 3, 4, 5].map((k) => somarDias(inicio, k)));
  const entradas = Object.entries(dias ?? {});
  if (!entradas.length || !entradas.every(([d, lista]) => permitidos.has(d) && Array.isArray(lista) && lista.length <= 300 && lista.every((n) => Number.isInteger(n) && n > 0))) {
    throw erroDeEntrada("Plano inválido: os dias precisam ser da própria semana.");
  }
  const plano = { dias: Object.fromEntries(entradas.sort().map(([d, lista]) => [d, [...new Set(lista)]])), pedidos: {} };
  const anterior = planos.get(inicio);
  for (const numero of numerosDoPlano(plano)) {
    for (const [outra, p] of planos) {
      if (outra !== inicio && ultimoDia(p) >= hoje && numerosDoPlano(p).has(numero)) {
        throw erroDeEntrada(`O pedido ${p.pedidos[numero]?.codigo ?? numero} já está na semana gravada de ${outra.slice(8, 10)}/${outra.slice(5, 7)}: tire de lá primeiro.`);
      }
    }
    const pedido = carteira.get(numero) ?? anterior?.pedidos[numero];
    if (!pedido) throw erroDeEntrada(`O pedido ${numero} não está na carteira liberada.`);
    plano.pedidos[numero] = pedido;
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
  inserirPlano(escrita, inicio, montarPlano(lerPlanos(db), carteira, inicio, dias, hoje), por);
}

/**
 * Transfere um pedido para outro dia, na mesma semana ou em outra (inclusive de outro mês). `de` = { inicio, dia? },
 * `para` = { inicio, dia }. As semanas envolvidas partem do que aparece na tela (gravada ou calculada) e ficam
 * gravadas, as duas juntas. Entre semanas o pedido vai inteiro; semana de origem já encerrada não é alterada.
 */
export function transferirPedido(db, escrita, { numero, de, para, por = "", hoje = hojeEmSaoPaulo() }) {
  if (!Number.isInteger(numero) || !semanaValida(de?.inicio) || !semanaValida(para?.inicio)) throw erroDeEntrada("Transferência inválida.");
  const comoEstaNaTela = (inicio) => {
    const semana = gerarProgramacao(db, { mes: inicio.slice(0, 7), hoje }).semanas.find((s) => s.inicio === inicio);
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
    const plano = montarPlano(planos, carteira, inicio, dias, hoje);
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

/** Descarta o plano gravado: a semana volta a ser calculada pelo agente. */
export function excluirSemana(escrita, inicio) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(inicio))) throw erroDeEntrada("Semana inválida.");
  escrita.prepare("DELETE FROM programacao_semana WHERE inicio = ?").run(inicio);
}

/**
 * Programação do mês "AAAA-MM". Semana gravada aparece como o PCP deixou (mesmo encerrada); as outras são calculadas
 * pelo agente com o que sobra da carteira (sem os pedidos das semanas gravadas que não encerraram). Semana encerrada e
 * não gravada não aparece. Semana em andamento (corte começado) não gravada é recalculada e vem marcada. Para um mês
 * futuro, as semanas do mês atual são programadas antes (sem aparecer), para não repetir pedidos.
 */
export function gerarProgramacao(db, { mes, hoje = hojeEmSaoPaulo() }) {
  const mesAtual = hoje.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) || mes < mesAtual) throw erroDeEntrada("Mês inválido: escolha o mês atual ou um próximo.");
  const mesesAte = [];
  for (let m = mesAtual; m <= mes; m = proximoMes(m)) mesesAte.push(m);
  if (mesesAte.length > 3) throw erroDeEntrada("A programação vai até 2 meses à frente.");
  const { config: regras, alteradoEm, alteradoPor } = lerConfig(db);
  const ctx = contextoDaProgramacao(regras);
  const planos = lerPlanos(db);
  const todasDoPeriodo = mesesAte.flatMap((m) => semanasDoMes(m, ctx.feriados).map((s) => ({ ...s, mes: m })));
  const naoEncerrou = (s) => (planos.has(s.inicio) ? ultimoDia(planos.get(s.inicio)) : s.dias.at(-1)) >= hoje;
  const emAndamento = (s) => diaDoCorte(s.dias[0], 1, ctx.feriados) <= hoje; // o corte do 1º dia é no sábado anterior

  const carteira = lerCarteira(db);
  const porNumero = new Map(carteira.map((p) => [p.numero, p]));
  const reservados = new Set([...planos.values()].filter((p) => ultimoDia(p) >= hoje).flatMap((p) => [...numerosDoPlano(p)]));
  const calculaveis = todasDoPeriodo.filter((s) => !planos.has(s.inicio) && naoEncerrou(s));
  const { semanas: calculadas, sobra } = programarSemanas(carteira.filter((p) => !reservados.has(p.numero)), calculaveis, ctx);
  const calculadaPorInicio = new Map(calculaveis.map((s, i) => [s.inicio, calculadas[i]]));

  // Pedidos de semana gravada que já encerrou e continuam abertos voltam para a fila: avisa quem reaparecer.
  const encerradas = [...planos].filter(([, p]) => ultimoDia(p) < hoje);
  const jaEstavam = (s) => s.pedidos.filter((p) => encerradas.some(([, plano]) => numerosDoPlano(plano).has(p.numero))).map((p) => p.codigo);

  const doMes = todasDoPeriodo.filter((s) => s.mes === mes && (planos.has(s.inicio) || naoEncerrou(s))).map((s) => {
    const plano = planos.get(s.inicio);
    if (plano) {
      return { ...montarSemanaSalva(s, plano, porNumero, ctx), emAndamento: naoEncerrou(s) && emAndamento(s), salva: { em: plano.salvoEm, por: plano.salvoPor } };
    }
    const semana = calculadaPorInicio.get(s.inicio);
    const repetidos = jaEstavam(semana);
    return {
      ...semana,
      emAndamento: emAndamento(s),
      salva: null,
      avisos: [
        ...(emAndamento(s) ? ["Semana em andamento e ainda não gravada: foi recalculada com a carteira de agora e pode não bater com o que já foi cortado. Confira e grave."] : []),
        ...(repetidos.length ? [`Já estavam numa semana gravada que encerrou e continuam abertos: ${repetidos.join(", ")}.`] : []),
        ...semana.avisos,
      ],
    };
  });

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
    // Para onde dá para transferir um pedido: todas as semanas que ainda não encerraram, até 2 meses à frente.
    destinos: [mesAtual, proximoMes(mesAtual), proximoMes(proximoMes(mesAtual))]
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
        bobinaKg: p.bobinaKg, m2: Math.round(telha(p) * 10) / 10, perfil: unicos(p, "perfil"), cor: unicos(p, "cor"), novo: p.novo, temRecebivel: p.temRecebivel, aReceber: Math.max(0, p.aReceber),
      })),
    })),
  };
}

function proximoMes(m) {
  const [a, mm] = m.split("-").map(Number);
  return mm === 12 ? `${a + 1}-01` : `${a}-${String(mm + 1).padStart(2, "0")}`;
}
