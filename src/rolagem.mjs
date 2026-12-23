// Rolagem automática da programação (pedido da GFERRO em 21/12/2026): o pedido que o dia terminou sem entrar em produção
// vai para o próximo dia útil (hoje, se o dia que passou foi o anterior), e o que já estava nesse dia desce para o dia útil
// seguinte, e assim por diante até o fim da fila.
//
// Regras, conferidas aqui no código:
//   - a sequência não muda: quem estava atrasado entra na frente do dia, o resto segue na mesma ordem, só as datas mudam;
//   - "entrou em produção" = o Apontamento mostra alguma ordem do pedido começada ou já na expedição. Sem ler o Apontamento
//     nada é movido;
//   - o destino é sempre o próximo dia útil, a partir de hoje (decisão da GFERRO em 21/12/2026), e nenhum dia passa da
//     capacidade (um dia que já passava da capacidade continua como está, só deixa de receber);
//   - pedido que já entrou em produção, pedido dividido em dias, pedido fora da carteira (entregue/cancelado) e pedido que
//     já tem dia no futuro não são mexidos (os que ficam no dia contam na capacidade dele);
//   - só olha dias a partir de `desde` (o dia útil anterior ao dia em que a rolagem foi ligada), para não puxar a fila antiga;
//   - depois de rolar, a fila sobe para as folgas (ver puxarFila): nenhum setor fica sem serviço havendo pedido que caiba.
import { diaDoCorte, lerFila, semanasDoMes } from "./programacao.mjs";
import { lerCancelados } from "./cancelados.mjs";
import { cargaDosSetores } from "./programacao-semanal.mjs";
import { emTransacao } from "./db.mjs";

const EPS = 1e-6;
const ROTULO = "Rolagem automática";

/**
 * O cálculo, sem tocar em nada. `dias` = [{ dia, entradas: [{ numero, inerte?, dividido?, partes? }] }] (em ordem de
 * produção dentro do dia): os dias que ainda não passaram e os dias recentes que já passaram. `carga(numero)` = metros por
 * setor do pedido inteiro; `concluiu(numero)` = o pedido está pronto (todas as ordens na expedição): é o que não rola;
 * `iniciou(numero)` = já entrou em produção (corte, pintura...): quem já começou e está em dia futuro não é empurrado.
 * Devolve `movimentos` [{ numero, de: [dias], para, motivo }] (`para` = null quando não sobrou dia), `listas` = Map(dia →
 * nova lista de números, só os dias que mudaram) e `ignorados` (divididos que ficaram para o PCP).
 */
