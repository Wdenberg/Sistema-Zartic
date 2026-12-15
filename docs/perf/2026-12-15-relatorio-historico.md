# Relatório do cliente com histórico longo (D2), 2026-12-15

**Resultado:** o relatório sem cache do cliente antigo caiu de **2,1 s para 0,33 s** (p50). O p95 caiu de 2,2 s para 0,48 s. A medição foi no mesmo ambiente e com a mesma massa, antes e depois da correção. A referência de 800 ms do [ensaio de 2026-12-11](2026-12-11-ensaio-local.md) foi atendida. O resultado do cálculo não mudou.

## O que mudou

- **Decisão D2 do mantenedor:** o relatório carrega o histórico inteiro do cliente, como a versão Sites, com cache.
- **Vínculo das OS** (`report.calculator.ts`):
  - os chamados do cliente ficam indexados por número e por tarefa;
  - as tarefas anteriores em até 30 dias são uma faixa da lista em ordem de data;
  - cada data é convertida no fuso uma vez por cálculo.
  Antes, cada tarefa percorria todas as tarefas e todos os chamados do histórico.
- **Cache:**
  - período encerrado: 24 h, ou até o prazo da próxima ação aberta;
  - período em curso: 10 min, como antes.
  - A versão dos dados agora vale para a organização inteira, então a sync de uma competência antiga também invalida os relatórios seguintes (`docs/spec/relatorios.md`, seção Cache).

## Ambiente

Máquina de desenvolvimento (Windows):
- API em `tsx` com `NODE_ENV=development` e cache em memória;
- PostgreSQL 16 descartável no Docker, com a massa fictícia de [k6/seed.sql](k6/seed.sql): 1.501 clientes e 93.600 atendimentos, entre eles o "Cliente Fictício Antigo", com 60 meses e 3.600 atendimentos.

Não é o ambiente do ensaio de 2026-12-11 (pilha de produção no Docker, 3,86 s de p50 antes da correção). Por isso a comparação vale entre as duas rodadas abaixo, com a API reiniciada entre elas.

**Método:**
- uma pessoa, em sequência: `GET /api/reports/{cliente antigo}` para 12 períodos de 12 meses diferentes entre si, o que dá 12 leituras sem cache;
- depois, 10 leituras do mesmo período, com cache;
- a rodada "antes" usou o `report.calculator.ts` da `Developer` (`97ffa63`) sobre o restante do código novo.

| Rodada | Sem cache p50 | Sem cache p95 | Com cache p50 | Com cache p95 | Resposta |
|---|---|---|---|---|---|
| Antes (`97ffa63`) | 2.135 ms | 2.229 ms | 18 ms | 40 ms | 1,6 MB |
| Depois | 326 ms | 479 ms | 20 ms | 47 ms | 1,6 MB |

O p95 de 479 ms é a primeira leitura depois de subir a API, ainda sem o código otimizado pelo V8. As outras 11 ficaram abaixo de 400 ms.

**No processo**, só o cálculo (`analyze`) sobre os 3.600 atendimentos no formato do `seed.sql`: de cerca de 2,1 s para 0,2 s.

## Mesmo resultado

- `analyze` antigo e novo devolveram a mesma análise, em JSON idêntico:
  - na massa do ensaio;
  - em 2.000 históricos gerados, 1.720 deles com vínculo por chamado, referência ou retorno provável.
  Os históricos gerados têm datas empatadas, datas sem fuso, tarefas sem data, pontos a exatamente 30 dias e chamados ligados das duas formas.
- O teste `report.calculator.test.ts` ("índice do vínculo das OS") repete essa comparação no repositório: 300 históricos gerados contra os filtros antigos, mais o limite de 30 dias. Os testes golden da versão Sites continuam verdes.

## Pendente

- Repetir no servidor real, com a pilha de produção (painel, seção 5, "Repetir o teste de carga").
