import test from "node:test";
import assert from "node:assert/strict";
import { criarRolagem, puxarFila, rolarAtrasados } from "../src/rolagem.mjs";
import { abrirBanco } from "../src/db.mjs";
import { contextoDaProgramacao } from "../src/programacao.mjs";

// Hoje é segunda 21/12/2026: o próximo dia útil é o próprio dia 21 e depois 22, 23, 24 (25 é feriado), 28...
const HOJE = "2026-12-21";
const CAP = { corte: 1000, colagem: 1000 };
const entrada = (numero, extra = {}) => ({ numero, ...extra });
const dia = (d, ...numeros) => ({ dia: `2026-12-${d}`, entradas: numeros.map((n) => (typeof n === "object" ? n : entrada(n))) });
const D = (d) => `2026-12-${d}`;
/** Cada pedido tem 600 m (cabe um por dia), salvo os que o teste diz o contrário. */
const metros = (extra = {}) => (n) => ({ corte: extra[n] ?? 600, colagem: extra[n] ?? 600 });
const rolar = (dias, { iniciados = [], concluidos = [], desde = "2026-12-18", carga = metros() } = {}) =>
  rolarAtrasados({ dias, hoje: HOJE, capacidade: CAP, desde, carga, iniciou: (n) => iniciados.includes(n) || concluidos.includes(n), concluiu: (n) => concluidos.includes(n) });
const listas = (r) => Object.fromEntries([...r.listas].map(([d, l]) => [d.slice(8), l]));
const mov = (r) => r.movimentos.map((m) => [m.numero, m.motivo, m.de.map((d) => d.slice(8)).join(","), m.para?.slice(8) ?? null]);

const puxar = (dias, { iniciados = [], carga = metros(), abre = () => true } = {}) =>
  puxarFila({ dias, capacidade: CAP, carga, iniciou: (n) => iniciados.includes(n), abre });

test("puxa a fila para os dias com folga, na ordem, e ninguém vai para mais tarde", () => {
  const r = puxar([dia("21", 1), dia("22"), dia("23", 2), dia("24", 3), dia("28", 4)], { carga: metros({ 1: 400 }) });
  assert.deepEqual(listas(r), { 21: [1, 2], 22: [3], 23: [4], 24: [], 28: [] });
  assert.deepEqual(mov(r), [[2, "puxado", "23", "21"], [3, "puxado", "24", "22"], [4, "puxado", "28", "23"]]);
});

test("pedido que não cabe na folga fica, e o menor que vem depois ocupa o espaço", () => {
  const r = puxar([dia("21", 1), dia("22", 2), dia("23", 3)], { carga: metros({ 3: 400 }) });
  assert.deepEqual(mov(r), [[3, "puxado", "23", "21"]]);
});

test("não puxa quem começou, dividido, sem cálculo, nem para dia com o corte começado ou sem produção", () => {
  const sabado = { ...dia("26"), util: false };
  const dias = [dia("21"), dia("22"), dia("23", 1, entrada(2, { dividido: true, partes: 2 }), 3), sabado];
  const r = puxar(dias, { iniciados: [1], carga: metros({ 3: 0 }), abre: (d) => d >= D("22") });
  assert.deepEqual(r.movimentos, []);
});

test("sem pedido atrasado nada muda", () => {
  const r = rolar([dia("18", 1), dia("21", 2), dia("22", 3)], { concluidos: [1] });
  assert.deepEqual(r.movimentos, []);
  assert.equal(r.listas.size, 0);
});

