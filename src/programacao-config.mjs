// Regras da programação que o PCP pode alterar na tela. Os padrões vêm do código (conhecimento/11-programacao-semanal.md);
// o que for alterado fica na tabela programacao_config.
import { MARGEM_DE_MATERIAL, PARAMETROS_LOGISTICA } from "./programacao-diaria.mjs";
import { CAPACIDADE_DIARIA, NOMES_DOS_SETORES, PARAMETROS_SEMANA } from "./programacao-semanal.mjs";

export const CONFIG_PADRAO = Object.freeze({
  bobinaKgPorSemana: PARAMETROS_SEMANA.bobinaKgPorSemana,
  maximoAntigos: PARAMETROS_SEMANA.maximoAntigos,
  minimoComRecebivel: PARAMETROS_SEMANA.minimoComRecebivel,
  dataDeCorte: PARAMETROS_SEMANA.dataDeCorte,
  capacidade: Object.freeze({ ...CAPACIDADE_DIARIA }),
  margemDeMaterial: MARGEM_DE_MATERIAL,
  precoDiesel: PARAMETROS_LOGISTICA.precoDiesel,
  kmPorLitro: PARAMETROS_LOGISTICA.kmPorLitro,
  feriados: Object.freeze([]), // dias sem produção além dos feriados nacionais (municipal, ponte, férias coletivas)
});

const erro = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });
const dataValida = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().startsWith(v);

function numero(valor, nome, minimo, maximo) {
  const n = typeof valor === "number" ? valor : Number.NaN;
  if (!Number.isFinite(n) || n < minimo || n > maximo) throw erro(`${nome}: informe um número entre ${minimo.toLocaleString("pt-BR")} e ${maximo.toLocaleString("pt-BR")}.`);
  return n;
}

/** Confere e completa as regras (o que não vier fica no padrão). Lança erro 400 com a mensagem para a tela. */
export function validarConfig(entrada = {}) {
  const e = { ...CONFIG_PADRAO, ...entrada, capacidade: { ...CONFIG_PADRAO.capacidade, ...(entrada.capacidade ?? {}) } };
  if (!dataValida(e.dataDeCorte)) throw erro("Data de corte antigo/novo inválida.");
  const feriados = Array.isArray(e.feriados) ? e.feriados : [];
  if (feriados.length > 100 || !feriados.every(dataValida)) throw erro("Dias sem produção: use datas válidas (no máximo 100).");
  return {
    bobinaKgPorSemana: numero(e.bobinaKgPorSemana, "Bobina por semana (kg)", 1000, 500000),
    maximoAntigos: numero(e.maximoAntigos, "Máximo de antigos", 0, 1),
    minimoComRecebivel: numero(e.minimoComRecebivel, "Mínimo com recebível", 0, 1),
    dataDeCorte: e.dataDeCorte,
    capacidade: Object.fromEntries(Object.keys(CONFIG_PADRAO.capacidade).map((s) => [s, numero(e.capacidade[s], `Capacidade de ${NOMES_DOS_SETORES[s]}`, 1, 100000)])),
    margemDeMaterial: numero(e.margemDeMaterial, "Margem de material", 0, 1),
    precoDiesel: numero(e.precoDiesel, "Preço do diesel", 0.1, 100),
    kmPorLitro: numero(e.kmPorLitro, "Km por litro", 0.5, 50),
    feriados: [...new Set(feriados)].sort(),
  };
}

export function lerConfig(db) {
  const linha = db.prepare("SELECT dados, salvo_em, salvo_por FROM programacao_config WHERE id = 1").get();
  if (!linha) return { config: validarConfig(), alteradoEm: null, alteradoPor: "" };
  let dados = {};
  try {
    dados = JSON.parse(linha.dados);
  } catch {
    dados = {};
  }
  return { config: validarConfig(dados), alteradoEm: linha.salvo_em, alteradoPor: linha.salvo_por };
}

export function salvarConfig(escrita, entrada, por = "") {
  const dados = validarConfig(entrada);
  escrita.prepare("INSERT OR REPLACE INTO programacao_config (id, dados, salvo_em, salvo_por) VALUES (1, ?, ?, ?)").run(JSON.stringify(dados), new Date().toISOString(), String(por).slice(0, 120));
  return dados;
}

export function restaurarConfig(escrita) {
  escrita.prepare("DELETE FROM programacao_config WHERE id = 1").run();
  return validarConfig();
}
