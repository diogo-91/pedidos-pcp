// Ferramentas de PROGRAMAÇÃO DE PRODUÇÃO do assistente de IA (Grok): consultam a mesma programação que a tela mostra e
// simulam mudanças dentro de uma semana. Nada é gravado: quem muda a programação é o PCP, na tela.
//
// `fontes` = { doMes(mes), carteira(), planos(), contexto(), hoje(), listaAguardando(), listaEncerrados() }.
import { montarSemanaSalva, semanasDoMes } from "./programacao.mjs";
import { cargaDosSetores, NOMES_DOS_SETORES } from "./programacao-semanal.mjs";

const NOMES_DOS_DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const um = (v) => Math.round((Number(v) || 0) * 10) / 10;
const reais = (v) => Math.round((Number(v) || 0) * 100) / 100;
const comoData = (iso) => new Date(`${iso}T12:00:00Z`);
const dataValida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !Number.isNaN(comoData(v).getTime()) && comoData(v).toISOString().startsWith(v);
const somarDias = (iso, n) => {
  const d = comoData(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const diaDaSemana = (iso) => comoData(iso).getUTCDay();
const segundaDe = (iso) => somarDias(iso, -((diaDaSemana(iso) + 6) % 7));
const proximoMes = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 7);
const diasEntre = (de, ate) => Math.round((comoData(ate) - comoData(de)) / 86400000);
const numeroDe = (codigo) => Number(String(codigo ?? "").replace(/\D/g, ""));
const codigoDe = (n) => `PD ${String(n).padStart(5, "0")}`;
const temServico = (p) => Object.values(cargaDosSetores(p)).some((m) => m > 0);

const setoresLegiveis = (setores) => Object.fromEntries(Object.entries(setores).map(([s, u]) => [NOMES_DOS_SETORES[s] ?? s, {
  m: um(u.m2), capacidade: u.capacidade, livre_m: um(u.capacidade - u.m2), ocupacao_pct: u.ocupacao,
}]));

const situacaoDaSemana = (s) => (s.salva ? `gravada pelo PCP${s.salva.por ? ` (${s.salva.por})` : ""}: não é recalculada` : "calculada pelo agente, ainda não gravada");

function regrasEmVigor(programacao) {
  const r = programacao.regras ?? {};
  return {
    capacidade_por_dia_em_metros: Object.fromEntries(Object.entries(r.capacidade ?? {}).map(([s, v]) => [NOMES_DOS_SETORES[s] ?? s, v])),
    bobina_de_referencia_por_semana_kg: r.bobinaKgPorSemana,
    maximo_de_pedidos_antigos: r.maximoAntigos,
    minimo_de_pedidos_com_recebivel: r.minimoComRecebivel,
    pedido_antigo_e_o_emitido_antes_de: r.dataDeCorte,
    margem_de_seguranca_do_material: r.margemDeMaterial,
    dias_sem_producao_alem_dos_feriados_nacionais: r.feriados,
  };
}

export function ferramentasDaProgramacao(fontes) {
  const hoje = () => fontes.hoje();
  const mesAtual = () => hoje().slice(0, 7);
  const horizonte = () => [mesAtual(), proximoMes(mesAtual()), proximoMes(proximoMes(mesAtual())), proximoMes(proximoMes(proximoMes(mesAtual())))];
  /** A semana "de agora": no fim de semana já é a próxima. */
  const dataPadrao = () => {
    const d = diaDaSemana(hoje());
    return d === 6 ? somarDias(hoje(), 2) : d === 0 ? somarDias(hoje(), 1) : hoje();
  };
  /** Todas as semanas até 3 meses à frente, em ordem. */
  const todasAsSemanas = () => horizonte().flatMap((m) => fontes.doMes(m).semanas).sort((a, b) => a.inicio.localeCompare(b.inicio));

  function acharSemana(data) {
    if (!dataValida(data)) return { erro: "Data inválida: use AAAA-MM-DD." };
    const inicio = segundaDe(data);
    const mes = inicio.slice(0, 7);
    if (!horizonte().includes(mes)) return { erro: `Essa semana está fora do que a programação mostra (de ${mesAtual()} até ${horizonte().at(-1)}).` };
    const programacao = fontes.doMes(mes);
    const semana = programacao.semanas.find((s) => s.inicio === inicio);
    if (!semana) return { erro: `A semana de ${inicio} não está na programação (já encerrou sem ser gravada, ou não tem dia útil).`, semanas_do_mes: programacao.semanas.map((s) => ({ semana: s.nome, inicio: s.inicio })) };
    return { programacao, semana };
  }

  const resumoDoDia = (d) => ({
    dia: d.dia, dia_da_semana: NOMES_DOS_DIAS[diaDaSemana(d.dia)], corte_em: d.corte, carrega_em: d.carrega,
    pedidos: d.pedidos.length, m2_de_telha: d.m2, bobina_kg: d.bobinaKg, a_receber: d.aReceber,
    setores: setoresLegiveis(d.setores),
  });

  // ------------------------------------------------------------------ ver_programacao
  function verProgramacao(a = {}) {
    const mes = a.mes ?? segundaDe(dataPadrao()).slice(0, 7);
    if (!horizonte().includes(mes)) return { erro: `Mês fora da programação: use um de ${horizonte().join(", ")}.` };
    const p = fontes.doMes(mes);
    return {
      hoje: hoje(), mes, ultima_atualizacao_do_nomus: p.ultimaSync,
      semanas: p.semanas.map((s) => ({
        semana: s.nome, inicio: s.inicio, situacao: situacaoDaSemana(s), em_andamento: Boolean(s.emAndamento),
        pedidos: s.pedidos.length, bobina_kg: um(s.pedidos.reduce((t, x) => t + (x.bobinaKg || 0), 0)),
        m2_de_telha: s.dias.reduce((t, d) => t + d.m2, 0), a_receber: reais(s.dias.reduce((t, d) => t + d.aReceber, 0)),
        dias: s.dias.map(resumoDoDia),
        avisos: s.avisos.slice(0, 8),
      })),
      semanas_ja_encerradas_sem_gravar: p.semanasOcultas,
      pedidos_que_nao_couberam_ate_este_mes: { pedidos: p.carteira.sobraPedidos, bobina_kg: p.carteira.sobraBobinaKg },
      regras: regrasEmVigor(p),
    };
  }

  // ------------------------------------------------------------------ ver_dia_da_programacao
  function verDia(a = {}) {
    const data = a.data ?? dataPadrao();
    const r = acharSemana(data);
    if (r.erro) return r;
    const dia = r.semana.dias.find((d) => d.dia === data);
    if (!dia) return { erro: `${data} não tem produção nessa semana (fim de semana ou feriado).`, dias_da_semana: r.semana.dias.map((d) => d.dia) };
    return {
      hoje: hoje(), semana: r.semana.nome, situacao: situacaoDaSemana(r.semana), ...resumoDoDia(dia),
      pedidos: dia.pedidos.map((p, i) => ({
        ordem: i + 1, codigo: p.codigo, cliente: p.cliente, cidade: p.cidade, rota_numero: p.rotaNumero, prazo: p.prazo,
        dias_de_atraso_no_carregamento: p.prazo && dia.carrega > p.prazo ? diasEntre(p.prazo, dia.carrega) : 0,
        m2_de_telha: um(p.m2), chapa_forro_m: p.forroM || undefined, bobina_kg: um(p.bobinaKg), perfil: p.perfil, cor: p.cor, a_receber: reais(p.aReceber),
        parte: p.parte ? `${p.parte.numero} de ${p.parte.de}` : undefined,
        cortado_antes_em: p.cortadoEm ?? undefined, pintado_antes_em: p.pintadoEm ?? undefined,
      })),
      material_do_dia_com_margem: dia.materiaisComMargem,
      cargas_por_rota: (dia.cargas ?? []).map((c) => ({ rota: c.rota, rota_numero: c.rotaNumero, regiao: c.regiao, pedidos: c.pedidos, kg: c.kg, m2: c.m2, a_receber: c.aReceber })),
      corte_feito_neste_dia: dia.corteNesteDia
        ? { para_a_producao_de: dia.corteNesteDia.para, setores: setoresLegiveis(dia.corteNesteDia.setores), pedidos: [...new Set((dia.corteNesteDia.linhas?.corte ?? []).map((l) => l.codigo))] }
        : null,
    };
  }

  /** Onde cada pedido aparece nas semanas: Map(numero → [{ semana, inicio, dia, carrega, parte }]). */
  function mapaDosPedidos(semanas) {
    const mapa = new Map();
    for (const s of semanas) {
      for (const d of s.dias) {
        for (const p of d.pedidos) {
          if (!mapa.has(p.numero)) mapa.set(p.numero, []);
          mapa.get(p.numero).push({
            semana: s.nome, inicio: s.inicio, situacao_da_semana: s.salva ? "gravada" : "calculada", dia: d.dia, corte_em: p.cortadoEm ?? d.corte, carrega_em: d.carrega,
            parte: p.parte ? `${p.parte.numero} de ${p.parte.de}` : undefined,
          });
        }
      }
    }
    return mapa;
  }

  // ------------------------------------------------------------------ localizar_pedidos_na_programacao
  function localizar(a = {}) {
    const numeros = [...new Set((a.codigos ?? []).map(numeroDe).filter(Boolean))].slice(0, 40);
    if (!numeros.length) return { erro: "Informe codigos: uma lista como [\"PD 02318\"]." };
    const mapa = mapaDosPedidos(todasAsSemanas());
    const carteira = new Map(fontes.carteira().map((p) => [p.numero, p]));
    const aguardando = new Set(fontes.listaAguardando().pedidos.map((p) => p.numero));
    const encerrados = new Map(fontes.listaEncerrados().pedidos.map((p) => [p.numero, p.baixa_situacao]));
    return {
      hoje: hoje(),
      pedidos: numeros.map((n) => {
        const p = carteira.get(n);
        const base = { codigo: p?.codigo ?? codigoDe(n), cliente: p?.cliente, prazo: p?.prazo };
        if (mapa.has(n)) return { ...base, programado_em: mapa.get(n) };
        if (p && !temServico(p)) return { ...base, fora_da_programacao: "liberado, mas sem serviço de fábrica calculado (revenda, acessório ou item sem regra)" };
        if (p) return { ...base, fora_da_programacao: "liberado, mas não coube em nenhuma semana até 3 meses à frente" };
        if (aguardando.has(n)) return { ...base, fora_da_programacao: "aguardando liberação no Nomus: só entra quando for liberado" };
        if (encerrados.has(n)) return { ...base, fora_da_programacao: `encerrado (${encerrados.get(n) || "baixado"})` };
        return { ...base, fora_da_programacao: "não encontrado na carteira" };
      }),
    };
  }

  // ------------------------------------------------------------------ prazos_na_programacao
  function prazos(a = {}) {
    const mapa = mapaDosPedidos(todasAsSemanas());
    const atrasados = [], fora = [];
    let semPrazo = 0;
    for (const p of fontes.carteira()) {
      if (!temServico(p)) continue;
      const onde = mapa.get(p.numero);
      if (!onde) { fora.push({ codigo: p.codigo, cliente: p.cliente, prazo: p.prazo }); continue; }
      if (!p.prazo) { semPrazo++; continue; }
      const ultimo = onde.reduce((x, y) => (y.dia > x.dia ? y : x));
      if (ultimo.carrega_em > p.prazo) {
        atrasados.push({ codigo: p.codigo, cliente: p.cliente, prazo: p.prazo, producao: ultimo.dia, carrega_em: ultimo.carrega_em, dias_de_atraso: diasEntre(p.prazo, ultimo.carrega_em), prazo_ja_vencido_hoje: p.prazo < hoje() });
      }
    }
    atrasados.sort((x, y) => y.dias_de_atraso - x.dias_de_atraso);
    const limite = Math.min(Math.max(Number(a.limite) || 30, 1), 100);
    return {
      hoje: hoje(),
      criterio: "atraso = carregamento previsto (dia útil seguinte à produção) depois do prazo de entrega do Nomus",
      total_atrasados: atrasados.length, atrasados: atrasados.slice(0, limite),
      total_fora_da_programacao: fora.length, fora_da_programacao: fora.slice(0, limite),
      sem_prazo_cadastrado: semPrazo,
    };
  }

  // ------------------------------------------------------------------ simular_mudanca_na_programacao
  function simular(a = {}) {
    const data = a.data ?? a.colocar?.[0]?.dia ?? dataPadrao();
    const r = acharSemana(data);
    if (r.erro) return r;
    const { semana } = r;
    const tirar = (a.tirar ?? []).map(numeroDe).filter(Boolean);
    const colocar = (a.colocar ?? []).map((x) => ({ numero: numeroDe(x?.codigo), dia: x?.dia }));
    if (!tirar.length && !colocar.length) return { erro: "Diga o que simular: tirar (códigos) e/ou colocar ([{ codigo, dia }])." };
    const diasDaSemana = semana.dias.map((d) => d.dia);
    const invalido = colocar.find((x) => !x.numero || !diasDaSemana.includes(x.dia));
    if (invalido) return { erro: `Cada item de colocar precisa de um código e de um dia desta semana: ${diasDaSemana.join(", ")}. Para outra semana, simule a outra semana.` };

    const antes = Object.fromEntries(semana.dias.map((d) => [d.dia, d.pedidos.map((p) => p.numero)]));
    const depois = Object.fromEntries(Object.entries(antes).map(([d, l]) => [d, [...l]]));
    const sair = new Set([...tirar, ...colocar.map((x) => x.numero)]);
    for (const d of Object.keys(depois)) depois[d] = depois[d].filter((n) => !sair.has(n));
    for (const x of colocar) depois[x.dia].push(x.numero);

    const carteira = new Map(fontes.carteira().map((p) => [p.numero, p]));
    const copias = fontes.planos().get(semana.inicio)?.pedidos ?? {};
    const desconhecidos = [...new Set([...Object.values(antes).flat(), ...Object.values(depois).flat()])].filter((n) => !carteira.has(n) && !copias[n]);
    if (desconhecidos.length) return { erro: `Não estão na carteira liberada: ${desconhecidos.map(codigoDe).join(", ")}.` };
    const notas = tirar.filter((n) => !Object.values(antes).flat().includes(n)).map((n) => `${codigoDe(n)} não estava nesta semana: não há o que tirar.`);

    const ctx = fontes.contexto();
    const info = semanasDoMes(semana.inicio.slice(0, 7), ctx.feriados).find((s) => s.inicio === semana.inicio)
      ?? { nome: semana.nome.split(" (")[0], periodo: null, inicio: semana.inicio };
    const montar = (dias) => montarSemanaSalva(info, { dias, pedidos: copias }, carteira, ctx);
    const sa = montar(antes), sd = montar(depois);

    const mapa = mapaDosPedidos(todasAsSemanas());
    const efeitos = [...sair].map((n) => {
      const p = carteira.get(n) ?? copias[n];
      const outras = (mapa.get(n) ?? []).filter((o) => o.inicio !== semana.inicio);
      const novoDia = Object.keys(depois).find((d) => depois[d].includes(n));
      const carrega = novoDia ? sd.dias.find((d) => d.dia === novoDia)?.carrega : null;
      return {
        codigo: p?.codigo ?? codigoDe(n), prazo: p?.prazo ?? null,
        de: Object.keys(antes).filter((d) => antes[d].includes(n)),
        para: novoDia ?? "fora desta semana (volta para a fila)",
        dias_de_atraso_no_carregamento: p?.prazo && carrega && carrega > p.prazo ? diasEntre(p.prazo, carrega) : 0,
        hoje_esta_em_outra_semana: outras.length ? outras.map((o) => `${o.semana}, dia ${o.dia}`) : undefined,
      };
    });

    const dias = sd.dias.map((d) => {
      const d0 = sa.dias.find((x) => x.dia === d.dia);
      const mudou = depois[d.dia].join() !== antes[d.dia].join();
      const setores = Object.fromEntries(Object.entries(d.setores).map(([s, u]) => [NOMES_DOS_SETORES[s] ?? s, {
        antes_m: um(d0.setores[s].m2), depois_m: um(u.m2), capacidade: u.capacidade, passa_da_capacidade_em_m: u.m2 > u.capacidade + 0.5 ? um(u.m2 - u.capacidade) : 0,
      }]));
      return { dia: d.dia, mudou, pedidos_antes: antes[d.dia].length, pedidos_depois: depois[d.dia].length, ...(mudou ? { setores } : {}) };
    });
    const material = (s) => ({ bobina_kg: s.materiais.bobinaKg, eps_m: s.materiais.epsM, cola_tubos: s.materiais.colaTubos, tinta_kg: s.materiais.tintaKg });

    return {
      hoje: hoje(), semana: semana.nome, situacao: situacaoDaSemana(semana),
      gravado: false,
      pedidos_movidos: efeitos,
      dias,
      material_da_semana: { antes: material(sa), depois: material(sd) },
      notas,
      observacao: "SIMULAÇÃO: nada foi gravado. Os metros aqui são o serviço dos pedidos de cada dia; na tela, corte e pintura podem aparecer adiantados para dias anteriores da mesma semana.",
    };
  }

  const dia = { type: "string", description: "data AAAA-MM-DD" };
  const codigos = { type: "array", items: { type: "string" }, description: "códigos de pedidos, ex.: PD 02318" };
  return [
    {
      nome: "ver_programacao",
      descricao: "Programação de produção de um mês (a mesma da tela Programação PCP): semanas, dias, quantidade de pedidos, metragem, bobina, a receber, uso e folga de cada setor, avisos e as regras em vigor. Use para visão geral, folgas e capacidade.",
      parametros: { type: "object", properties: { mes: { type: "string", description: "AAAA-MM (padrão: mês da semana atual)" } }, additionalProperties: false },
      executar: verProgramacao,
    },
    {
      nome: "ver_dia_da_programacao",
      descricao: "Um dia da programação: pedidos na ordem de produção (com prazo, cor, perfil, metragem, a receber), material do dia com margem, cargas por rota e o que é cortado nesse dia.",
      parametros: { type: "object", properties: { data: { ...dia, description: "dia de produção AAAA-MM-DD (padrão: hoje)" } }, additionalProperties: false },
      executar: verDia,
    },
    {
      nome: "localizar_pedidos_na_programacao",
      descricao: "Em que semana e dia cada pedido está programado (e quando é cortado e carregado), ou por que não está na programação.",
      parametros: { type: "object", properties: { codigos }, required: ["codigos"], additionalProperties: false },
      executar: localizar,
    },
    {
      nome: "prazos_na_programacao",
      descricao: "Pedidos que a programação entrega depois do prazo (do mais atrasado ao menos) e pedidos que não couberam na programação.",
      parametros: { type: "object", properties: { limite: { type: "integer", description: "máximo por lista (padrão 30)" } }, additionalProperties: false },
      executar: prazos,
    },
    {
      nome: "simular_mudanca_na_programacao",
      descricao: "Simula, SEM gravar, mudanças dentro de UMA semana: tirar pedidos e/ou colocar (mover ou incluir) pedidos num dia. Devolve antes e depois dos setores, o que passa da capacidade, o efeito no prazo e no material. Use SEMPRE antes de recomendar uma mudança.",
      parametros: {
        type: "object",
        properties: {
          data: { ...dia, description: "qualquer dia da semana a simular (padrão: o dia do primeiro item de colocar)" },
          tirar: codigos,
          colocar: { type: "array", items: { type: "object", properties: { codigo: { type: "string" }, dia }, required: ["codigo", "dia"] }, description: "pedido e o dia em que passa a ficar (inteiro)" },
        },
        additionalProperties: false,
      },
      executar: simular,
    },
  ];
}

/** Trecho do texto de sistema do assistente sobre a programação (regras de conhecimento/11-programacao-semanal.md). */
export const INSTRUCOES_PROGRAMACAO = `PROGRAMAÇÃO DE PRODUÇÃO (você também é o agente de PCP de produção e ajuda a montar e revisar a programação)
- Para o que produzir, em que dia, folga de setor, atraso, material do dia ou mudança, use ver_programacao, ver_dia_da_programacao, localizar_pedidos_na_programacao, prazos_na_programacao e simular_mudanca_na_programacao. A programação válida é a dessas ferramentas: não monte outra de cabeça nem pela fila_fifo.
- Regras da GFERRO: encher a capacidade de todos os setores todo dia, sem deixar espaço enquanto houver pedido liberado que caiba; as 30 t de bobina por semana são referência (aviso), não limite; no máximo 30% de pedidos antigos, 70% com recebível e a região são preferências; as capacidades e os demais números em vigor vêm em "regras" de ver_programacao.
- Fila fixa: pedido recém-liberado vai para o primeiro dia com espaço que ainda não foi para o corte, sem mudar ninguém de dia. Não proponha reembaralhar o que já está programado sem o usuário pedir.
- O corte é no dia útil anterior (sem sábado: a sexta corta o de segunda). Corte e pintura só adiantam serviço da mesma semana. Colagem, expedição e logística não adiantam.
- Antes de recomendar uma mudança, simule. Mostre antes e depois dos setores que mudam, o que sai do lugar e o efeito no prazo. Se passar da capacidade, diga em qual setor e quanto: só o PCP decide passar. Para encaixar um pedido num dia cheio, ofereça o que sairia e para onde iria.
- Você propõe; o PCP aplica. Você não grava, não move e não exclui nada: diga o que fazer na tela Programação PCP (editar na tabela do dia e gravar a semana). Nunca diga que já alterou.
- Você não vê o andamento do chão de fábrica (apontamento); para isso há a aba Status da tela.`;
