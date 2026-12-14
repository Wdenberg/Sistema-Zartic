# Teste de carga — 2026-12-11 (ensaio local, B11)

> **Máquina de desenvolvimento**, não o servidor: Docker Desktop no Windows 11, VM com 12 CPUs e 3,7 GiB; API em um processo Node 22 (pool de 10 conexões, 4 threads do libuv para o argon2). Os números servem para achar gargalos e comparar versões, não como capacidade do servidor. Repita no servidor antes do corte.

## Ambiente
- Pilha de produção (`docker-compose.yml` + `deploy/compose.prod.yml`), imagem `zartic360-api:1.0.0-b11`, PostgreSQL 16, Redis 7. O k6 2.4 (imagem `grafana/k6`) fala direto com a API pela rede `edge`, sem TLS nem proxy.
- Rate limit global aberto e `TRUST_PROXY` na sub-rede do ensaio, só durante o teste (o login varia o `X-Forwarded-For`).
- Massa fictícia ([k6/seed.sql](k6/seed.sql)), 126 MB de banco:
  - 1.501 clientes e 93.600 atendimentos: 36 meses com cerca de 2.500 por mês, mais um **cliente antigo** com 60 meses de histórico, 60 atendimentos por mês e ficha técnica (3.540 até nov/2026);
  - 100 mil registros de auditoria e 201 usuários.

## Resultado

### Carga esperada (vale para o RNF-07)
| Cenário | Taxa | Requisições | p50 | p95 | p99 | Meta | |
|---|---|---|---|---|---|---|---|
| Leituras paginadas (todas) | 30/s, 60 s | 1.800 | 12 ms | **127 ms** | 184 ms | < 300 ms | ✅ |
| Login (argon2id m=64 MiB, t=3) | 2/s, 60 s | 120 | 304 ms | **441 ms** | 479 ms | < 800 ms | ✅ |

Leituras por rota (p50 / p95, limite 50 por página):

| Rota | p50 | p95 |
|---|---|---|
| `GET /api/customers` | 8 ms | 14 ms |
| `GET /api/customers?q=…` | 10 ms | 20 ms |
| `GET /api/operations` (1ª página / 2ª página) | 34 / 35 ms | 69 / 68 ms |
| `GET /api/operations?from&to` (um mês) | 17 ms | 28 ms |
| `GET /api/operations?customerId` | 9 ms | 15 ms |
| `GET /api/admin/audit` (1ª página / 2ª página) | 107 / 104 ms | 185 / 195 ms |
| `GET /api/admin/users` | 9 ms | 15 ms |
| `GET /api/processes` | 8 ms | 14 ms |
| `GET /api/recruitment` | 7 ms | 14 ms |

A auditoria é a leitura mais lenta (100 mil linhas na organização), ainda com folga.

### Relatório do cliente antigo (`GET /api/reports/{customerId}`, uma pessoa por vez)
| Cenário | p50 | p95 | Referência | |
|---|---|---|---|---|
| Sem cache (período novo a cada pedido) | 3,86 s | **4,42 s** | 800 ms | ❌ |
| Com cache (mesmo período) | 29 ms | 44 ms | 300 ms | ✅ |
| Cliente comum (69 atendimentos), sem cache | 11 ms | 31 ms (máx. de 10) | 300 ms | ✅ |

- **A consulta não é o gargalo:** 38 ms no PostgreSQL (`EXPLAIN ANALYZE`, 3.540 linhas, 5 MB de jsonb). Um período de 10 dias, com resposta de 2 KiB, também leva cerca de 3 s.
- **O custo é o cálculo sobre o histórico inteiro** (`report.calculator.ts`, vínculo das OS): para cada tarefa, o laço percorre todas as outras tarefas (`previous`, retorno em até 30 dias) e todos os chamados (`tickets`), convertendo a data com fuso a cada par. Com 2.700 tarefas são cerca de 7 milhões de conversões, e o tempo cresce com o **quadrado** do histórico. Estimativa pela curva quadrática (3,86 s com 3.540): a referência de 800 ms estoura por volta de 1.600 atendimentos no histórico do cliente.
- Com cache, o mesmo relatório volta em 44 ms. O cache vale 10 min por período, então o problema aparece na primeira abertura de cada período e depois de cada sincronização do cliente.
- Resposta de um relatório de 12 meses do cliente antigo: 1,8 MB.

### Saturação (informativa)
| Cenário | Requisições | Vazão | p50 | p95 |
|---|---|---|---|---|
| Leituras, 20 usuários sem pausa, 30 s | 4.574 | ~150/s | 104 ms | 296 ms |
| Login, 8 usuários sem pausa, 30 s | 168 | ~5,6/s | 1,35 s | 2,98 s |

O login é limitado pelo argon2 (64 MiB por tentativa, no pool de 4 threads do libuv; ~300 ms por login sem fila). Na produção, o limite de 10/min por IP e o bloqueio por conta seguram o abuso antes disso.

## Conclusão e pendências
- **RNF-07 atendido** nas leituras paginadas e no login, na carga esperada.
- **Relatório de cliente com histórico longo fora da referência** (p95 4,4 s sem cache). O painel (`docs/TAREFAS-RESTANTES.md`, B11) previa "limitar o histórico (depende da decisão D2)". Há também uma correção que não muda o resultado: indexar os chamados por id e as tarefas por data uma vez, tirando o laço quadrático. A decisão fica com o mantenedor (pendência registrada no painel).
