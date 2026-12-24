# ADR-009 — Usar Redis em cache-aside com TTL curto e invalidação explícita pelo escritor

| Campo | Valor |
|---|---|
| **Status** | Aceito · parcialmente substituído pelo [ADR-019](019-artigos-no-banco.md) nos artigos |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | `SPEC.md` §9 · `AGENTS.md` §4.6 · [ADR-004](004-sessao-jwt-refresh-cookies.md) |

## 1. Contexto
Toda requisição autenticada precisa do status e das permissões atuais do usuário. A visão geral e os relatórios agregam muitos registros. Revogação de sessão e rate limit precisam de estado compartilhado se houver mais de uma instância.

## 2. Decisão
**Usamos Redis 7 como cache cache-aside atrás da porta `Cache`, sempre com TTL explícito, e invalidação feita por quem escreve o dado, após o commit.**

- Chaves e TTLs centralizados em `CacheKeys`/`CacheTtl`, versionados (`:v1:`) para invalidação em massa por deploy.

| Dado | TTL | Invalidação |
|---|---|---|
| Principal do usuário | 60 s | Salvar usuário, aceitar convite, suspender |
| Revogação de sessão | = TTL do access | Escrita em logout/reuso/suspensão |
| Visão geral | 60 s | Importação, sync |
| Agregados de relatório | 10 min | Sync do período, revisão, notas |
| Catálogos/artigos | memória do processo | Deploy |

- **Falha de cache nunca derruba a requisição:** leitura falha → busca no banco; escrita ou invalidação falha → log de aviso (o TTL curto limita a janela).
- O rate limit usa o mesmo Redis em produção.
- Em dev/test sem `REDIS_URL` usa-se `MemoryCache`; em produção `REDIS_URL` é obrigatória (validada no boot).
- Não cachear dados com segredo. O JWT do Auvo fica em memória do processo (uma instância); se houver várias réplicas, reavaliar (cifrado no Redis).

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Redis cache-aside (escolhida)** | Compartilhado entre instâncias; também atende rate limit e revogação | Mais um serviço | — |
| Só cache em memória | Zero infra | Inconsistente com múltiplas instâncias; revogação não compartilhada | Não escala |
| Sem cache | Simples | Consulta de principal a cada requisição | Custo desnecessário |
| Materialized views | Agregados no banco | Refresh pesado e acoplado | Prematuro |

## 4. Consequências
**Positivas:** autorização barata por requisição; agregados rápidos.

**Negativas:** risco de dado desatualizado até o TTL se a invalidação falhar; mais um serviço a operar.

## 5. Implementação e verificação
- `infra/cache/cache.ts`. Testes com `MemoryCache` e relógio controlado: expiração e invalidação após escrita.