export function rolarAtrasados({ dias, hoje, capacidade, carga, iniciou, concluiu, desde }) {
  const setores = Object.keys(capacidade);
  const ordenados = [...dias].sort((a, b) => a.dia.localeCompare(b.dia));
  const aberto = (dia) => dia >= hoje;
  const fixo = (e) => e.inerte || e.dividido || iniciou(e.numero);
  const vivos = new Set(ordenados.filter((d) => d.dia >= hoje).flatMap((d) => d.entradas.map((e) => e.numero)));
  const zero = () => Object.fromEntries(setores.map((s) => [s, 0]));
  const pesoDe = (e) => {
    if (e.inerte) return zero();
    const c = carga(e.numero);
    return Object.fromEntries(setores.map((s) => [s, (c[s] ?? 0) / (e.dividido ? e.partes : 1)]));
  };

  const movimentos = new Map();
  const ignorados = [];
  const levando = [];
  for (const d of ordenados) {
    if (d.dia >= hoje || d.dia < desde) continue;
    for (const e of d.entradas) {
      if (e.inerte || vivos.has(e.numero) || concluiu(e.numero)) continue;
      if (e.dividido) {
        if (!ignorados.includes(e.numero)) ignorados.push(e.numero);
        continue;
      }
      if (!movimentos.has(e.numero)) {
        movimentos.set(e.numero, { numero: e.numero, de: [], para: null, motivo: "atrasado" });
        levando.push(e.numero);
      }
      movimentos.get(e.numero).de.push(d.dia);
    }
  }

  const listas = new Map();
  if (movimentos.size) {
    const tirados = new Set(levando);
    for (const d of ordenados) {
      if (d.dia >= hoje || d.dia < desde) continue;
      if (d.entradas.some((e) => tirados.has(e.numero) && movimentos.get(e.numero).de.includes(d.dia))) {
        listas.set(d.dia, d.entradas.filter((e) => !(tirados.has(e.numero) && movimentos.get(e.numero).de.includes(d.dia))).map((e) => e.numero));
      }
    }
  }

  let fila = [...levando];
  for (const d of ordenados.filter((x) => aberto(x.dia))) {
    if (!fila.length) break;
    const fixos = d.entradas.filter(fixo);
    const moveis = d.entradas.filter((e) => !fixo(e));
    const limite = zero();
    for (const e of d.entradas) for (const [s, m] of Object.entries(pesoDe(e))) limite[s] += m;
    for (const s of setores) limite[s] = Math.max(capacidade[s], limite[s]);
    const uso = zero();
    for (const e of fixos) for (const [s, m] of Object.entries(pesoDe(e))) uso[s] += m;

    const entrando = [...fila.map((numero) => ({ numero, novo: true })), ...moveis];
    const ficam = [];
    let resto = [];
    for (let i = 0; i < entrando.length; i++) {
      const c = pesoDe(entrando[i]);
      const cabe = setores.every((s) => !c[s] || uso[s] + c[s] <= limite[s] + EPS);
      const diaVazio = !ficam.length && setores.every((s) => uso[s] <= EPS); // o primeiro da fila entra sempre
      if (!cabe && !diaVazio) {
        resto = entrando.slice(i);
        break;
      }
      ficam.push(entrando[i]);
      for (const s of setores) uso[s] += c[s];
    }
    for (const x of ficam) if (x.novo) movimentos.get(x.numero).para = d.dia;
    for (const x of resto) {
      if (x.novo) continue;
      movimentos.set(x.numero, { numero: x.numero, de: [d.dia], para: null, motivo: "empurrado" });
    }
    const empurrados = new Set(resto.filter((x) => !x.novo).map((x) => x.numero));
    const nova = [...ficam.filter((x) => x.novo).map((x) => x.numero), ...d.entradas.filter((e) => !empurrados.has(e.numero)).map((e) => e.numero)];
    if (nova.length !== d.entradas.length || nova.some((n, i) => n !== d.entradas[i].numero)) listas.set(d.dia, nova);
    fila = resto.map((x) => x.numero);
  }
  return { movimentos: [...movimentos.values()], listas, ignorados };
}

/**
 * Enche os dias que ficaram com folga (pedido entregue ou cancelado, semana gravada que não recebe pedido novo) puxando a
 * fila para a frente: cada pedido, na ordem da fila, vai para o primeiro dia antes do dele em que todos os setores que usa
 * comportam (a mesma regra do pedido novo); se não há, fica onde está. Ninguém vai para mais tarde, e um pedido só passa à
 * frente de outro que não cabe na folga. Só mexe em dia em que `abre(dia)` (o corte ainda não começou); `util: false` não
 * recebe. Quem já começou, pedido dividido e pedido ainda sem cálculo não saem do lugar.
 * Devolve `movimentos` e `listas` (só os dias que mudaram), como rolarAtrasados.
 */
