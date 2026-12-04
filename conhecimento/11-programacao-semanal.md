# 11 — Regras da programação semanal (definidas pela GFERRO em 04/12/2026)

> Estas regras **mandam** sobre as recomendações gerais de `03-sequenciamento.md`. Os números ficam também como
> parâmetros no banco (ver "Parâmetros"); se o banco divergir deste texto, vale o banco.

## Frequência

- Uma programação **por semana**: 4 a 5 programações por mês (ex.: Dezembro — Semana 1, Semana 2, Semana 3, Semana 4).
- A semana vai de segunda a sexta (dias úteis). A **Semana 1 começa na primeira segunda-feira do mês** (dezembro/2026: Semana 1 = 07 a 11/12). Os dias do mês antes dessa segunda ficam na última semana do mês anterior.

## Limite da semana: 30 t de bobina

- **30.000 kg de bobina por semana** = **9.375 m de chapa** (30.000 ÷ 3,2 kg/m).
- O consumo de cada pedido é o calculado pelas fórmulas de `04` (sanduíche = 2 chapas por m²; simples, semi e forro = 1).
  Por isso 9.375 m de chapa **não** é 9.375 m² de telha: uma semana de sanduíche faz cerca de metade da metragem de
  telha de uma semana de simples.
- Pedido entra **inteiro** (não se divide pedido entre semanas), salvo quando sozinho passa de 30 t — aí o PCP decide
  a divisão.
- Pedido sem consumo de bobina (revenda, forro PVC, acessório sem regra) não ocupa o limite e não entra na contagem
  da programação de produção.

## Mistura: 30% antigos × 70% novos (contada em **número de pedidos**)

- **Data de corte: 03/12/2026.**
  - **Antigo** = emitido **antes** de 03/12/2026.
  - **Novo** = emitido **a partir** de 03/12/2026.
- Dos pedidos programados na semana, **no máximo 30% são antigos** e **70% são novos** (ex.: 10 pedidos → 3 antigos e 7 novos).
- **Se não houver pedido novo suficiente** para os 70% (comum logo depois da data de corte), **completa com
  antigos** até usar a capacidade da semana. O relatório mostra a proporção real e o motivo.
- Ordem dentro de cada grupo:
  - **Antigos**: os de prazo mais vencido primeiro (EDD); empate pela data de emissão (FIFO).
  - **Novos**: pela data de emissão (FIFO); com prazo, o de prazo mais próximo primeiro.

## Recebíveis: 70% dos pedidos com valor a receber na entrega (contado em **número de pedidos**)

- Dos pedidos programados na semana, **pelo menos 70% precisam ter recebíveis**: saldo ainda a receber (valor que
  entra no caixa na entrega). Ex.: 10 pedidos → pelo menos 7 com valor a receber.
- "Tem recebível" = valor do pedido − recebido > R$ 1,00 (o pedido não está quitado).
- Se não houver pedidos com recebível suficientes para 70%, o agente programa o que der e **avisa** (não inventa).

## Como a programação é apresentada

Para cada semana, o total (kg de bobina, m de chapa, m² de telha, nº de pedidos, % antigos, % com recebíveis) e
a lista de pedidos **agrupada** de três formas:

1. **Por tipo de material / perfil**: TR25 — pedidos …; TR40 — pedidos …; outros perfis — pedidos …
2. **Por cor**: Branca — pedidos …; Marrom — pedidos …; … ; **Sem pintura** — pedidos …
3. **Por rota / região** (a partir das 23 rotas):
   - **Sorocaba e região**: rotas 1, 2, 3, 4, 5
   - **Grande SP / capital**: rotas 10, 11, 12, 13
   - **Litoral**: rotas 14 (Baixada Santista), 15 (Vale do Ribeira), 18 (Vale do Paraíba / Litoral Norte)
   - **Interior**: rotas 6, 7, 8, 9, 16, 17, 20, 21, 22, 23
   - **Outros estados**: rota 19 (Rio de Janeiro)
   - **Sem rota**: cidade não cadastrada na tabela de rotas
   Cada pedido mostra também o número da sua rota.

## Algoritmo (para o código e para o agente explicar)

1. Carteira candidata: pedidos **Liberados**, nº ≥ 1.280, sem baixa local, com consumo de bobina > 0, ainda não
   programados em outra semana. Pedido parcial entra só com o saldo.
2. Separe em **novos** e **antigos**; ordene cada grupo como acima.
3. Vá adicionando pedidos enquanto couber nos 30.000 kg:
   - escolha **novo** se houver e se adicionar um antigo passaria de 30% de antigos; senão, antigo;
   - se adicionar um pedido **sem** recebível passaria de 30% sem recebível e houver no grupo um que tenha, pegue
     o próximo que tenha recebível;
   - pedido que não cabe no que resta de bobina é pulado (tenta o próximo).
4. Acabaram os novos → completa com antigos (regra acima).
5. Gere os agrupamentos e o resumo, com os alertas (proporções fora da regra, pedidos atrasados que ficaram de fora,
   pedido maior que a semana).
6. A programação é **proposta**: o PCP aprova antes de valer.

## Parâmetros

| Parâmetro | Valor |
|---|---|
| Bobina por semana | 30.000 kg |
| kg de bobina por metro de chapa | 3,2 |
| Data de corte antigo/novo | 03/12/2026 |
| Máximo de pedidos antigos | 30% dos pedidos da semana |
| Mínimo de pedidos com recebível | 70% dos pedidos da semana |
| Recebível mínimo para contar | R$ 1,00 |
