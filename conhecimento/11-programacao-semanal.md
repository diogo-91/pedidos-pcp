# 11 — Regras da programação semanal (definidas pela GFERRO em 04/12/2026)

> Estas regras **mandam** sobre as recomendações gerais de `03-sequenciamento.md`. Os números ficam também como
> parâmetros no banco (ver "Parâmetros"); se o banco divergir deste texto, vale o banco.

## Frequência

- Uma programação **por semana**: 4 a 5 programações por mês (ex.: Dezembro — Semana 1, Semana 2, Semana 3, Semana 4).
- A semana vai de segunda a sexta (dias úteis). A **Semana 1 começa na primeira segunda-feira do mês** (dezembro/2026: Semana 1 = 07 a 11/12). Os dias do mês antes dessa segunda ficam na última semana do mês anterior.
- **Dias úteis**: sem feriados (nacionais e os cadastrados em `PCP_FERIADOS`). Dezembro/2026: Semana 3 = 21 a 24/12
  (25/12 fora); Semana 4 = 28 a 31/12 (01/01 fora).
- **Corte adiantado em 1 dia** (definido pela GFERRO em 04/12/2026): o que é produzido (pintura, colagem, expedição)
  num dia é **cortado no dia útil de corte anterior**. O corte trabalha de **segunda a sexta** (sem feriado):
  a produção de **segunda é cortada na sexta**; a de terça, na segunda; e assim por diante. **Não há mais corte no sábado**
  (decisão de 08/12/2026; o de 05/12 foi o último). Ex.: produção de segunda 21/12 → corte sexta 18/12; produção de segunda
  28/12 → corte quinta 24/12 (25/12 é feriado). A bobina do dia precisa estar
  disponível no dia do corte. As capacidades de corte (1.500 m) e de corte/forro (300 m) valem para cada dia de corte.
- A semana em andamento (corte já começado) e **não gravada** aparece marcada; semana encerrada e não gravada não
  aparece.

## Pedido novo: fila fixa (definida pela GFERRO em 08/12/2026)

- O pedido entra na programação sozinho quando fica **liberado** no Nomus (a atualização roda de hora em hora).
- Ele vai para o **primeiro dia com espaço em todos os setores que usa**, e que ainda não foi para o corte.
  **Ninguém que já está programado muda de dia** por causa dele.
- O espaço de um pedido que sai da carteira (cancelado, entregue, baixado) é ocupado pelo próximo que couber.
- Pedido de semana gravada que encerrou e continua aberto volta para a fila (com aviso); o PCP pode adiantá-lo à mão.
- A fila é montada de novo quando mudam as regras (capacidades, dias sem produção ou proporções da semana).

## Agente autônomo (definido pela GFERRO em 10/12/2026)

- Depois de cada atualização do Nomus (e a cada 30 min), o agente de IA (Grok) escolhe em que dia entram os pedidos que
  esperam vaga, pelo prazo, aproveitamento da capacidade, rota/cor e valor a receber.
- Ele **só preenche vaga**: não muda quem já está programado, **não mexe em semana gravada**, não usa dia que já foi para
  o corte e não passa da capacidade de nenhum setor. O código confere isso, não só a IA.
- Pedido novo fica reservado para o agente por até **2 horas**; se ele não decidir (desligado, sem saldo na xAI, erro),
  vale a fila fixa. Pedido que não cabe num dia só também segue a fila fixa (que divide em dias).
- Liga e desliga na tela (Programação PCP > Agente IA), onde fica o histórico do que ele encaixou e por quê.

## Edição manual e semana gravada (07/12/2026)

- O PCP pode editar qualquer semana à mão, direto na tabela do dia: mudar a ordem de produção, transferir o pedido,
  dividir entre dias da semana (partes iguais), excluir e adicionar outro pedido da carteira.
- **Transferir** vale para qualquer dia de qualquer semana que não encerrou, do mês atual até 2 meses à frente. Entre
  semanas o pedido vai inteiro, e as semanas de origem e de destino ficam gravadas.
- A primeira edição (ou o botão "Gravar semana") **grava** a semana no banco do serviço; o Nomus não é alterado.
- Semana gravada **não é mais recalculada**. Os pedidos dela não entram em outra semana (e um pedido não pode estar em
  duas semanas gravadas que ainda não encerraram). "Voltar ao automático" apaga a gravação.
- Na edição manual **vale a decisão do PCP**: passar da capacidade de um setor é permitido, com aviso.
- Pedido tirado da semana volta para a fila e o agente pode colocá-lo numa semana ainda não gravada.
- Pedido gravado que saiu da carteira (entregue, cancelado, baixado) continua na semana, marcado e com aviso.
- **A receber por dia**: saldo dos pedidos no dia em que a carga sai; pedido dividido conta o saldo na última parte.

## Regra principal: encher a capacidade de cada dia (definida pela GFERRO em 08/12/2026)

- **Todo dia, de toda semana, deve usar o máximo possível da capacidade produtiva. Não se deixa espaço** enquanto
  houver pedido liberado que caiba. As outras regras (30/70, recebíveis, região) são preferências e não podem deixar
  setor ocioso.

