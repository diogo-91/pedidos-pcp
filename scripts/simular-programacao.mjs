// Simula a programação semanal (regras de conhecimento/11-programacao-semanal.md) sobre a carteira do banco local.
// Somente leitura do banco. Gera um JSON com as semanas seguidas (a carteira que sobra de uma vai para a próxima).
//
//   node --no-warnings scripts/simular-programacao.mjs saida.json "Semana 2|2026-12-07" "Semana 3|2026-12-14" ...
import { readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { config } from "../src/config.mjs";
import { rotaDaCidade } from "../src/rotas.mjs";
import { distribuirNosDias, estimarRota, PARAMETROS_LOGISTICA } from "../src/programacao-diaria.mjs";
import { agruparSemana, materiaisDaSemana, montarSemana, nomeDaCor, perfilDoProduto, regiaoDaRota, PARAMETROS_SEMANA } from "../src/programacao-semanal.mjs";

const [saida, ...semanas] = process.argv.slice(2);
const db = new DatabaseSync(config.arquivoBanco, { readOnly: true });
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

let carteira = pedidos.map((p) => {
  const rota = rotaDaCidade(p.municipio, p.uf);
  return {
    numero: p.numero, codigo: p.codigo, cliente: p.cliente ?? "", cidade: [p.municipio, p.uf].filter(Boolean).join("/"), municipio: p.municipio ?? "", uf: p.uf ?? "",
    dataEmissao: p.data_emissao, prazo: p.prazo ?? null, valorTotal: p.valor_total, recebido: p.recebido,
    aReceber: Math.round((p.valor_total - p.recebido) * 100) / 100,
    bobinaKg: p.bobina_kg, rotaNumero: rota?.numero ?? null, rota: rota?.nome ?? "Sem rota", itens: itensPorPedido.get(p.id) ?? [],
  };
});

const ultimaSync = db.prepare("SELECT MAX(finalizado_em) AS m FROM sync_run WHERE status = 'ok'").get().m;
const totalCarteira = {
  pedidos: carteira.length,
  comBobina: carteira.filter((p) => p.bobinaKg > 0).length,
  novos: carteira.filter((p) => p.bobinaKg > 0 && p.dataEmissao >= PARAMETROS_SEMANA.dataDeCorte).length,
  bobinaKg: Math.round(carteira.reduce((t, p) => t + p.bobinaKg, 0)),
};
const COORDENADAS = JSON.parse(readFileSync(process.env.MUNICIPIOS ?? "C:/Users/Admin/Documents/GFERRO INTRANET/src/data/mapa/municipios.json", "utf8"));
const chaveMunicipio = (cidade, uf) => `${String(uf ?? "").toUpperCase()}|${String(cidade ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim()}`;
const FERIADOS = new Set(["2026-12-25", "2027-01-01"]);
const proximoDiaUtil = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1); while ([0, 6].includes(d.getUTCDay()) || FERIADOS.has(d.toISOString().slice(0, 10)));
  return d.toISOString().slice(0, 10);
};
const telha = (p) => p.itens.reduce((t, i) => t + (i.bobinaKg > 0 ? i.metros : 0), 0);

function cargas(pedidosDoDia) {
  // Uma carga (viagem) por rota: a região junta rotas de direções diferentes, a rota não.
  const porRota = new Map();
  for (const p of pedidosDoDia) {
    const r = p.rotaNumero ?? "sem";
    if (!porRota.has(r)) porRota.set(r, []);
    porRota.get(r).push(p);
  }
  return [...porRota].sort((a, b) => (a[0] === "sem" ? 99 : a[0]) - (b[0] === "sem" ? 99 : b[0])).map(([numero, lista]) => {
    const regiao = regiaoDaRota(lista[0].rotaNumero);
    const nomeRota = numero === "sem" ? "Sem rota cadastrada" : lista[0].rota;
    const porCidade = new Map();
    for (const p of lista) {
      const chave = chaveMunicipio(p.municipio, p.uf);
      if (!porCidade.has(chave)) {
        const c = COORDENADAS[chave];
        porCidade.set(chave, { cidade: p.cidade || "Cidade não informada", lat: c?.[0] ?? null, lng: c?.[1] ?? null, entregas: 0, kg: 0, m2: 0, pedidos: [] });
      }
      const parada = porCidade.get(chave);
      parada.entregas += 1;
      parada.kg += p.bobinaKg;
      parada.m2 += telha(p);
      parada.pedidos.push(p.codigo);
    }
    const rota = estimarRota([...porCidade.values()], PARAMETROS_LOGISTICA);
    return {
      regiao, rota: nomeRota, rotaNumero: numero === "sem" ? null : numero, pedidos: lista.length,
      kg: Math.round(lista.reduce((t, p) => t + p.bobinaKg, 0)), m2: Math.round(lista.reduce((t, p) => t + telha(p), 0)),
      ...rota,
    };
  });
}

const resultado = [];
for (const s of semanas) {
  const [nome, inicio, diasTexto] = s.split("|");
  const semana = montarSemana(carteira, PARAMETROS_SEMANA);
  const diario = distribuirNosDias(semana.pedidos, diasTexto.split(","), PARAMETROS_SEMANA.bobinaKgPorSemana, PARAMETROS_LOGISTICA);
  const dias = diario.dias.map((d) => ({
    dia: d.dia, carrega: proximoDiaUtil(d.dia), bobinaKg: d.bobinaKg, m2: Math.round(d.pedidos.reduce((t, p) => t + telha(p), 0)), regioes: d.regioes,
    pedidos: d.pedidos.map((p) => ({ codigo: p.codigo, cliente: p.cliente, cidade: p.cidade, rotaNumero: p.rotaNumero, regiao: regiaoDaRota(p.rotaNumero), prazo: p.prazo, bobinaKg: p.bobinaKg, m2: telha(p),
      perfil: [...new Set(p.itens.filter((i) => i.bobinaKg > 0).map((i) => i.perfil))].join(" / "), cor: [...new Set(p.itens.filter((i) => i.bobinaKg > 0).map((i) => i.cor))].join(" / "), novo: p.dataEmissao >= PARAMETROS_SEMANA.dataDeCorte })),
    cargas: cargas(d.pedidos),
  }));
  resultado.push({ nome, inicio, metaDiaria: diario.meta, dias, ...semana.resumo, avisos: semana.avisos, grupos: agruparSemana(semana.pedidos), materiais: materiaisDaSemana(semana.pedidos),
    pedidos: semana.pedidos.map((p) => ({ ...p, regiao: regiaoDaRota(p.rotaNumero), novo: p.dataEmissao >= PARAMETROS_SEMANA.dataDeCorte, temRecebivel: p.aReceber > PARAMETROS_SEMANA.recebivelMinimo })) });
  const usados = new Set(semana.pedidos.map((p) => p.numero));
  carteira = carteira.filter((p) => !usados.has(p.numero));
}
writeFileSync(saida, JSON.stringify({ geradoEm: new Date().toISOString(), ultimaSync, parametros: PARAMETROS_SEMANA, logistica: PARAMETROS_LOGISTICA, totalCarteira, semanas: resultado }, null, 1));
for (const s of resultado) console.log(`${s.nome}: ${s.pedidos.length} pedidos (${s.novos} novos / ${s.antigos} antigos, ${s.comRecebivel} com recebível) · ${s.bobinaKg} kg (${s.ocupacao}%) · ${s.metrosDeTelha} m² de telha${s.avisos.length ? " · avisos: " + s.avisos.length : ""}`);
console.log("carteira:", totalCarteira, "sincronizado em", ultimaSync);
