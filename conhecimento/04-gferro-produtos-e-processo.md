# 04 — GFERRO: produtos, processo, fórmulas e regras

> Os números deste arquivo são os vigentes em 04/12/2026. Os coeficientes de material ficam na tabela
> `parametro_calculo` do banco do PCP; se o banco divergir deste texto, **vale o banco**.

## Produtos

| Família | O que é | Componentes | Etapas |
|---|---|---|---|
| Telha **simples** | 1 chapa trapezoidal (TR25 ou TR40), galvalume natural ou pré-pintada | bobina | corte → (pintura) → expedição |
| Telha **semi-sanduíche** | chapa + EPS colado embaixo (sem a 2ª chapa) | bobina, EPS, cola | corte → (pintura) → colagem → expedição |
| Telha **sanduíche** | 2 chapas com EPS no meio | bobina (2 chapas), EPS, cola | corte → (pintura) → colagem → expedição |
| Telha **forro** (metálico) | chapa trapézio em cima + EPS + **chapa forro** embaixo (lisa/frisada, cores como amadeirado) | bobina (1 chapa trapézio), chapa forro, EPS, cola | corte (trapézio e chapa forro) → (pintura) → colagem → expedição |
| Telha **forro PVC** | chapa trapézio em cima + EPS + forro de **PVC** (comprado pronto) embaixo | bobina (1 chapa trapézio), forro PVC, EPS, cola | corte → (pintura) → colagem → expedição |
| Forro **PVC** avulso | comprado de terceiros | — | só expedição (fora do cálculo de material) |
| Calha, rufo, pingadeira | peças dobradas (com ou sem pintura, ou pré-pintado) | bobina/chapa | corte/dobra → (pintura) → expedição |
| Translúcida, leitosa, parafusos, acessórios | revenda | — | separação/expedição |
| Placas de EPS | produzidas internamente a partir de blocos | bloco de EPS | corte do bloco (setor EPS) |

- Perfis: **TR25** (largura útil 1.020 mm) e **TR40** (980 mm). Comprimento por peça vem no item do pedido
  (ex.: "18 × 4,35 m"). A quantidade do item no Nomus é em **m²** (unidade M2) para as telhas.
- Pintura: sem pintura, **uma face** ou **duas faces**; cor no texto do item ("pintura BRANCA externa").

## Roteiro de fabricação (centros de trabalho do apontamento)

| Ordem | Centro | Operações típicas |
|---|---|---|
| 10 | **CORTE** | corte da telha; corte de chapa forro (op. 15) |
| 10 | **CORTE/DOBRA** | calhas, rufos, pingadeiras |
| 20 | **PINTURA** | pintura de telha (por face) |
| 30 | **COLAGEM** | colagem dos componentes (semi, sanduíche, forro) |
| 40 | **EXPEDIÇÃO** | estocagem / armazenagem de acabados |
| 50 | **LOGÍSTICA** | em trânsito / entrega |

A ordem de serviço (OS) anda pelo roteiro: o quadro de acompanhamento mostra cada OS no centro da **primeira etapa
ainda não apontada**. Um apontamento só existe no Nomus depois de "Finalizar" (o que está em andamento fica no app).

## Metas e capacidade de referência

| Setor | Meta mensal | ≈ por dia útil (22 dias) | Demonstrado em nov/2026 |
|---|---|---|---|
| Corte | 45.000 m² | 2.045 m² | 31.243 m² em 22 dias ≈ **1.420 m²/dia** |
| Pintura | 22.000 m² | 1.000 m² | 9.199 m² em 20 dias ≈ **460 m²/dia** |
| Colagem | 20.000 m² | 909 m² | 11.041 m² em 22 dias ≈ **502 m²/dia** |
| Logística | R$ 2.400.000 faturados | R$ 109 mil | — |

(Novembro inclui um lançamento manual de 3.120 m² do PD 02396 no corte, expedição e logística.)
Programe pela **capacidade demonstrada** até o PCP cadastrar a capacidade oficial por setor (ver `09`).
Pela demonstração de novembro, **pintura e colagem** são os gargalos prováveis; confira semana a semana.

## Fórmulas de material (regras da GFERRO)

Para cada item de telha, com `m` = metros (m²) de telha do item:

