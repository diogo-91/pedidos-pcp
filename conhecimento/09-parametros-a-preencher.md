# 09 — Parâmetros da fábrica que ainda faltam

Sem estes números o agente programa por **referência** (meta e produção demonstrada). Com eles, programa por
**capacidade real**. Os valores devem ir para o banco (tabela de parâmetros), não para este texto.

## Capacidade por setor

| Setor | Capacidade por turno (m² ou peças) | Turnos/dia | Horas por turno | Dias por semana | Observação |
|---|---|---|---|---|---|
| Corte (perfiladeira TR25) | | | | | |
| Corte (perfiladeira TR40) | | | | | |
| Corte de chapa forro | | | | | |
| Corte/dobra (calhas, rufos) | | | | | |
| Pintura | | | | | por face? por cor? |
| Colagem | | | | | semi × sanduíche × forro mudam o ritmo? |
| Corte de EPS (blocos → placas) | | | | | 84 m por bloco |
| Expedição/carregamento | | | | | caminhões por dia |

## Setup (troca)

| Troca | Tempo (min) |
|---|---|
| Perfil TR25 ↔ TR40 | |
| Troca de bobina (mesmo perfil) | |
| Troca de cor na pintura (claro → escuro) | |
| Troca de cor na pintura (escuro → claro, com limpeza) | |
| Troca de espessura de EPS na colagem | |
| Simples ↔ sanduíche/forro | |

## Prazos e políticas

- Lead time de compra por material (bobina natural, pré-pintada, chapa forro, EPS bloco, cola, tinta por cor).
- Horizonte congelado (sugestão: hoje + amanhã) e firme (sugestão: 5 dias úteis).
- Capacidade reservada para urgência (sugestão: 10–15% do gargalo).
- Folga mínima entre fim da produção e a carga (sugestão: 1 dia).
- Política de hora extra/sábado (quem aprova, limite semanal).
- Regra de prioridade oficial (confirmar a proposta do `03`: EDD + FIFO + razão crítica + regras do Formato 2).

## Frota

| Veículo | Tipo | Capacidade (kg) | Comprimento útil (m) | Volume/altura útil | Restrições (ZMRC, estrada de terra) |
|---|---|---|---|---|---|
| Caminhonete | | | | | |
| Preto | | | | | |
| Mercedes 1113 Azul | | | | | |
| 16-170 | | | | | |
| Constelha | | | | | |

## Rotas

- Dias fixos de saída por rota (ex.: rota 3 às terças e sextas).
- Rotas que podem ser combinadas numa viagem.
- Tempo médio de viagem e de descarga por rota.
- Custo por km e por hora do motorista; quando usar transportadora.

## Peso por m² (para carga)

| Produto | kg/m² |
|---|---|
| Simples | ≈ 3,2 (mesma base de kg por metro de chapa usada na bobina) |
| Sanduíche 30 mm | |
| Sanduíche 50 mm | |
| Forro | |
