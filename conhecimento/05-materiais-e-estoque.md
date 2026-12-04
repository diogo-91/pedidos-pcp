# 05 — Materiais e estoque

## MRP (necessidade de material)

Necessidade líquida = necessidade bruta − estoque disponível − recebimentos programados + estoque de segurança.

1. **Necessidade bruta**: material da carteira a programar no horizonte (fórmulas em `04`), por semana.
2. **Disponível**: saldo do almoxarifado (app de Apontamento) − o que já está reservado para ordens programadas.
3. **Recebimentos programados**: compras com data de chegada confirmada.
4. **Necessidade líquida > 0** → sugerir compra com antecedência ≥ lead time do fornecedor.
5. **Explosão por cor**: tinta é por cor; bobina pré-pintada também tem cor — conta por cor, não só no total.

Regra: **não programe ordem sem material**. Se o material chega no dia D, a ordem entra no dia D+1 (folga de
recebimento/conferência), nunca no mesmo dia, salvo confirmação.

## PEPS / FIFO no estoque

- **Bobina**: consumir a de entrada mais antiga do mesmo tipo/cor/espessura. Bobina parada oxida, amassa nas
  bordas e pode ter diferença de tonalidade entre lotes — numa mesma obra, **não misture lotes de cor** se der
  para evitar (a mesma OS/pedido sai do mesmo lote).
- **Cola e tinta**: têm validade. PEPS rígido; alertar o que vence em ≤ 30 dias.
- **EPS**: placa empilhada muito tempo deforma/suja; produza placa próximo do uso (o bloco estoca melhor que a placa).
- **Avaliação de estoque**: PEPS (FIFO) dá custo mais próximo da reposição em alta de preço; custo médio suaviza.
  O PCP pensa em quantidade; o financeiro escolhe o método contábil.

FIFO em cálculo (exemplo): entradas 10 bobinas a R$ 100 e depois 10 a R$ 120; consumo de 15 → saem 10 × 100 +
5 × 120 = R$ 1.600; ficam 5 × 120 = R$ 600. (A ferramenta `fifo_estoque` faz essa conta.)

## Ponto de pedido, mínimo e cobertura

- **Consumo médio diário** (CMD) = consumo das últimas 4 semanas ÷ 28.
- **Ponto de pedido** = CMD × lead time de reposição × 1,5 (margem) — regra do almoxarifado do app quando o item não
  tem mínimo fixo (prazo padrão de reposição: 7 dias).
- **Cobertura (dias)** = saldo ÷ CMD. Cobertura < lead time de compra = vai faltar antes de chegar.
- **Quanto comprar** = repor até ~2× o ponto de pedido (cobre o prazo e o consumo até a próxima compra).
- Além do histórico, **olhe a carteira**: consumo futuro programado pesa mais que a média passada em MTO.

## Curva ABC e XYZ

- **ABC** (valor de consumo): A ≈ 20% dos itens que somam ~80% do valor (bobina, EPS) — controle diário, contagem
  frequente, comprador dedicado; B intermediário; C (parafusos, EPI) — controle simples, lote maior.
- **XYZ** (regularidade): X consumo estável, Y variável, Z esporádico. Item AZ (caro e irregular) não se estoca
  sem pedido.

## Inventário

- **Contagem cíclica**: classe A toda semana, B por mês, C por trimestre.
- **Acurácia** = itens com saldo do sistema = físico (dentro da tolerância) ÷ itens contados. Meta ≥ 95%.
- Diferença de contagem vira **ajuste** com motivo; retirada sem saldo indica entrada não lançada — investigar.

## Almoxarifado do app de Apontamento (fonte do estoque)

- Categorias: Bobinas · Blocos de EPS · Placas de EPS · Placas de PIR · Fixadores · Cola · Tintas · EPI e consumíveis · Outros.
- Saldo = soma dos movimentos (entrada, retirada, devolução, perda, ajuste de contagem; erro se corrige por estorno).
- Situação do item: **ZERADO**, **BAIXO** (abaixo do ponto de pedido), **OK**, **SEM USO** (sem movimento nem mínimo).
- A produção de EPS dá baixa nos blocos e entrada nas placas automaticamente.
- A previsão pela programação cruza o material das OS agendadas (lista de materiais do Nomus) com o saldo e
  mostra o **dia em que cada item acaba** se nada chegar.
