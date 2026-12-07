// Programação de produção (proposta, nada é gravado): lê a carteira do banco local, monta as semanas do mês com as
// regras de conhecimento/11-programacao-semanal.md, divide cada semana nos dias pela capacidade dos setores e estima
// as cargas de entrega. Usado pela rota /api/programacao (tela da intranet) e pelo scripts/simular-programacao.mjs.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.mjs";
import { rotaDaCidade } from "./rotas.mjs";
import { distribuirNosDias, encaixarNaFolga, estimarRota, MARGEM_DE_MATERIAL, PARAMETROS_LOGISTICA } from "./programacao-diaria.mjs";
import {
  agruparSemana, CAPACIDADE_DIARIA, capacidadeDaSemana, materiaisComMargem, materiaisDaSemana, montarSemana, nomeDaCor, perfilDoProduto,
  regiaoDaRota, resumirSemana, PARAMETROS_SEMANA,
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
export function semanasDoMes(mes) {
  const [ano, m] = mes.split("-").map(Number);
  const feriados = new Set([...feriadosDoAno(ano), ...feriadosDoAno(ano + 1)]);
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

const feriadosPerto = (dataIso) => {
  const ano = Number(dataIso.slice(0, 4));
  return new Set([...feriadosDoAno(ano - 1), ...feriadosDoAno(ano), ...feriadosDoAno(ano + 1)]);
};

/**
 * Dia do corte da produção de `dataIso`: o corte é adiantado em 1 dia útil de corte (segunda a sábado, sem feriado).
 * Produção de segunda → corte no sábado; de terça → segunda; depois de feriado, volta mais um dia.
 */
export function diaDoCorte(dataIso, diasAntes = 1) {
  const feriados = feriadosPerto(dataIso);
  let d = dataIso;
  for (let n = 0; n < diasAntes; n++) {
    do d = somarDias(d, -1); while (diaDaSemana(d) === 0 || feriados.has(d));
  }
  return d;
}

/** Próximo dia útil (carregamento da produção de um dia). */
function proximoDiaUtil(dataIso) {
  const ano = Number(dataIso.slice(0, 4));
  const feriados = new Set([...feriadosDoAno(ano), ...feriadosDoAno(ano + 1)]);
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

/** Uma carga (viagem) por rota: a região junta rotas de direções diferentes, a rota não. */
function cargas(pedidosDoDia) {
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
      ...estimarRota([...porCidade.values()], PARAMETROS_LOGISTICA),
    };
  });
}

/**
 * Programa as semanas em sequência (o que entra numa semana sai da carteira da seguinte). `semanas`:
 * [{ nome, periodo?, inicio, dias: ["AAAA-MM-DD", ...] }]. Devolve as semanas completas (com os pedidos e seus itens).
 */
export function programarSemanas(carteiraInicial, semanas) {
  let carteira = carteiraInicial;
  const resultado = [];
  for (const { nome, periodo, inicio, dias: diasDaSemana } of semanas) {
    const paramsSemana = { ...PARAMETROS_SEMANA, capacidadeDaSemana: capacidadeDaSemana(diasDaSemana.length) };
    const semana = montarSemana(carteira, paramsSemana);
    const diario = distribuirNosDias(semana.pedidos, diasDaSemana, CAPACIDADE_DIARIA);
    const foraDosDias = new Set(diario.naoCouberam);
    const programados = semana.pedidos.filter((p) => !foraDosDias.has(p));
    // Folga que sobrou nos dias: encaixa os próximos da fila (novos primeiro), dentro das 30 t, sem baixar de 70% com
    // recebível (abaixo disso, só entra quem tem recebível).
    const temRecebivel = (p) => p.aReceber > PARAMETROS_SEMANA.recebivelMinimo;
    let kgSemana = programados.reduce((t, p) => t + p.bobinaKg, 0);
    const reserva = [...semana.sobra.novos, ...semana.sobra.antigos].filter((p) => !foraDosDias.has(p));
    const encaixados = encaixarNaFolga(diario, reserva, {
      podeEntrar: (p) => kgSemana + p.bobinaKg <= PARAMETROS_SEMANA.bobinaKgPorSemana &&
        (temRecebivel(p) || programados.filter(temRecebivel).length / (programados.length + 1) >= PARAMETROS_SEMANA.minimoComRecebivel - 1e-9),
      preferir: (p) => temRecebivel(p) && programados.filter(temRecebivel).length / Math.max(1, programados.length) < PARAMETROS_SEMANA.minimoComRecebivel,
      aoEncaixar: (p) => {
        programados.push(p);
        kgSemana += p.bobinaKg;
      },
    });
    const { resumo, avisos } = resumirSemana(programados, paramsSemana);
    const dias = diario.dias.map((d) => {
      const materiais = materiaisDaSemana(d.pedidos);
      return {
        corte: diaDoCorte(d.dia), dia: d.dia, carrega: proximoDiaUtil(d.dia), bobinaKg: d.bobinaKg, m2: Math.round(d.pedidos.reduce((t, p) => t + telha(p), 0)), regioes: d.regioes, setores: d.setores,
        materiais, materiaisComMargem: materiaisComMargem(materiais, MARGEM_DE_MATERIAL),
        pedidos: d.pedidos.map((p) => ({
          codigo: p.codigo, cliente: p.cliente, cidade: p.cidade, rotaNumero: p.rotaNumero, regiao: regiaoDaRota(p.rotaNumero), prazo: p.prazo, bobinaKg: p.bobinaKg, m2: telha(p),
          perfil: unicos(p, "perfil"), cor: unicos(p, "cor"), novo: p.dataEmissao >= PARAMETROS_SEMANA.dataDeCorte, temRecebivel: temRecebivel(p),
          parte: p.parte ? { numero: p.parte.numero, de: p.parte.de } : null,
        })),
        // Pedido dividido em dias carrega parte a parte (o inteiro não caberia na logística de um dia).
        cargas: cargas(d.pedidos),
      };
    });
    const materiais = materiaisDaSemana(programados);
    resultado.push({
      nome: periodo ? `${nome} (${periodo})` : nome, inicio, capacidadeDiaria: CAPACIDADE_DIARIA, margemDeMaterial: MARGEM_DE_MATERIAL, dias, ...resumo,
      avisos: [...avisos, ...semana.avisos.filter((a) => a.includes("passa de 30 t")), ...diario.avisos,
        ...(encaixados.length ? [`${encaixados.length} pedido(s) da fila encaixados na folga dos dias: ${encaixados.map((p) => p.codigo).join(", ")}.`] : [])],
      grupos: agruparSemana(programados), materiais, materiaisComMargem: materiaisComMargem(materiais, MARGEM_DE_MATERIAL),
      pedidos: programados.map((p) => ({ ...p, regiao: regiaoDaRota(p.rotaNumero), novo: p.dataEmissao >= PARAMETROS_SEMANA.dataDeCorte, temRecebivel: temRecebivel(p) })),
    });
    const usados = new Set(programados.map((p) => p.numero));
    carteira = carteira.filter((p) => !usados.has(p.numero));
  }
  return { semanas: resultado, sobra: carteira };
}

