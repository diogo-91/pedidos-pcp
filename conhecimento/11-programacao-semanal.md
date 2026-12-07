# 11 — Regras da programação semanal (definidas pela GFERRO em 04/12/2026)

> Estas regras **mandam** sobre as recomendações gerais de `03-sequenciamento.md`. Os números ficam também como
> parâmetros no banco (ver "Parâmetros"); se o banco divergir deste texto, vale o banco.

## Frequência

- Uma programação **por semana**: 4 a 5 programações por mês (ex.: Dezembro — Semana 1, Semana 2, Semana 3, Semana 4).
- A semana vai de segunda a sexta (dias úteis). A **Semana 1 começa na primeira segunda-feira do mês** (dezembro/2026: Semana 1 = 07 a 11/12). Os dias do mês antes dessa segunda ficam na última semana do mês anterior.
- **Dias úteis**: sem feriados (nacionais e os cadastrados em `PCP_FERIADOS`). Dezembro/2026: Semana 3 = 21 a 24/12
  (25/12 fora); Semana 4 = 28 a 31/12 (01/01 fora).
- **Corte adiantado em 1 dia** (definido pela GFERRO em 04/12/2026): o que é produzido (pintura, colagem, expedição)
  num dia é **cortado no dia útil de corte anterior**. O corte trabalha de **segunda a sábado** (sem domingo e sem
  feriado): a produção de **segunda é cortada no sábado**; a de terça, na segunda; e assim por diante. Ex.: produção de
  segunda 07/12 → corte sábado 05/12; produção de segunda 28/12 → corte sábado 26/12. A bobina do dia precisa estar
  disponível no dia do corte. As capacidades de corte (1.500 m) e de corte/forro (300 m) valem para cada dia de corte.
- A semana em andamento (corte já começado) e **não gravada** é recalculada com a carteira de agora e aparece
  marcada; semana encerrada e não gravada não aparece.

## Edição manual e semana gravada (07/12/2026)

- O PCP pode editar qualquer semana à mão, direto na tabela do dia: mudar a ordem de produção, transferir o pedido,
  dividir entre dias da semana (partes iguais), excluir e adicionar outro pedido da carteira.
- **Transferir** vale para qualquer dia de qualquer semana que não encerrou, do mês atual até 2 meses à frente. Entre
  semanas o pedido vai inteiro, e as semanas de origem e de destino ficam gravadas.
- A primeira edição (ou o botão "Gravar semana") **grava** a semana no banco do serviço; o Nomus não é alterado.
- Semana gravada **não é mais recalculada**. Os pedidos dela não entram em outra semana (e um pedido não pode estar em
  duas semanas gravadas que ainda não encerraram). "Voltar ao automático" apaga a gravação.
- Na edição manual **vale a decisão do PCP**: passar da capacidade de um setor ou das 30 t é permitido, com aviso.
- Pedido tirado da semana volta para a fila e o agente pode colocá-lo numa semana ainda não gravada.
- Pedido gravado que saiu da carteira (entregue, cancelado, baixado) continua na semana, marcado e com aviso.
- **A receber por dia**: saldo dos pedidos no dia em que a carga sai; pedido dividido conta o saldo na última parte.

## Limite da semana: 30 t de bobina

- **30.000 kg de bobina por semana** = **9.375 m de chapa** (30.000 ÷ 3,2 kg/m).
- O consumo de cada pedido é o calculado pelas fórmulas de `04` (sanduíche = 2 chapas por m²; simples, semi e forro = 1).
  Por isso 9.375 m de chapa **não** é 9.375 m² de telha: uma semana de sanduíche faz cerca de metade da metragem de
  telha de uma semana de simples.
- Pedido entra **inteiro** (não se divide pedido entre semanas), salvo quando sozinho passa de 30 t — aí o PCP decide
  a divisão.
- Pedido sem consumo de bobina (revenda, forro PVC, acessório sem regra) não ocupa o limite e não entra na contagem
  da programação de produção.

## Capacidade dos setores por dia (definida pela GFERRO em 07/12/2026)

