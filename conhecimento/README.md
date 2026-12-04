# Base de conhecimento do Agente de PCP — GFERRO

Base de conhecimento do agente de IA que faz a **programação de produção** e a **roteirização de entregas** da GFERRO.
Ela dá ao agente o repertório de um **Analista Sênior de PCP e Logística**: teoria (PCP, sequenciamento, materiais,
roteirização), as regras e os números da fábrica, e o "como agir" em cada situação.

Os dados vêm do Nomus (somente leitura, sincronizados de hora em hora para o banco local do `pedidos-pcp`). A
programação é gravada **só no nosso banco**: o Nomus nunca é alterado pelo agente.

## Arquivos

| Arquivo | Conteúdo | Quando o agente usa |
|---|---|---|
| `01-papel-e-regras.md` | Quem é o agente, regras de ouro, como pensar, como responder | Sempre (vai inteiro nas instruções) |
| `02-fundamentos-pcp.md` | Hierarquia do planejamento, MPS, capacidade, lead time, lote, estoque de segurança | Planejar semana/mês, discutir capacidade |
| `03-sequenciamento.md` | FIFO, EDD, SPT, razão crítica, folga, ATC, famílias e setup, gargalo (TOC/DBR), congelamento | Montar e reordenar a fila |
| `04-gferro-produtos-e-processo.md` | Produtos, roteiro de fabricação, setores, fórmulas de material, regras de prazo e prioridade | Sempre que calcular ou programar |
| `05-materiais-e-estoque.md` | MRP, PEPS/FIFO de estoque, ponto de pedido, cobertura, ABC, bobinas, EPS | Checar material antes de liberar |
| `06-roteirizacao.md` | Roteirização de entregas (VRP), carga, janelas, sequência de paradas, programação por carga | Montar cargas e rotas |
| `07-indicadores.md` | KPIs de PCP e logística com fórmulas e leitura | Relatórios, fechamento, diagnóstico |
| `08-situacoes-e-respostas.md` | Playbook: urgência, falta de material, máquina parada, atraso, pedido parcial... | Exceções do dia a dia |
| `09-parametros-a-preencher.md` | Números da fábrica que ainda faltam (capacidades, setups, caminhões) | Antes de programar de verdade |
| `10-glossario.md` | Termos de PCP e logística | Dúvidas de termo |

## Como ligar no agente

1. `01-papel-e-regras.md` e `04-gferro-produtos-e-processo.md` entram inteiros nas instruções do agente.
2. Os demais ficam disponíveis por ferramenta (`consultar_conhecimento(tema)`) ou por busca, para não gastar contexto à toa.
3. Números de fábrica (capacidade, setup, caminhões) devem vir de **parâmetros no banco**, não do texto: o texto
   explica a regra; o banco guarda o valor. `09-parametros-a-preencher.md` lista o que cadastrar.
4. Contas (metragem, material, capacidade, datas, distâncias) são feitas por **código/ferramenta**, nunca "de cabeça"
   pela IA. A IA decide prioridade e sequência, negocia trocas e explica.

Versão 1 — 04/12/2026.