/**
 * Programação proposta para o mês "AAAA-MM". Semanas já encerradas não são mostradas. A semana em andamento (corte já
 * começado) aparece marcada: nada é gravado, então ela é recalculada com a carteira de agora e pode não bater com o que
 * já foi cortado. Para um mês futuro, as semanas que faltam do mês atual são programadas antes (sem aparecer), para não
 * repetir pedidos.
 */
export function gerarProgramacao(db, { mes, hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) }) {
  const mesAtual = hoje.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) || mes < mesAtual) throw Object.assign(new Error("Mês inválido: escolha o mês atual ou um próximo."), { status: 400 });
  const mesesAte = [];
  for (let m = mesAtual; m <= mes; m = proximoMes(m)) mesesAte.push(m);
  if (mesesAte.length > 3) throw Object.assign(new Error("A programação vai até 2 meses à frente."), { status: 400 });
  const naoEncerrou = (s) => s.dias.at(-1) >= hoje;
  const emAndamento = (s) => diaDoCorte(s.dias[0]) <= hoje; // o corte do 1º dia é no sábado anterior
  const futuras = mesesAte.flatMap((m) => semanasDoMes(m).map((s) => ({ ...s, mes: m }))).filter(naoEncerrou);
  const carteira = lerCarteira(db);
  const { semanas, sobra } = programarSemanas(carteira, futuras);
  const doMes = semanas
    .map((s, i) => (emAndamento(futuras[i])
      ? { ...s, emAndamento: true, avisos: ["Semana em andamento: recalculada com a carteira de agora (nada é gravado), pode não bater com o que já foi cortado.", ...s.avisos] }
      : { ...s, emAndamento: false }))
    .filter((_, i) => futuras[i].mes === mes);
  const comBobina = (lista) => lista.filter((p) => p.bobinaKg > 0);
  return {
    mes,
    geradoEm: new Date().toISOString(),
    ultimaSync: db.prepare("SELECT MAX(finalizado_em) AS m FROM sync_run WHERE status = 'ok'").get().m,
    parametros: { ...PARAMETROS_SEMANA, capacidadeDiaria: CAPACIDADE_DIARIA, margemDeMaterial: MARGEM_DE_MATERIAL },
    logistica: PARAMETROS_LOGISTICA,
    carteira: {
      pedidos: comBobina(carteira).length,
      bobinaKg: Math.round(comBobina(carteira).reduce((t, p) => t + p.bobinaKg, 0)),
      novos: comBobina(carteira).filter((p) => p.dataEmissao >= PARAMETROS_SEMANA.dataDeCorte).length,
      sobraPedidos: comBobina(sobra).length,
      sobraBobinaKg: Math.round(comBobina(sobra).reduce((t, p) => t + p.bobinaKg, 0)),
    },
    semanasOcultas: semanasDoMes(mes).filter((s) => !naoEncerrou(s)).map((s) => `${s.nome} (${s.periodo})`),
    // Para a tela: sem os itens (o material já vem somado) e sem o valor total do pedido.
    semanas: doMes.map((s) => ({
      ...s,
      pedidos: s.pedidos.map((p) => ({
        codigo: p.codigo, cliente: p.cliente, cidade: p.cidade, rotaNumero: p.rotaNumero, rota: p.rota, regiao: p.regiao, prazo: p.prazo, dataEmissao: p.dataEmissao,
        bobinaKg: p.bobinaKg, m2: Math.round(telha(p) * 10) / 10, perfil: unicos(p, "perfil"), cor: unicos(p, "cor"), novo: p.novo, temRecebivel: p.temRecebivel, aReceber: Math.max(0, p.aReceber),
      })),
    })),
  };
}

function proximoMes(m) {
  const [a, mm] = m.split("-").map(Number);
  return mm === 12 ? `${a + 1}-01` : `${a}-${String(mm + 1).padStart(2, "0")}`;
}