test("o atrasado vai para o próximo dia útil e empurra o resto, dia a dia, sem mudar a ordem", () => {
  const r = rolar([dia("18", 1, 2), dia("21", 7), dia("22", 3), dia("23", 4), dia("24", 5), dia("28")], { concluidos: [2] });
  // 1 não começou (2 sim): vai para segunda 21 e cada pedido seguinte desce para o dia útil seguinte (24 → 28, depois do feriado).
  assert.deepEqual(listas(r), { 18: [2], 21: [1], 22: [7], 23: [3], 24: [4], 28: [5] });
  assert.deepEqual(mov(r), [[1, "atrasado", "18", "21"], [7, "empurrado", "21", "22"], [3, "empurrado", "22", "23"], [4, "empurrado", "23", "24"], [5, "empurrado", "24", "28"]]);
});

test("a ordem entre os pedidos nunca muda: os atrasados entram na frente, na ordem em que estavam", () => {
  const r = rolar([dia("17", 1), dia("18", 2), dia("21", 3), dia("22"), dia("23")], { desde: "2026-12-17" });
  assert.deepEqual(listas(r), { 17: [], 18: [], 21: [1], 22: [2], 23: [3] });
});

test("a folga de um dia absorve o atrasado sem empurrar ninguém", () => {
  const r = rolar([dia("18", 1), dia("21"), dia("22", 3)]);
  assert.deepEqual(listas(r), { 18: [], 21: [1] });
  assert.deepEqual(mov(r), [[1, "atrasado", "18", "21"]]);
});

test("quem já entrou em produção num dia futuro (corte adiantado) não é empurrado", () => {
  const r = rolar([dia("18", 1), dia("21", 3, 4), dia("22"), dia("23")], { iniciados: [3], carga: metros({ 3: 800, 4: 100 }) });
  // o 3 já começou e fica em 21 (800 m): o 1 (600 m) não cabe ali e vai para 22, e o 4 vem atrás dele (a ordem não muda).
  assert.deepEqual(listas(r), { 18: [], 21: [3], 22: [1, 4] });
});

test("pronto, já tem dia no futuro ou saiu da carteira: não é movido", () => {
  const r = rolar([dia("18", 1, 2, entrada(3, { inerte: true })), dia("22", 2), dia("23", 9)], { concluidos: [1] });
  assert.deepEqual(r.movimentos, []); // 1 está pronto, 2 já está no dia 22, 3 está fora da carteira
});

test("começou (cortou ou pintou) mas não ficou pronto no dia: também rola", () => {
  const r = rolar([dia("18", 1, 2), dia("21"), dia("22")], { iniciados: [1], concluidos: [2] });
  assert.deepEqual(mov(r), [[1, "atrasado", "18", "21"]]);
});

test("só olha os dias a partir de `desde`", () => {
  const r = rolar([dia("11", 1), dia("18", 2), dia("21")], { desde: "2026-12-18" });
  assert.deepEqual(mov(r), [[2, "atrasado", "18", "21"]]);
});

test("pedido dividido em dias fica para o PCP, e as partes dos outros divididos não saem do lugar", () => {
  const dividido = (n) => entrada(n, { dividido: true, partes: 2 });
  const r = rolar([dia("17", dividido(8)), dia("18", dividido(8), 1), dia("21", dividido(9)), dia("22")], { desde: "2026-12-17" });
  assert.deepEqual(r.ignorados, [8]);
  assert.deepEqual(mov(r), [[1, "atrasado", "18", "21"]]);
  assert.deepEqual(listas(r), { 18: [8], 21: [1, 9] }); // o 1 entra na frente; a parte do 9 (300 m) continua no dia
});

test("é idempotente: aplicado o resultado, a próxima rodada não move nada", () => {
  const dias = [dia("18", 1, 2), dia("21", 3), dia("22", 4), dia("23"), dia("24"), dia("28")];
  const r = rolar(dias);
  const aplicados = dias.map((d) => ({ ...d, entradas: (r.listas.get(d.dia) ?? d.entradas.map((e) => e.numero)).map((n) => entrada(n)) }));
  assert.ok(r.movimentos.length > 0);
  assert.deepEqual(rolar(aplicados).movimentos, []);
});

