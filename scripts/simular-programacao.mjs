// Simula a programação (regras de conhecimento/11-programacao-semanal.md) sobre a carteira do banco local e grava um
// JSON (base do PDF). Somente leitura do banco. A carteira que sobra de uma semana vai para a próxima.
//
//   node --no-warnings scripts/simular-programacao.mjs saida.json "Semana 1 (07 a 11/12)|2026-12-07|2026-12-07,2026-12-08,..." ...
//   node --no-warnings scripts/simular-programacao.mjs saida.json --mes 2026-12     (semanas do mês, com os feriados)
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { config } from "../src/config.mjs";
import { PARAMETROS_LOGISTICA } from "../src/programacao-diaria.mjs";
import { PARAMETROS_SEMANA } from "../src/programacao-semanal.mjs";
import { lerCarteira, programarSemanas, semanasDoMes } from "../src/programacao.mjs";

const [saida, ...argumentos] = process.argv.slice(2);
const semanas = argumentos[0] === "--mes"
  ? semanasDoMes(argumentos[1])
  : argumentos.map((s) => {
    const [nome, inicio, dias] = s.split("|");
    return { nome, inicio, dias: dias.split(",") };
  });
const db = new DatabaseSync(config.arquivoBanco, { readOnly: true });
const carteira = lerCarteira(db);
const ultimaSync = db.prepare("SELECT MAX(finalizado_em) AS m FROM sync_run WHERE status = 'ok'").get().m;
const totalCarteira = {
  pedidos: carteira.length,
  comBobina: carteira.filter((p) => p.bobinaKg > 0).length,
  novos: carteira.filter((p) => p.bobinaKg > 0 && p.dataEmissao >= PARAMETROS_SEMANA.dataDeCorte).length,
  bobinaKg: Math.round(carteira.reduce((t, p) => t + p.bobinaKg, 0)),
};
const { semanas: resultado } = programarSemanas(carteira, semanas);
writeFileSync(saida, JSON.stringify({ geradoEm: new Date().toISOString(), ultimaSync, parametros: PARAMETROS_SEMANA, logistica: PARAMETROS_LOGISTICA, totalCarteira, semanas: resultado }, null, 1));
for (const s of resultado) {
  const setores = Object.entries(s.setores).map(([k, u]) => `${k} ${Math.round(u.m2)}/${u.capacidade}`).join(", ");
  console.log(`${s.nome}: ${s.pedidos.length} pedidos (${s.novos} novos / ${s.antigos} antigos, ${s.comRecebivel} com recebível) · ${s.bobinaKg} kg (${s.ocupacao}%) · ${s.metrosDeTelha} m² · ${setores}`);
  for (const a of s.avisos) console.log("   aviso:", a);
}
console.log("carteira:", totalCarteira, "sincronizado em", ultimaSync);
