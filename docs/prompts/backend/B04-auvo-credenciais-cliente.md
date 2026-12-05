# B04 — Integração Auvo: cliente HTTP, credenciais e pré-visualização

**Pré-requisitos:** B03
**Leitura obrigatória do agente:** `SPEC.md` RF-23, RF-30, RN-22, RN-23, RN-28, §8.6; legado `lib/auvo.ts`, `lib/secret-vault.ts`

---

## Prompt

1. Porte `lib/auvo.ts` para `src/modules/integrations/auvo/auvo.client.ts` **preservando o comportamento**:
   - allowlist de caminhos (`/v2/customers`, `/v2/tickets`, `/v2/tasks`, `/v2/tasks/{id}`), sendo `POST /v2/login` o único não-GET;
   - paginação com detecção de página repetida;
   - renovação do JWT 2 min antes de expirar e uma única nova tentativa em 401;
   - tratamento de 403/429;
   - `AuvoError` com diagnóstico.
   Mudanças:
   - `fetch` e relógio injetados;
   - timeout por `AbortSignal.timeout`;
   - header `X-Request-Id` propagado do contexto;
   - métricas `auvo_requests_total{resource,status}` e `auvo_request_duration_seconds{resource}`;
   - limite de páginas configurável (padrão 40).
   O cache do JWT fica em memória do processo, com chave por organização.
2. **Credenciais**:
   - `GET /api/integrations/auvo` (`integrations:view`) → `{ configured, testedAt }`;
   - `PUT /api/integrations/auvo/credentials` (`integrations:edit`) `{ apiKey, apiToken }`: testa login + `GET /v2/customers` (1 página) **antes** de salvar, cifra com `infra/crypto/vault.ts` (AAD organização + `auvo`) em `connection_secrets` e audita `auvo.credentials_configured` sem valores.
   - Credenciais nunca aparecem em respostas, logs ou erros.
3. `POST /api/integrations/auvo/customers-preview` (`integrations:edit` ∧ `customers:edit`): lista os clientes do Auvo normalizados no formato de importação do B03, sem gravar nada.
4. Erros do Auvo → 502 `UPSTREAM_ERROR` com `details: { resource, upstreamStatus }` e mensagem em PT-BR.

### Testes obrigatórios
Cliente Auvo com `fetch` falso:
- paginação e página repetida;
- renovação em 401, uma única vez;
- 429;
- caminho fora da allowlist é rejeitado sem chamada de rede;
- `seal`/`unseal` com o AAD correto e falha com AAD de outra organização.
Nenhum teste chama a API real.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