export function puxarFila({ dias, capacidade, carga, iniciou, abre }) {
  const setores = Object.keys(capacidade);
  const abertos = [...dias].sort((a, b) => a.dia.localeCompare(b.dia)).filter((d) => abre(d.dia));
  const alvos = abertos.filter((d) => d.util !== false);
  const semCalculo = (e) => setores.every((s) => !carga(e.numero)[s]);
  const fixo = (e) => e.inerte || e.dividido || iniciou(e.numero) || semCalculo(e);
  const somar = (uso, e) => {
    if (e.inerte) return;
    const c = carga(e.numero);
    for (const s of setores) uso[s] += (c[s] ?? 0) / (e.dividido ? e.partes : 1);
  };
  const cabe = (uso, e) => {
    const c = carga(e.numero);
    return setores.every((s) => !c[s] || uso[s] + c[s] <= capacidade[s] + EPS);
  };
  const usos = new Map(abertos.map((d) => [d.dia, Object.fromEntries(setores.map((s) => [s, 0]))]));
  for (const d of abertos) for (const e of d.entradas) if (fixo(e)) somar(usos.get(d.dia), e);

  const movimentos = [];
  const listas = new Map(abertos.map((d) => [d.dia, d.entradas.map((e) => e.numero)]));
  const mudaram = new Set();
  for (const d of abertos) {
    for (const e of d.entradas) {
      if (fixo(e)) continue;
      const para = alvos.find((x) => x.dia < d.dia && cabe(usos.get(x.dia), e))?.dia ?? d.dia;
      somar(usos.get(para), e);
      if (para === d.dia) continue;
      listas.set(d.dia, listas.get(d.dia).filter((n) => n !== e.numero));
      listas.get(para).push(e.numero);
      mudaram.add(d.dia).add(para);
      movimentos.push({ numero: e.numero, de: [d.dia], para, motivo: "puxado" });
    }
  }
  return { movimentos, listas: new Map([...listas].filter(([dia]) => mudaram.has(dia))) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Leitura do que está programado e gravação do resultado

/** Os dias da programação como o cálculo os quer: semanas gravadas (pelo plano) e calculadas (pela fila fixa). */
export function diasDaProgramacao({ db, hoje, ctx, carteira, planos, fila, meses = 4 }) {
  const cancelados = lerCancelados(db);
  const inerte = (n) => !carteira.has(n) || cancelados.has(n);
  const dias = [];
  const origem = new Map(); // dia → { plano: inicio } | { fila: true }
  let mes = hoje.slice(0, 7);
  const todas = [];
  for (let k = 0; k < meses; k++) {
    todas.push(...semanasDoMes(mes, ctx.feriados));
    mes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 1)).toISOString().slice(0, 7);
  }
  const inicios = new Set(todas.map((s) => s.inicio));
  const itens = Object.entries(fila ?? {}).map(([n, x]) => ({ numero: Number(n), posicao: x.posicao ?? 0, dias: x.dias ?? [] }));
  const semanas = [...todas];
  for (const inicio of planos.keys()) if (!inicios.has(inicio)) semanas.push({ inicio, dias: [] }); // semana gravada de mês fora do horizonte
  for (const s of semanas) {
    const plano = planos.get(s.inicio);
    const datas = [...new Set([...s.dias, ...Object.keys(plano?.dias ?? {})])].sort();
    if (!plano && (datas.at(-1) ?? "") < hoje) continue; // semana calculada que já encerrou: a própria fila a reaproveita
    if (plano) {
      const vezes = new Map();
      for (const lista of Object.values(plano.dias)) for (const n of lista) vezes.set(n, (vezes.get(n) ?? 0) + 1);
      for (const dia of datas) {
        dias.push({ dia, util: s.dias.includes(dia), entradas: (plano.dias[dia] ?? []).map((n) => ({ numero: n, inerte: inerte(n), dividido: vezes.get(n) > 1, partes: vezes.get(n) })) });
        origem.set(dia, { plano: s.inicio });
      }
    } else {
      for (const dia of datas) {
        const doDia = itens.filter((x) => x.dias.includes(dia)).sort((a, b) => a.posicao - b.posicao || a.numero - b.numero);
        dias.push({ dia, entradas: doDia.map((x) => ({ numero: x.numero, inerte: inerte(x.numero), dividido: x.dias.length > 1, partes: x.dias.length })) });
        origem.set(dia, { fila: true });
      }
    }
  }
  return { dias, origem };
}

/** Quem tem aqui o pedido de cada dia, para mostrar na tela sem expor o pedido inteiro. */
const resumoDoPedido = (p) => ({ codigo: p.codigo, cliente: p.cliente });