test("o que não cabe em nenhum dia fica sem dia (volta para a fila normal)", () => {
  const r = rolar([dia("18", 1), dia("21", 3)]);
  assert.deepEqual(mov(r), [[1, "atrasado", "18", "21"], [3, "empurrado", "21", null]]);
  assert.deepEqual(listas(r), { 18: [], 21: [1] });
});

test("dia que já passava da capacidade continua como está quando nada chega", () => {
  const r = rolar([dia("18"), dia("21", 3, 4, 5)], { carga: metros({ 3: 900, 4: 900, 5: 900 }) });
  assert.equal(r.listas.size, 0);
});

test("o primeiro da fila entra sempre num dia vazio, mesmo maior que a capacidade", () => {
  const r = rolar([dia("18", 1), dia("21"), dia("22")], { carga: metros({ 1: 5000 }) });
  assert.deepEqual(mov(r), [[1, "atrasado", "18", "21"]]);
});

test("pedido empurrado que passa da capacidade continua descendo até achar dia", () => {
  const r = rolar([dia("18", 1), dia("21", 3), dia("22", 4), dia("23")], { carga: metros({ 1: 900, 3: 900, 4: 900 }) });
  assert.deepEqual(listas(r), { 18: [], 21: [1], 22: [3], 23: [4] });
});

test("não lê o passado distante", () => {
  const r = rolar([dia("11", 1), dia("21")], { desde: "2026-12-18" });
  assert.deepEqual(r.movimentos, []);
});

// ---------------------------------------------------------------------------------------------------------------------
// Do banco: semana gravada, semana calculada (fila fixa) e o registro

const pedido = (numero, m = 1000) => ({
  numero, codigo: `PD ${String(numero).padStart(5, "0")}`, cliente: `Cliente ${numero}`, cidade: "Sorocaba/SP", municipio: "Sorocaba", uf: "SP",
  dataEmissao: "2026-12-04", prazo: "2026-12-31", valorTotal: 1000, recebido: 0, aReceber: 1000, bobinaKg: m * 3.2, rotaNumero: 1, rota: "Rota 1",
  itens: [{ perfil: "TR25", cor: "Sem pintura", categoria: "SIMPLES", produto: "TELHA TR25", metros: m, bobinaKg: m * 3.2, bobinaForroKg: 0, epsM: 0, colaTubos: 0, tintas: [] }],
});

function montar({ iniciados = [], apontamentoFora = false } = {}) {
  const db = abrirBanco(":memory:");
  const ctx = contextoDaProgramacao();
  const carteira = [1, 2, 3, 4, 5, 6, 7].map((n) => pedido(n));
  const gravar = (inicio, dias) => db.prepare("INSERT INTO programacao_semana (inicio, plano, salvo_em, salvo_por) VALUES (?, ?, ?, ?)")
    .run(inicio, JSON.stringify({ dias, pedidos: Object.fromEntries(Object.values(dias).flat().map((n) => [n, carteira.find((p) => p.numero === n)])) }), "2026-12-17T10:00:00Z", "PCP");
  gravar("2026-12-14", { [D("18")]: [1, 2] }); // semana encerrada
  gravar("2026-12-21", { [D("21")]: [3], [D("22")]: [4], [D("23")]: [6], [D("24")]: [7] });
  const itens = { 5: { posicao: 5, dias: [D("28")] } };
  for (const n of [1, 2, 3, 4, 6, 7]) itens[n] = { posicao: n, dias: [] };
  db.prepare("INSERT INTO programacao_fila (id, dados) VALUES (1, ?)").run(JSON.stringify({ assinatura: "x", itens }));
  const planos = () => new Map(db.prepare("SELECT inicio, plano, salvo_em, salvo_por FROM programacao_semana ORDER BY inicio").all()
    .map((l) => [l.inicio, { ...JSON.parse(l.plano), salvoPor: l.salvo_por }]));
  let mudou = 0;
  const rolagem = criarRolagem({
    db, escrita: () => db, aoMudar: () => { mudou++; },
    fontes: { hoje: () => HOJE, contexto: () => ctx, carteira: () => carteira, planos },
    lerIniciados: async () => {
      if (apontamentoFora) throw new Error("fora do ar");
      return { iniciados: new Set(iniciados), feitos: new Set(iniciados) };
    },
  });
  const fila = () => JSON.parse(db.prepare("SELECT dados FROM programacao_fila WHERE id = 1").get().dados).itens;
  return { db, rolagem, planos, fila, mudou: () => mudou };
}

