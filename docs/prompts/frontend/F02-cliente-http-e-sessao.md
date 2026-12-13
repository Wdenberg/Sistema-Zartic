# F02 — Cliente HTTP único, tipos do OpenAPI e sessão

**Pré-requisitos:** F01
**Leitura obrigatória do agente:** `SPEC.md` §8.1–8.3 e os endpoints de autenticação em `docs/spec/identidade.md`; ADR-004, 005, 012, 013

---

## Prompt

Crie a camada única de acesso à API em `apps/web/src/api/` e faça os três `api()` legados usarem-na:
1. **Tipos (ADR-013 §2.4):** a API versiona o próprio OpenAPI num arquivo gerado por teste a partir de `GET /docs/json`, como já faz com `docs/security/rotas-escopos.md`. O script `gen:api` do front roda `openapi-typescript` sobre esse arquivo e grava `src/api/schema.d.ts`. Comite os dois. A CI falha se algum deles estiver desatualizado.
2. **`client.ts`:**
   - um `openapi-fetch` criado com um `fetch` de sessão próprio, que faz tudo o que vem abaixo. Só `src/api/` chama `fetch` (regra de lint no resto de `src/`);
   - `credentials: 'include'` e `cache: 'no-store'`;
   - em métodos não seguros, header `X-CSRF-Token` com o valor do cookie CSRF (nome com e sem prefixo `__Host-`, conforme o ambiente) ou do `csrfToken` em memória;
   - `X-Request-Id` gerado por chamada;
   - erro tipado `ApiError { status, code, message, details, requestId }` a partir do envelope.
3. **Renovação:**
   - em `401 TOKEN_EXPIRED`, um único `POST /api/auth/refresh` compartilhado (single-flight) por todas as chamadas pendentes, e depois repete a original **uma** vez;
   - em `409` com `details.reason === 'refresh_race'`, repete a original;
   - em `SESSION_REVOKED`/`UNAUTHENTICATED` no refresh, emite o evento `session:ended` e redireciona para o login.
   - Uploads (`FormData`) não definem `Content-Type`.
4. **Mensagens:** `message` da API em toasts. Mostre `requestId` em "detalhes" para suporte. Nunca mostre stack nem dados técnicos.
5. Adapte `internal.js`, `processes.js` e `recruitment.js` para delegar ao cliente novo (ponte global `window.ZarticApi` enquanto forem legados), sem mudar ainda os caminhos.

### Testes (Vitest, `fetch` falso)
- Single-flight com 5 chamadas simultâneas gera 1 refresh.
- Repetição única.
- CSRF presente em POST e ausente em GET.
- Parse do envelope de erro.
- `session:ended` disparado.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
