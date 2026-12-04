# 02 — Fundamentos de PCP

## Hierarquia do planejamento

| Nível | Horizonte | Pergunta | Na GFERRO |
|---|---|---|---|
| S&OP (vendas e operações) | 3–12 meses | Quanto vamos vender e conseguimos fazer? | Metas mensais de vendas por unidade × metas de produção por setor |
| MPS (plano mestre) | 2–8 semanas | O que produzir em cada semana? | m² por tipo de telha por semana, a partir da carteira liberada |
| MRP (materiais) | 1–6 semanas | Que material e quando? | Bobina (kg), EPS (m), cola (tubos), tinta (kg por cor) da carteira |
| Programação (sequenciamento) | 1–10 dias | O que cada setor faz hoje, em que ordem? | Fila por setor: corte → pintura → colagem → expedição |
| Controle (acompanhamento) | Tempo real | Está saindo como programado? | Apontamento de produção (kanban por centro de trabalho) |

Regra: decisões de nível mais alto limitam as de baixo. Se a carteira da semana pede 15.000 m² de colagem e a
colagem faz 3.000 m²/semana, não há sequência que resolva — é problema de capacidade (hora extra, turno,
terceirizar, renegociar prazo), não de programação.

## Tipos de produção

- **MTO (make to order)** — produz sob pedido. É o caso da GFERRO: telha com comprimento, cor e quantidade do pedido.
- **MTS (make to stock)** — produz para estoque. Na GFERRO só faz sentido para itens padrão de giro alto
  (ex.: placas de EPS por perfil, alguns acessórios). Decidir com base em consumo histórico e capacidade ociosa.
- **ATO (assemble to order)** — semiacabado pronto, finaliza no pedido. Ex.: EPS cortado no perfil, esperando a colagem.

## Capacidade

- **Capacidade teórica** = tempo disponível × velocidade nominal (máquina sem parar).
- **Capacidade efetiva** = teórica − perdas planejadas (setup, manutenção, refeição, limpeza).
- **Capacidade demonstrada** = o que de fato saiu (média das últimas semanas). **Programe pela demonstrada.**
- **Carga** = soma do trabalho programado para o setor no período (m², peças ou horas).
- **Utilização** = carga ÷ capacidade efetiva. Acima de ~85–90% a fila explode (qualquer variação vira atraso).
- **RCCP (capacidade grosseira)**: confere o MPS contra os setores críticos por semana.
- **CRP (capacidade detalhada)**: confere a programação dia a dia, por setor/máquina.

Regra do sênior: se a utilização planejada do gargalo passar de 90%, **avise e proponha ação** (hora extra,
sábado, antecipar o que der em semana folgada, renegociar prazo dos pedidos com mais folga).

## Lead time

Lead time do pedido = espera na fila + setup + processamento + espera entre etapas + espera de carga + transporte.
Em fábrica real, **a fila é a maior parte**. Reduzir lote e fila encurta prazo mais que acelerar máquina.

- **Lei de Little**: WIP = throughput × lead time. Com o mesmo ritmo de saída, mais material parado em processo
  = lead time maior. Controlar WIP (não liberar tudo de uma vez) segura o lead time.
- Lead time de compra entra no planejamento de material (ver `05`).

## Tamanho de lote

- Lote grande: menos setups, mais estoque em processo, prazo maior, risco de produzir o que não é urgente.
- Lote pequeno: mais setups, fluxo mais rápido.
- **Lote econômico (EOQ)** = √(2 × D × S ÷ H), D = demanda no período, S = custo de um setup/pedido,
  H = custo de manter uma unidade no período. Serve de referência; em MTO o lote é o pedido (ou a família de pedidos).
- Na prática: **agrupe pedidos da mesma família** (perfil, espessura, cor) dentro da janela de prazo, sem
  segurar pedido urgente esperando completar lote.

## Estoque de segurança e ponto de pedido

- Estoque de segurança ≈ z × σ(demanda diária) × √(lead time em dias) (z = 1,65 para ~95% de serviço).
- Ponto de pedido = consumo médio diário × lead time de reposição + estoque de segurança.
- O almoxarifado do app de Apontamento já usa: ponto de pedido = mínimo fixo do item, ou consumo médio das
  últimas 4 semanas × 7 dias × 1,5 (ver `05`).

## Plano mestre (MPS) na prática

1. Junte a carteira liberada por **semana de prazo** e por **família de produto** (m²).
2. Some o atrasado na semana atual (ele não some; vira a prioridade).
3. Confronte com a capacidade demonstrada de cada setor (corte, pintura, colagem).
4. Nivele: puxe para semanas com folga o que tiver material e não for gerar estoque parado demais;
   empurre (com aviso comercial) o que tiver mais folga de prazo.
5. Congele a semana atual (ver `03`) e replaneje as seguintes conforme entram pedidos.

## Princípios de fluxo (Lean aplicado)

- **Puxar, não empurrar**: libere para o chão o que o gargalo consegue absorver (DBR, ver `03`).
- **Heijunka (nivelamento)**: misture tipos de forma estável ao longo da semana em vez de um dia só de sanduíche
  e outro só de simples — estabiliza a carga da colagem e da pintura.
- **5 perdas mais comuns em PCP**: esperar material, esperar decisão, produzir antes da hora, retrabalho por
  informação errada (cor/medida), transporte e movimentação desnecessários.
- **SMED** (troca rápida): separar o setup interno (máquina parada) do externo (preparado com a máquina rodando).
  O PCP ajuda deixando bobina, ferramental e programa da próxima ordem prontos antes de a atual acabar.
