# ADR-012 — Padronizar contratos com Zod/OpenAPI e um envelope único de erro, traduzindo SQLSTATE centralmente

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | `SPEC.md` §8.1, §8.3 · `AGENTS.md` §2.3, §4.4 |

## 1. Contexto
A versão atual devolve `{ error: '...' }` com status variados, valida à mão e não tem documentação de API. O front precisa reagir de forma diferente a sessão expirada, sessão revogada, conflito de revisão e falha do Auvo.

## 2. Decisão
**Toda rota declara schemas Zod de entrada e saída, o OpenAPI é gerado deles em `/docs`, e todo erro sai no envelope `{ error: { code, message, details?, requestId } }` com códigos estáveis.**

- **Validação e documentação:** `fastify-type-provider-zod` valida body, params, query **e respostas**; uma resposta fora do schema vira 500 e um log, em vez de vazar campos. Schemas reutilizáveis levam `.meta({ id })` e aparecem como componentes no OpenAPI.
- **Códigos estáveis:** listados em `shared/errors.ts` (`VALIDATION_ERROR`, `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `SESSION_REVOKED`, `FORBIDDEN`, `CSRF_INVALID`, `ORIGIN_NOT_ALLOWED`, `NOT_FOUND`, `CONFLICT`, `REVISION_CONFLICT`, `UNPROCESSABLE`, `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `UPSTREAM_ERROR`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR`). Novo código exige atualizar o `SPEC.md` §8.3.
- **Mensagens:** em PT-BR, para o usuário final, sem detalhe técnico. `details` traz dados estruturados seguros (campos inválidos, constraint, `upstreamStatus`).
- **Tradução de SQLSTATE** em `infra/db/pg-errors.ts`:

  | SQLSTATE | Resultado |
  |---|---|
  | `23505` | 409 |
  | `23503` | 409 |
  | `23502`/`23514`/`22P02`/`22001`/`22007`/`22008` | 400 |
  | `40001`/`40P01` | retry com backoff (`withSerializationRetry`), depois 503 |
  | `57014` | 503 |
  | conexão | 503 |

  Constraints conhecidas têm mensagem de negócio.
- **Erro inesperado:** 500 com mensagem genérica; stack e causa só no log, ligados pelo `requestId`.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Envelope próprio + Zod/OpenAPI (escolhida)** | Simples, estável, inclui `requestId` | Formato não padronizado por RFC | — |
| RFC 9457 (Problem Details) | Padrão | Mais campos do que o front usa; migração do formato atual maior | Pode ser adotado depois, mantendo `code` |
| Schemas OpenAPI escritos à mão | Controle | Diverge do código | Fonte única é requisito |

## 4. Consequências
**Positivas:** o front trata erros por `code`, não por texto; o contrato documentado é o que é validado.

**Negativas:** validar respostas tem custo de CPU (aceitável no volume interno).

## 5. Implementação e verificação
- `shared/errors.ts`, `infra/db/pg-errors.ts`, error handler global.
- Testes unitários de `mapPgError` por SQLSTATE; teste de contrato garante que `/docs/json` é válido e lista todas as rotas.
