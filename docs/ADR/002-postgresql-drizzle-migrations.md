# ADR-002 — Usar PostgreSQL 16 com Drizzle ORM e migrations SQL versionadas

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | [ADR-001](001-stack-e-arquitetura.md) · `SPEC.md` §7 · `AGENTS.md` §2.2, §4.3 |

## 1. Contexto
A versão Sites usa D1 (SQLite), com quase todos os dados em colunas `payload` de JSON textual, datas em `text`, booleanos em `integer` e nenhuma chave estrangeira. As rotas usam SQL cru; o Drizzle só gera migrations. O sistema vai rodar no servidor da empresa (ADR-011) e precisa de integridade referencial, consultas por período/cliente e transações confiáveis.

## 2. Decisão
**Usamos PostgreSQL 16 como banco único, Drizzle ORM para acesso tipado e drizzle-kit para gerar migrations SQL versionadas em `apps/api/migrations/`.**

- Schema declarado em TypeScript (`src/infra/db/schema/*.ts`) com `casing: 'snake_case'`.
- Convenções de nomes de `AGENTS.md §4.3` (`pk_`, `fk_<tabela>__<coluna>`, `uq_`, `ix_`, `ck_`).
- `jsonb` só para dados semiestruturados; campos filtrados viram colunas com índice.
- Enums como `varchar` + `CHECK` (evita `ALTER TYPE`).
- Datas em `timestamptz`; `revision` para concorrência otimista.
- Migrations são geradas, **revisadas no PR** e nunca editadas após o merge.
- Migrations rodam por comando dedicado antes do deploy (`db:migrate`), nunca no boot da aplicação.
- Pool `pg` com `statement_timeout` e `idle_in_transaction_session_timeout`.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **PostgreSQL + Drizzle (escolhida)** | SQL previsível e revisável; já usado no projeto; tipagem ponta a ponta | Menos automação que Prisma | — |
| PostgreSQL + Prisma | DX, client gerado | Engine binária, menos controle do SQL, reescrita do schema | Custo de migração sem ganho |
| PostgreSQL + Knex/SQL cru | Controle total | Sem tipagem do schema; mais código repetitivo | Perda de segurança de tipos |
| Manter SQLite/D1 | Zero migração | Concorrência limitada, preso à hospedagem | Contraria ADR-001 |

## 4. Consequências
**Positivas:** integridade com FKs e checks; índices para os filtros reais; transações para escrita + auditoria.

**Negativas:** a equipe opera PostgreSQL (backup, atualização, monitoramento); as migrations do D1 não são reaproveitáveis e o histórico recomeça em `0000_baseline`.

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Migration destrutiva acidental | Média | Alto | Revisão obrigatória do SQL; remoções em duas versões (DEVELOPER.md §5.1); backup antes de migrar |
| Renomeação gerada como drop + add | Média | Alto | Checklist de revisão; corrigir para `RENAME` |

## 5. Implementação e verificação
- CI roda `drizzle-kit check` e os testes de integração aplicam as migrations reais em PGlite.
- **Reavaliar** se surgir necessidade de réplicas de leitura ou particionamento (`audit_log`, `operations`).