test("desligada, a rolagem não mexe em nada", async () => {
  const t = montar();
  await t.rolagem.rodar("teste");
  assert.match(t.rolagem.estado().resultado, /desligada/);
  assert.deepEqual(t.planos().get("2026-12-14").dias, { [D("18")]: [1, 2] });
});

test("ligada: grava as semanas, a fila das calculadas e o registro com o antes", async () => {
  const t = montar({ iniciados: [2] });
  t.rolagem.ligar(true, "Ana");
  assert.equal(t.rolagem.estado().desde, D("18"));
  await t.rolagem.rodar("teste");

  const velha = t.planos().get("2026-12-14");
  assert.deepEqual(velha.dias, { [D("18")]: [2] }); // o 1 saiu da semana encerrada
  const atual = t.planos().get("2026-12-21");
  assert.deepEqual(atual.dias, { [D("21")]: [1], [D("22")]: [3], [D("23")]: [4], [D("24")]: [6] }); // 1 entrou na frente de hoje e cada um desceu um dia útil
  assert.equal(atual.salvoPor, "Rolagem automática");
  assert.deepEqual(Object.keys(atual.pedidos).map(Number).sort(), [1, 3, 4, 6]);
  const fila = t.fila();
  assert.deepEqual(fila[7].dias, [D("28")]); // o 7 desceu para a semana calculada (segunda 28, depois do feriado)
  assert.deepEqual(fila[5].dias, [D("29")]); // e o 5 foi para terça 29
  assert.deepEqual(fila[1].dias, []); // quem está em semana gravada guarda a posição, sem dia na fila
  assert.equal(t.mudou(), 1);

  const rodada = t.rolagem.estado().rodadas[0];
  assert.equal(rodada.movimentos.length, 6);
  assert.deepEqual(rodada.movimentos[0], { numero: 1, de: [D("18")], para: D("21"), motivo: "atrasado", codigo: "PD 00001", cliente: "Cliente 1" });
  const antes = JSON.parse(t.db.prepare("SELECT antes_json FROM programacao_rolagem_log").get().antes_json);
  assert.deepEqual(antes.planos["2026-12-14"], { [D("18")]: [1, 2] });
  assert.deepEqual(antes.fila["5"], [D("28")]);

  // Rodar de novo não muda mais nada.
  await t.rolagem.rodar("de novo");
  assert.equal(t.mudou(), 1);
  assert.match(t.rolagem.estado().resultado, /Nada a mover/);
});

test("sem ler o Apontamento nada é movido", async () => {
  const t = montar({ apontamentoFora: true });
  t.rolagem.ligar(true, "Ana");
  await t.rolagem.rodar("teste");
  assert.match(t.rolagem.estado().resultado, /Apontamento/);
  assert.deepEqual(t.planos().get("2026-12-14").dias, { [D("18")]: [1, 2] });
  assert.equal(t.mudou(), 0);
});

test("simular mostra o que seria movido e não grava", async () => {
  const t = montar({ iniciados: [2] });
  const s = await t.rolagem.simular();
  assert.equal(s.movimentos.length, 6);
  assert.equal(s.movimentos[0].codigo, "PD 00001");
  assert.deepEqual(t.planos().get("2026-12-14").dias, { [D("18")]: [1, 2] });
  assert.equal(t.rolagem.estado().rodadas.length, 0);
});