export function criarRolagem({ db, escrita, fontes, lerIniciados, aoMudar }) {
  let rodando = false;
  let ultimaVerificacao = null;
  let resultado = null;

  const ligada = () => db.prepare("SELECT ligada FROM programacao_rolagem WHERE id = 1").get()?.ligada === 1;
  const configuracao = () => db.prepare("SELECT ligada, desde, alterado_em, alterado_por FROM programacao_rolagem WHERE id = 1").get();

  /** Calcula o que seria movido agora (nada é gravado). `iniciados` = pedidos que já começaram; `feitos` = já prontos. */
  function calcular({ iniciados, feitos }, desde) {
    const hoje = fontes.hoje();
    const ctx = fontes.contexto();
    const carteira = new Map(fontes.carteira().map((p) => [p.numero, p]));
    const planos = fontes.planos();
    const fila = lerFila(db)?.itens ?? {};
    const { dias, origem } = diasDaProgramacao({ db, hoje, ctx, carteira, planos, fila });
    const regras = { capacidade: ctx.capacidade, carga: (n) => cargaDosSetores(carteira.get(n)), iniciou: (n) => iniciados.has(n) };
    const r = rolarAtrasados({ dias, hoje, desde, concluiu: (n) => feitos.has(n), ...regras });

    // Depois de rolar, a fila sobe para as folgas dos dias que ainda não foram para o corte.
    const entradas = new Map(dias.flatMap((d) => d.entradas.map((e) => [e.numero, e])));
    const rolados = dias.map((d) => (r.listas.has(d.dia) ? { ...d, entradas: r.listas.get(d.dia).map((n) => entradas.get(n)) } : d));
    const puxada = puxarFila({ dias: rolados, abre: (dia) => diaDoCorte(dia, 1, ctx.feriados) > hoje, ...regras });
    for (const [dia, lista] of puxada.listas) r.listas.set(dia, lista);
    for (const m of puxada.movimentos) {
      const jaMovido = r.movimentos.find((x) => x.numero === m.numero);
      if (jaMovido) jaMovido.para = m.para;
      else r.movimentos.push(m);
    }
    return { ...r, hoje, carteira, planos, fila, origem };
  }

  /** Grava o resultado: semanas gravadas pelo plano, semanas calculadas pela fila fixa. Guarda o "antes" no registro. */
  function gravar({ movimentos, listas, carteira, planos, origem }, motivo, resumo) {
    const w = escrita();
    const novosPlanos = new Map();
    const antesPlanos = {};
    for (const [dia, lista] of listas) {
      const o = origem.get(dia);
      if (!o?.plano) continue;
      const atual = novosPlanos.get(o.plano) ?? { ...structuredClone(planos.get(o.plano)), dias: { ...planos.get(o.plano).dias } };
      if (!(o.plano in antesPlanos)) antesPlanos[o.plano] = planos.get(o.plano).dias;
      atual.dias[dia] = lista;
      novosPlanos.set(o.plano, atual);
    }
    const guardada = lerFila(db);
    const antesFila = {};
    emTransacao(w, () => {
      for (const [inicio, plano] of novosPlanos) {
        const usados = new Set(Object.values(plano.dias).flat());
        plano.pedidos = Object.fromEntries([...usados].map((n) => [n, carteira.get(n) ?? plano.pedidos?.[n]]).filter(([, p]) => p));
        w.prepare("INSERT OR REPLACE INTO programacao_semana (inicio, plano, salvo_em, salvo_por) VALUES (?, ?, ?, ?)")
          .run(inicio, JSON.stringify({ dias: plano.dias, pedidos: plano.pedidos }), new Date().toISOString(), ROTULO);
      }
      if (guardada?.itens) {
        let ultima = Math.max(0, ...Object.values(guardada.itens).map((x) => x.posicao ?? 0));
        for (const m of movimentos) {
          // Saiu de semana gravada para uma calculada: passa a existir na fila fixa.
          if (!guardada.itens[m.numero] && m.para && origem.get(m.para)?.fila) guardada.itens[m.numero] = { posicao: ++ultima, dias: [] };
          const item = guardada.itens[m.numero];
          if (!item) continue;
          antesFila[m.numero] = item.dias;
          item.dias = m.para && origem.get(m.para)?.fila ? [m.para] : [];
          delete item.desde;
        }
        w.prepare("INSERT OR REPLACE INTO programacao_fila (id, dados) VALUES (1, ?)").run(JSON.stringify(guardada));
      }
      w.prepare("INSERT INTO programacao_rolagem_log (em, motivo, resumo, movimentos_json, antes_json) VALUES (?, ?, ?, ?, ?)")
        .run(new Date().toISOString(), motivo, resumo, JSON.stringify(movimentos.map((m) => ({ ...m, ...resumoDoPedido(carteira.get(m.numero) ?? {}) }))), JSON.stringify({ planos: antesPlanos, fila: antesFila }));
    });
  }

  const diaAnterior = () => diaDoCorte(fontes.hoje(), 1, fontes.contexto().feriados);
  const divididos = ({ ignorados, carteira: base }) => (ignorados.length
    ? `Divididos em dias, ficaram para o PCP decidir (transferir à mão): ${ignorados.map((n) => base.get(n)?.codigo ?? n).join(", ")}.` : null);
  const resumir = (r) => {
    const { movimentos } = r;
    const atrasados = movimentos.filter((m) => m.motivo === "atrasado").length;
    const empurrados = movimentos.filter((m) => m.motivo === "empurrado").length;
    const puxados = movimentos.filter((m) => m.motivo === "puxado").length;
    const semDia = movimentos.filter((m) => !m.para).length;
    return [
      atrasados || empurrados ? `${atrasados} pedido(s) que não ficaram prontos no dia foram para o próximo dia útil; ${empurrados} que já estavam na frente desceram para abrir espaço.` : null,
      puxados ? `${puxados} pedido(s) foram puxados para dias com folga.` : null,
      semDia ? `${semDia} não couberam em nenhum dia dos próximos 3 meses e voltam para a fila normal.` : null,
      divididos(r),
    ].filter(Boolean).join(" ");
  };

  /** O que a rolagem faria agora, sem gravar: serve para conferir antes de ligar. */
  async function simular() {
    const leitura = await lerIniciados().catch((erro) => {
      console.error("[rolagem]", erro?.message ?? erro);
      throw Object.assign(new Error(`Não consegui ler o Apontamento (${erro?.message ?? erro}): sem ele não dá para saber quem entrou em produção.`), { status: 502 });
    });
    const desde = configuracao()?.desde ?? diaAnterior();
    const r = calcular(leitura, desde);
    return {
      desde, movimentos: r.movimentos.map((m) => ({ ...m, ...resumoDoPedido(r.carteira.get(m.numero) ?? {}) })), ignorados: r.ignorados, resumo: r.movimentos.length ? resumir(r) : ["Nada a mover.", divididos(r)].filter(Boolean).join(" "),
    };
  }

  async function rodar(motivo) {
    if (rodando) return false;
    rodando = true;
    resultado = null;
    try {
      ultimaVerificacao = new Date().toISOString();
      if (!ligada()) { resultado = "A rolagem automática está desligada."; return true; }
      let leitura;
      try {
        leitura = await lerIniciados();
      } catch (erro) {
        console.error("[rolagem]", erro?.message ?? erro);
        resultado = `Não consegui ler o Apontamento (${erro?.message ?? erro}): nada foi movido, pois sem ele não dá para saber quem entrou em produção.`;
        return true;
      }
      if (!ligada()) return true; // desligada enquanto lia o Apontamento
      const r = calcular(leitura, configuracao().desde);
      if (!r.movimentos.length) { resultado = ["Nada a mover: todo pedido dos dias que passaram já está pronto e não há folga para puxar a fila.", divididos(r)].filter(Boolean).join(" "); return true; }
      gravar(r, motivo, resumir(r));
      resultado = resumir(r);
      aoMudar?.();
      return true;
    } finally {
      rodando = false;
    }
  }

  function ligar(valor, por = "") {
    const desde = diaAnterior(); // o dia útil anterior: a fila antiga não entra
    escrita().prepare("INSERT OR REPLACE INTO programacao_rolagem (id, ligada, desde, alterado_em, alterado_por) VALUES (1, ?, ?, ?, ?)")
      .run(valor ? 1 : 0, desde, new Date().toISOString(), String(por).slice(0, 120));
  }

  function estado() {
    const c = configuracao();
    return {
      ligada: c?.ligada === 1, desde: c?.desde ?? null, alteradoEm: c?.alterado_em ?? null, alteradoPor: c?.alterado_por ?? "", rodando, ultimaVerificacao, resultado,
      rodadas: db.prepare("SELECT id, em, motivo, resumo, movimentos_json FROM programacao_rolagem_log ORDER BY id DESC LIMIT 20").all()
        .map(({ movimentos_json, ...l }) => ({ ...l, movimentos: JSON.parse(movimentos_json || "[]") })),
    };
  }

  return { rodar, simular, ligar, estado };
}
