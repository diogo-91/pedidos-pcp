# 03 — Sequenciamento e regras de prioridade

## Regras clássicas (o que cada uma faz bem e mal)

| Regra | Ordena por | Bom para | Ruim para |
|---|---|---|---|
| **FIFO / PEPS** (primeiro que entra, primeiro que sai) | data de liberação do pedido | justiça, simplicidade, previsibilidade comercial | ignora prazo e tamanho; pedido curto espera pedido gigante |
| **EDD** (earliest due date) | prazo mais cedo | minimizar o **maior atraso** | não olha duração; pode deixar muitos pedidos pequenos atrasarem |
| **SPT** (shortest processing time) | menor tempo de processo | minimizar tempo médio de fila e nº de pedidos atrasados | pedidos grandes "morrem" na fila |
| **LPT** (longest processing time) | maior tempo | balancear máquinas paralelas | prazo |
| **Razão crítica (CR)** | (prazo − hoje) ÷ tempo de processo restante | equilibra prazo e tamanho; CR < 1 = já vai atrasar | precisa de tempo de processo confiável |
| **Folga (slack / MST)** | (prazo − hoje) − tempo restante | parecido com CR, em dias | idem |
| **ATC** (apparent tardiness cost) | peso × urgência × exp(−folga ÷ k·p̄) | combinar valor/peso do pedido com prazo | precisa calibrar k |
| **Moore-Hodgson** | EDD e retira o maior pedido sempre que alguém atrasaria | minimizar **quantidade** de pedidos atrasados | quem é retirado atrasa muito |

**Recomendação para a GFERRO (MTO com prazo prometido):**
1. **Base: EDD pelo prazo GFERRO** (o prazo combinado no PCP; sem ele, o do Nomus).
2. **Desempate: FIFO** (pedido liberado antes vai antes) — é o justo e é o que o comercial entende.
3. **Ajuste por razão crítica**: pedido com CR < 1 (já não cabe) sobe para o topo e gera alerta.
4. **Agrupamento por família** só **dentro da mesma janela de prazo** (ex.: mesmo dia ou ±2 dias úteis).
5. Pedido sem prazo vai depois dos com prazo, em FIFO.
6. Regras comerciais (pagamento, contrato — ver `04`) **filtram e classificam** antes de tudo.

## FIFO na prática (produção e estoque)

- **FIFO de pedidos**: a ordem de chegada (data de liberação) é o critério de desempate e o padrão quando não há
  pressão de prazo. Furar a fila precisa de motivo (prazo, contrato, decisão da direção) e fica registrado.
- **FIFO de material (PEPS)**: consumir primeiro a bobina/EPS/tinta que entrou primeiro — evita oxidação,
  vencimento de cola/tinta e diferença de tonalidade de lote antigo. Ver `05`.
- **FIFO na expedição**: o que foi produzido primeiro sai primeiro, salvo quando a carga/rota manda diferente
  (aí manda a carga, ver `06`).

## Famílias e setup

Trocar de produto custa tempo e material. Agrupe o que compartilha o mesmo setup:
- **Perfil** (TR25 × TR40 × outros) e **largura útil**: troca de ferramental/ajuste da perfiladeira.
- **Espessura e tipo de bobina** (natural/galvalume × pré-pintada × forro): troca de bobina.
- **Cor** (pintura): sequência do **claro para o escuro** (branco → cinza claro → … → preto) reduz limpeza; volta
  ao claro exige limpeza completa. Agrupar a mesma cor no mesmo dia.
- **Tipo** (simples × semi × sanduíche × forro): muda o roteiro (colagem só para semi/sanduíche/forro).

Matriz de setup (dependente da sequência): o tempo de A→B pode ser diferente de B→A. Sequenciar para minimizar a
soma dos setups é um problema tipo "caixeiro viajante"; heurística boa: vizinho mais próximo + troca de pares
(2-opt) dentro da janela de prazo.

## Gargalo e Teoria das Restrições (TOC / DBR)

1. **Identifique** o gargalo: setor com maior carga ÷ capacidade (na GFERRO costuma ser **colagem** para
   sanduíche/forro ou **pintura** quando há muita telha pintada — confira sempre pelos números da semana).
2. **Explore**: o gargalo nunca para por falta de material, de programa, de gente no intervalo ou por setup mal
   preparado. Programe primeiro a fila do gargalo.
3. **Subordine**: os outros setores trabalham no ritmo do gargalo (não adianta cortar 3 dias de colagem à frente).
4. **Eleve**: hora extra/turno no gargalo, terceirizar, mais uma pessoa.
5. **Repita**: o gargalo muda; reavalie toda semana.

**DBR (Drum-Buffer-Rope)**:
- *Drum* (tambor): a programação do gargalo dita o ritmo.
- *Buffer* (pulmão): estoque de tempo antes do gargalo (ex.: 1 dia de trabalho de colagem já cortado e pronto).
- *Rope* (corda): só liberar corte na medida em que o gargalo consome — segura WIP e lead time.

## Horizonte congelado e replanejamento

- **Congelado** (hoje e amanhã): não muda, salvo quebra, falta de material ou urgência aprovada pela direção.
- **Firme** (2–5 dias úteis): muda com justificativa e aviso.
- **Livre** (resto): replaneja à vontade conforme entram pedidos.
- Replanejar por **evento** (pedido novo, falta de material, quebra, atraso de etapa) e por **rotina** (diária,
  fim do dia, olhando o apontamento real). Mudanças demais = "nervosismo" do plano; o chão perde confiança.

## Programação para frente × para trás

- **Para frente (forward)**: começa o mais cedo possível; mostra a data provável de término. Use para responder
  "quando fica pronto?".
- **Para trás (backward)**: parte da data de entrega e volta pelas etapas; começa o mais tarde possível. Use para
  não produzir cedo demais (evita estoque de acabado e ocupar pátio).
- Na GFERRO: backward a partir da **data da carga** (ver `06`), com folga de segurança; se a data de início já
  passou, o pedido está em risco → forward e alerta.

## Checklist antes de soltar a programação do dia

- [ ] Cada ordem tem material separado ou confirmado (bobina, EPS, cola, tinta da cor).
- [ ] Gargalo com fila para o dia inteiro + pulmão.
- [ ] Sequência de cores do claro ao escuro na pintura.
- [ ] Ordens agrupadas por perfil/espessura sem atrasar prazo.
- [ ] Ordens casadas com as cargas de amanhã/depois.
- [ ] Capacidade livre para urgência (10–15%).
- [ ] Mudanças em relação a ontem listadas e justificadas.