| Setor | Capacidade por dia | O que conta |
|---|---|---|
| Corte | 1.500 m | toda telha (item que consome bobina) |
| Corte/Forro | 300 m | chapa forro das telhas forro (além da chapa de cima, que conta no Corte) |
| Pintura | 1.000 m | item com tinta, inclusive serviço de pintura |
| Colagem | 1.000 m | item com cola: sanduíche, semi e forro |
| Expedição | 1.500 m | tudo que sai produzido (telha e serviço de pintura) |
| Logística | 1.750 m | tudo que sai produzido (carrega no dia útil seguinte) |

- **Nenhum dia passa da capacidade de nenhum setor.** A semana pode programar até capacidade × dias úteis em cada
  setor (semana de 5 dias: corte 7.500 m, corte/forro 1.500 m, colagem 5.000 m…; semana de 4 dias: corte 6.000 m,
  corte/forro 1.200 m, colagem 4.000 m…).
- A semana para no que vier primeiro: **30 t de bobina** ou **a capacidade de algum setor** (o gargalo). Com muito
  forro, o gargalo é o **corte/forro**; com muito sanduíche, a **colagem**; em semana de 4 dias, o **corte**.
- Pedido maior que a capacidade de um dia em algum setor é **dividido em dias seguidos** e cada parte carrega no dia
  útil seguinte (entrega parcial). Se alguma parte não couber na semana, o pedido inteiro volta para a carteira.
- Se, ao dividir nos dias, um pedido não couber em nenhum dia, ele **volta para a carteira** (entra na semana
  seguinte). A folga que sobra nos dias é preenchida com os próximos pedidos da fila, dentro das 30 t e **sem baixar
  de 70% com recebível**.

## Material com 10% de segurança

- O material de **cada dia** é calculado pelas fórmulas de `04` e recebe **10% a mais por segurança** (perda,
  refugo, retrabalho). EPS, PIR e cola arredondados para cima.
- O relatório mostra o material do dia com a margem e, na semana, o total com margem e o necessário sem margem.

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
3. Vá adicionando pedidos enquanto couber nos 30.000 kg **e** na capacidade da semana de cada setor:
   - escolha **novo** se houver e se adicionar um antigo passaria de 30% de antigos; senão, antigo;
   - se adicionar um pedido **sem** recebível passaria de 30% sem recebível e houver no grupo um que tenha, pegue
     o próximo que tenha recebível;
   - pedido que não cabe no que resta de bobina é pulado (tenta o próximo).
4. Acabaram os novos → completa com antigos (regra acima).
5. Divida nos dias: regiões mais urgentes primeiro e cada região junta; o pedido vai para o primeiro dia em que cabe
   em todos os setores; o que não couber volta para a carteira; a folga dos dias recebe os próximos da fila.
6. Gere os agrupamentos, o resumo, o uso dos setores e o material do dia com 10%, com os alertas (proporções fora da
   regra, setor gargalo, pedidos que voltaram, pedido maior que a semana ou que o dia).
7. A programação é **proposta**: o PCP confere, edita se precisar e grava a semana.

## Parâmetros

Os valores abaixo são o padrão. O PCP pode alterá-los na tela (botão "Regras"): capacidades, bobina por semana,
percentuais, data de corte, margem do material, preço do diesel, km por litro e dias sem produção. O que for alterado
fica no banco e vale no lugar do padrão.

| Parâmetro | Valor |
|---|---|
| Bobina por semana | 30.000 kg |
| kg de bobina por metro de chapa | 3,2 |
| Data de corte antigo/novo | 03/12/2026 |
| Máximo de pedidos antigos | 30% dos pedidos da semana |
| Mínimo de pedidos com recebível | 70% dos pedidos da semana |
| Recebível mínimo para contar | R$ 1,00 |
| Capacidade por dia | corte 1.500 · corte/forro 300 · pintura 1.000 · colagem 1.000 · expedição 1.500 · logística 1.750 m |
| Margem de segurança do material | 10% por dia |
