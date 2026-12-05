# ADR-007 — Registrar auditoria append-only na mesma transação da alteração

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | `SPEC.md` §6 · `AGENTS.md` §2.2, §4.5 |

## 1. Contexto
Hoje só alterações de acesso são auditadas (`system_access_audit`). O requisito pede auditoria das ações sensíveis com quem fez, o que mudou, quando e em que contexto. Auditoria gravada fora da transação pode registrar algo que não aconteceu, ou deixar de registrar o que aconteceu.

## 2. Decisão
**Toda ação sensível grava um registro em `audit_log` (append-only) dentro da mesma transação da alteração, com antes/depois redigidos e contexto da requisição.**

- **Campos:** organização, `actor_type` (`user`/`service`/`system`/`anonymous`), `actor_id`, `actor_name`, `action` (`<entidade>.<verbo_passado>`), `entity_type`, `entity_id`, `before`/`after` (jsonb, só os campos alterados), `request_id`, `ip`, `user_agent`, `created_at`.
- **Redação automática** de chaves que parecem segredo (`password`, `hash`, `token`, `secret`, `apiKey`, `sealed`, `cookie`…), além da responsabilidade do chamador de não enviá-los.
- **Contexto** (`request_id`, IP, user-agent) obtido via `AsyncLocalStorage`, sem acoplar o service ao HTTP.
- **Unidade de trabalho:** `uow.run(({ repo, audit }) => …)` garante a mesma transação.
- **Tentativas negadas de login** também são auditadas (ator `anonymous`).
- A aplicação não tem `UPDATE`/`DELETE` em `audit_log`. Em produção, o usuário de banco da aplicação recebe só `INSERT, SELECT` nessa tabela.
- A lista mínima de ações está em `SPEC.md §6`.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Tabela transacional (escolhida)** | Consistência garantida; consulta simples | Cresce sem limite | — |
| Triggers no banco | Não depende do código | Sem contexto (ator, request id); difícil de manter | Perde o "quem" e o contexto |
| Eventos assíncronos/fila | Desacopla | Pode divergir da mudança real | Consistência é requisito |
| Só logs de aplicação | Barato | Sem consulta estruturada; retenção incerta | Insuficiente para prestação de contas |

## 4. Consequências
**Positivas:** trilha confiável e consultável por administradores (`GET /api/admin/audit`).

**Negativas:** escrita extra por ação; crescimento da tabela (índices por organização/data e entidade; particionamento futuro).

## 5. Implementação e verificação
- `modules/audit/audit.service.ts`; tabela `audit_log`.
- Testes: rollback da operação remove a auditoria; segredos redigidos; `diff` grava só os campos alterados.
- **Reavaliar** retenção e particionamento quando `audit_log` passar de ~10 milhões de linhas.