## Bobina: 30 t por semana é referência, não limite

- 30.000 kg de bobina por semana = 9.375 m de chapa (30.000 ÷ 3,2 kg/m). Passar disso **não segura a programação**:
  a semana avisa para conferir o estoque.
- O consumo de cada pedido é o calculado pelas fórmulas de `04` (sanduíche = 2 chapas por m²; simples, semi e forro = 1).
  Por isso 9.375 m de chapa **não** é 9.375 m² de telha: uma semana de sanduíche faz cerca de metade da metragem de
  telha de uma semana de simples.
- Pedido sem produção na fábrica (revenda, forro PVC, acessório sem regra) não entra na programação. Serviço de pintura
  não consome bobina, mas ocupa pintura, expedição e logística e entra.

## Capacidade dos setores por dia (definida pela GFERRO em 07/12/2026)

| Setor | Capacidade por dia | O que conta |
|---|---|---|
| Corte | 1.500 m | toda telha (item que consome bobina) |
| Corte/Forro | 300 m | chapa forro das telhas forro (além da chapa de cima, que conta no Corte) |
| Pintura | 1.000 m | item com tinta, inclusive serviço de pintura |
| Colagem | 1.000 m | item com cola: sanduíche, semi e forro |
| Expedição | 1.500 m | tudo que sai produzido (telha e serviço de pintura) |
| Logística | 1.750 m | tudo que sai produzido (carrega no dia útil seguinte) |

- **Nenhum dia passa da capacidade de nenhum setor** na proposta automática.
- Cada dia é montado com a **combinação** de pedidos que mais ocupa os setores: mistura, por exemplo, sanduíche (enche a
  colagem) com telha simples (enche o resto do corte), mesmo que isso passe um pedido na frente de outro da fila.
- O primeiro pedido da fila entra sempre no dia, para pedido difícil de encaixar não ficar para trás.
- **Colagem (1.000 m) × corte (1.500 m)**: quando só restam telhas com colagem, o corte não passa de uns 67%. Só enche
  com mais pedidos de telha simples liberados.
- A logística (1.750 m) conta os mesmos metros da expedição (1.500 m), então não passa de uns 86%.
- Pedido maior que a capacidade de um dia em algum setor é **dividido em dias seguidos** e cada parte carrega no dia
  útil seguinte (entrega parcial). Se não houver dias seguidos livres na semana, o pedido inteiro fica para a próxima.

## Corte e pintura adiantam os próximos dias (definido pela GFERRO em 08/12/2026)

- Processo: corte → (pintura) → colagem → expedição. **O corte não precisa andar junto com a colagem.**
- Em cada dia, primeiro se faz o que é da produção do dia e ainda não foi feito; a folga recebe o serviço dos dias
  seguintes: **corte da telha**, **corte da chapa forro** (separado) e **pintura**.
- **Só se adianta dentro da mesma semana.** O que é cortado ou pintado numa semana é colado e expedido nela: não fica
  produto no chão esperando a outra. A única passagem é o corte de sexta para a segunda, que leva
  só o que é da segunda. Quando a semana não tem serviço para encher o setor, ele fica com folga.
- Só se pinta telha cortada em dia anterior. No corte adiantado, o que ainda vai ser pintado vem primeiro.
- A lista de produção de cada dia (colagem e expedição) não muda; o pedido aparece marcado com o dia em que foi cortado
  ou pintado. A **bobina do corte adiantado precisa estar disponível antes**.
- **O que foi mandado cortar não é cortado de novo.** O serviço guarda a lista de cada dia sozinho (mesmo que ninguém
  abra a tela), já na véspera, e considera feito o que está nela, ainda que o pedido mude de dia.
- O sistema supõe que a lista foi cumprida. Se algo não foi cortado, o pedido continua no dia de produção com a data do
  corte marcada, e o PCP precisa providenciar.
- Colagem, expedição e logística não adiantam: não se despacha o que não foi colado.
- Adiantar não cria serviço: o corte termina a carteira antes e fica parado até liberar pedido novo.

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

1. Carteira candidata: pedidos **Liberados**, nº ≥ 1.280, sem baixa local, que ocupam algum setor, ainda não programados
   em outra semana. Pedido parcial entra só com o saldo.
2. Monte a **fila de prioridade**: separe em novos e antigos, ordene cada grupo como acima e intercale mantendo no
   máximo 30% de antigos e pelo menos 70% com recebível enquanto houver pedidos dos dois tipos.
3. Pedido maior que um dia, quando chega a vez dele, é dividido em dias seguidos.
4. Para cada dia, escolha a combinação de pedidos da fila que **mais ocupa os setores** sem passar de nenhum. Entre
   combinações parecidas, prefira quem está antes na fila e as entregas em até duas regiões.
5. Adiante corte, corte da chapa forro e pintura onde sobrar capacidade (regra acima).
6. Gere os agrupamentos, o resumo, o uso dos setores e o material do dia com 10%, com os alertas (bobina acima da
   referência, proporções fora da regra, pedido dividido).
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