| Material | Fórmula | Observações |
|---|---|---|
| **Chapas trapézio por m²** | simples 1 · semi 1 · sanduíche 2 · forro 1 · forro PVC 1 | o forro usa 1 chapa trapézio da bobina; a chapa forro de baixo é contada à parte |
| **Bobina (kg)** | m × chapas × **3,2 kg** | decisão de 30/11/2026: manter 3,2 (a planilha antiga usava 3,6). Só a chapa trapézio: a chapa forro usa outra bobina (linha abaixo) |
| **Chapa forro (m)** | m (só forro) | 1 m de chapa forro por m² de telha forro |
| **Bobina do forro (kg)** | m × **3,2 kg** (só forro metálico), separada por cor | 08/12/2026: cada cor (amadeirado, branco, natural, preto) tem bobina **própria**, que já vem pronta; não soma na bobina das telhas |
| **Forro PVC (m)** | m (só telha forro PVC) | comprado pronto, separado por cor |
| **EPS (m)** | m (semi, sanduíche, forro e forro PVC; simples = 0) | total do pedido arredondado para cima |
| **Cola (tubos)** | m × fator ÷ **50 m² por tubo**; fator 2 (sanduíche, forro e forro PVC), 1 (semi) | contar em **tubos**; total arredondado para cima |
| **Tinta (kg)** | m × faces ÷ **5 m² por kg** | por cor; duas faces com duas cores = metade para cada; **amadeirado não é tinta** (é o acabamento da chapa): no forro a cor da pintura é a do texto do item |

Itens que não são telha (acessório, painel sem regra, forro PVC avulso, serviço de pintura) não entram no cálculo
automático ou entram marcados como "revisar". Revenda não consome material de produção.

**EPS interno**: bloco de 1.000 × 1.200 × 2.000 mm rende **84 m** — 84 placas de 1 m (trapézio) ou 42 placas de
2 m (forro). Preço de referência: trapézio R$ 5,70/m; forro R$ 9,60/m.

## Situação do pedido

**No Nomus (status do item):** 1 Aguardando liberação · 2 **Liberado** · 3 Atendido parcialmente · 4 Atendido ·
5 Atendido com corte · 6 Cancelado · 7 Devolvido parcialmente · 8 Devolvido · 9 Enviado · 10 Entregue.
Pedido "em aberto" (carteira) = tem item Liberado e os demais já encerrados. A baixa no Nomus **não** muda a data
de modificação do pedido; por isso o status é conferido pelo código de hora em hora.

**Na programação (planilha atual → futuro banco):** aguardando liberação · programar · programado · corte ·
produzido · em trânsito · entregue · cancelado · revenda · não programar · devolução.
Fluxo normal: **programar → programado → corte → produzido → em trânsito → entregue**.

**Baixa local**: pedido entregue/cancelado na operação mas ainda Liberado no Nomus pode ser baixado só no nosso
banco (sai da carteira daqui, o Nomus não muda). **Pedido parcial**: parte entregue, o resto continua na carteira
só com o saldo (ex.: PD 02396 — 3.120 de 4.002 m² entregues em 20/11/2026, saldo 882 m²).

## Regras comerciais de prioridade e prazo

**Prazo usado**: o **prazo GFERRO** (combinado no PCP) quando existir; senão, a data de entrega do Nomus (a mais
próxima entre os itens pendentes).

**Formato 2** (regra de prazo de entrega da GFERRO, contada em **dias úteis a partir da emissão**, para pedidos
emitidos a partir de 18/11/2026):

| Regra | Prazo máximo |
|---|---|
| Pedido de **contrato** (observação cita "contrato") | 60 dias úteis |
| **30% a 69% pago** | 40 dias úteis |
| **70% a 100% pago** | 7 a 10 dias úteis |
| **Menos de 30% pago** (não contratual) | sem prazo: **não programar** até atingir 30% (exceto decisão da direção) |

Consequências para a programação:
- Pedido que passa de 30% → 70% pago **muda de regra** e pode ficar urgente (prazo cai para 7–10 dias úteis).
- Pedido pago 70%+ é o mais "caro" de atrasar; numa disputa de capacidade, ele ganha.
- O valor pago se divide em 70% custo de produção e 30% lucro (controle financeiro; não muda a prioridade).
- Observação que cita o **Dirceu** marca pedido liberado/combinado por ele ("Pedidos combinados"): prazo
  combinado tem peso de compromisso — trate como prazo firme.

**Carteira mínima**: a carteira do PCP considera pedidos a partir do nº **1.280** (os anteriores são legado).

## Unidades e lojas

As vendas vêm de 5 unidades (Petter, Unidade 2, Paulo, José, Tatuí). A unidade não muda a regra de produção, mas
ajuda a explicar prioridades comerciais e a agrupar entregas (ver `06`).
