# 06 — Roteirização de entregas

## O problema

Roteirizar é decidir **quais pedidos vão em qual caminhão, em que dia e em que ordem de paradas**, respeitando
capacidade do veículo, prazo do cliente, jornada do motorista e restrições de acesso — com o menor custo
(km, horas, viagens) e o maior nível de serviço (entrega no prazo, completa).

Na teoria é o **VRP** (vehicle routing problem) e variações:
- **CVRP**: com capacidade do veículo (peso, volume, comprimento).
- **VRPTW**: com janela de horário do cliente (ex.: obra recebe só de manhã).
- **VRP heterogêneo**: frota com caminhões diferentes (caminhonete, 3/4, toco, truck).
- **Multi-viagem**: o mesmo caminhão faz mais de uma saída no dia (rotas curtas de Sorocaba).

É um problema difícil (NP-difícil): use **heurísticas** boas e rápidas, não a "solução perfeita".

## Heurísticas que funcionam

1. **Agrupar primeiro, rotear depois (cluster-first, route-second)**: agrupe pedidos por **rota/região**
   (as 23 rotas da GFERRO abaixo) e dia; depois defina a ordem das paradas dentro do grupo.
2. **Varredura (sweep)**: a partir da fábrica, ordene os clientes pelo ângulo/direção e vá enchendo o caminhão.
3. **Economias de Clarke-Wright**: comece com uma ida-e-volta por cliente e junte as viagens que mais economizam
   km (economia = d(fábrica,A) + d(fábrica,B) − d(A,B)), até lotar o veículo.
4. **Vizinho mais próximo** para a ordem inicial das paradas e **2-opt** (desfazer cruzamentos trocando pares de
   trechos) para melhorar.
5. **Inserção mais barata**: pedido novo entra na rota onde aumenta menos o percurso, se couber.

## Regras de carga (telhas)

- **Comprimento manda**: telha de 6 m, 8 m, 12 m precisa de carroceria que comporte (com balanço permitido).
  Caminhonete/3/4 não leva telha longa. Confira comprimento máximo por veículo (ver `09`).
- **Peso**: telha simples pesa ~3,2 kg/m² por chapa (a mesma conta da bobina); sanduíche/forro ≈ 2 chapas + EPS.
  Some o peso da carga e respeite o PBT do veículo.
- **Volume/altura do fardo**: sanduíche e forro ocupam muito mais altura que simples (espessura do EPS).
  O limitante da sanduíche costuma ser volume, não peso.
- **Ordem de carregamento = inverso da ordem de entrega (LIFO na carroceria)**: o último cliente da rota vai no
  fundo; o primeiro a descarregar fica atrás/em cima. Telha longa embaixo, curta em cima; nunca peso sobre sanduíche.
- **Proteção**: telha pintada com separação/proteção entre fardos; fardos amarrados por obra (o cliente pediu
  fardos de 40 unidades para empilhadeira? — está na observação do pedido; leia sempre a observação).
- **Pedido completo**: o padrão é entregar o pedido inteiro; entrega parcial só combinada com o cliente.

## Prazo, janela e prioridade na rota

- A data da **carga** é a âncora: a produção do pedido tem de estar **produzida e conferida até o dia anterior**
  à carga (folga para expedição). Programe a produção para trás a partir da carga (ver `03`).
- Rota com poucos pedidos e prazo distante pode esperar consolidar (encher o caminhão) — **sem estourar prazo**.
- Pedido 70%+ pago com prazo de 7–10 dias úteis não espera consolidação: sai na primeira carga viável.
- Cliente com janela de recebimento/acesso restrito (obra, centro urbano com restrição de caminhão): anotar e
  respeitar; em SP capital há restrição de circulação de caminhão em horários/zonas (ZMRC) — use veículo VUC ou
  horário permitido.
- Cliente retira na fábrica (FOB): não entra na rota; entra na programação de expedição do dia combinado.

## Rotas da GFERRO (região de entrega pela cidade do cliente)

| Nº | Rota | Nº | Rota |
|---|---|---|---|
| 1 | Sorocaba e entorno (Sorocaba, Votorantim, Araçoiaba, Salto de Pirapora, Iperó...) | 13 | Grande SP Sul / ABC |
| 2 | Piedade / Pilar do Sul (Piedade, Pilar, Sarapuí, S. Miguel Arcanjo, Ibiúna, Tapiraí) | 14 | Baixada Santista |
| 3 | Tatuí / Itapetininga / Sudoeste (Tatuí, Boituva, Cerquilho, Tietê, Itapetininga, Itapeva, Botucatu...) | 15 | Vale do Ribeira |
| 4 | Porto Feliz / Itu (Porto Feliz, Itu, Salto, Cabreúva...) | 16 | Interior distante |
| 5 | São Roque / Alumínio | 17 | Interior distante / Nordeste |
| 6 | Jundiaí | 18 | Vale do Paraíba / Litoral Norte |
| 7 | Campinas / entorno | 19 | Rio de Janeiro |
| 8 | Limeira / Rio Claro / Piracicaba | 20 | Noroeste Paulista / S. J. Rio Preto |
| 9 | Bragança / Sul de Minas | 21 | Ribeirão Preto / Nordeste Central |
| 10 | Grande SP Oeste | 22 | Franca / Alta Mogiana |
| 11 | Grande SP Norte | 23 | Oeste Paulista |
| 12 | Grande SP Leste | | |

A lista completa cidade → rota está em `config/rotas-cidades.csv`; cidade fora da lista = "Sem rota" (pedir
para cadastrar). Rotas vizinhas podem ser combinadas numa viagem (ex.: 1 + 2, 3 + 2, 4 + 5 + 6, 10 + 11).

## Frequência e calendário de rotas (sugestão de política)

- Rotas próximas (1, 2, 4, 5): saídas **diárias ou em dias alternados**, multi-viagem com veículo menor.
- Regionais (3, 6, 7, 8, 10–13): **2 a 3 vezes por semana**, dias fixos por rota (o comercial promete prazo
  sabendo o dia da rota).
- Distantes (9, 14–23): **semanal ou por lotação**; avaliar frete terceirizado/transportadora quando a carga não
  completa o caminhão.
- Dia fixo por rota facilita: o PCP produz para a carga do dia, o cliente sabe quando chega, o caminhão sai cheio.

## Frota e equipe (cadastro atual do app de Entregas)

Caminhões ativos cadastrados: Caminhonete, "Preto", Mercedes 1113 Azul, 16-170, Constelha (os demais estão
inativos). Capacidade, comprimento útil de carroceria e restrições de cada um **ainda não estão cadastrados** —
ver `09`. Motoristas e caminhões vêm do app de Apontamento (aba Entregas).

## Custo e decisão de frete

- Custo da rota ≈ km × custo por km (diesel, pneu, manutenção) + horas do motorista + pedágio.
- **Ocupação** = carga ÷ capacidade (peso e volume). Abaixo de ~60% numa rota longa: consolidar mais ou terceirizar.
- **Custo por m² entregue** = custo da viagem ÷ m² entregues — compare rotas e decida consolidação.
- Frete cobrado do cliente (frete e outras despesas do pedido) ajuda a avaliar se a rota se paga.

## Saída esperada de uma roteirização

Para cada carga: data · veículo · motorista · rota(s) · lista de paradas **na ordem** (pedido, cidade, m², peso
estimado, observação de descarga) · ordem de carregamento (inversa) · ocupação estimada · horário previsto de
saída/retorno · pedidos que ficaram para a próxima carga e por quê.
