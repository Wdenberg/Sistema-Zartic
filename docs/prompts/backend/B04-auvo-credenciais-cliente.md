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


## Relatório de entrega

O B04 está implementado, testado e commitado em feat/auvo-credentials (commit f425c73, criada a partir de feat/customers), no worktree .claude/worktrees/b04. Não houve push porque não há remoto configurado.

1. Resumo

- O cliente Auvo da versão Sites foi portado para apps/api com as mesmas regras:
  - só os caminhos permitidos, e o único POST é /v2/login;
  - o token do Auvo é renovado 2 min antes de expirar, e um 401 gera no máximo uma nova tentativa;
  - página repetida interrompe a leitura, com limite padrão de 40 páginas.
- fetch, relógio e métricas entram por injeção. Cada chamada tem timeout de 15 s e leva o X-Request-Id da requisição.
- Toda falha do Auvo vira 502 UPSTREAM_ERROR, com details: { resource, upstreamStatus } e mensagem em PT-BR.
- Rotas novas:
  - GET /api/integrations/auvo devolve { configured, testedAt };
  - PUT /api/integrations/auvo/credentials testa login e uma página de clientes antes de gravar. Grava cifrado com a organização e auvo como AAD e audita auvo.credentials_configured sem valores;
  - POST /api/integrations/auvo/customers-preview devolve os clientes no formato da importação do B03, sem gravar nada.
- Typecheck e lint passam. Na suíte completa, 389 testes passam e 12 são pulados: os de S3 (sem as variáveis S3*TEST*\*) e os só-POSIX no Windows, já pulados antes do B04.
- Desliguei de propósito a allowlist, a margem de 2 min e a repetição única em 401, um de cada vez. Os testes falharam nos três casos, então pegam essas regressões.

2. Arquivos

Criados em apps/api/:

- src/modules/integrations/auvo/: auvo.client.ts, auvo.gateway.ts, auvo.customers.ts, auvo.repository.ts, auvo.service.ts, auvo.routes.ts, auvo.schemas.ts
- testes unitários: auvo.client.test.ts, auvo.customers.test.ts, auvo.service.test.ts e src/infra/crypto/vault.test.ts
- test/fakes/auvo.ts (um Auvo falso), test/fakes/auvo-uow.ts e test/integration/auvo.test.ts

Alterados:

- src/app.ts: monta o módulo; auvoFetch é injetável.
- src/infra/crypto/vault.ts: porta SecretVault.
- src/infra/observability/metrics.ts: duas métricas novas do Auvo.
- test/integration/helpers.ts: por padrão, qualquer chamada ao Auvo falha nos testes.
- SPEC.md: versão 0.7.0.

3. Decisões que não estavam na documentação (todas registradas no SPEC)

- Todo erro do Auvo vira 502, como o prompt pede, inclusive credencial inválida (o legado usava 400, 401, 429 ou 503).
- Credencial não configurada → 422. Não portei o fallback do legado para as variáveis de ambiente AUVO_API_KEY/AUVO_API_TOKEN, que não existem na API nova.
- Cofre que não abre → 503, com um log que registra só o tipo do erro.
- Formato da pré-visualização: { customers, count }. Pode trazer até 4000 itens; o front importa em lotes de até 1000.
- Textos longos do Auvo são cortados na pré-visualização, como no legado, para a importação aceitar os itens. O B03 recusa texto longo quando ele vem do usuário.
- Limite de 10 requisições por minuto por IP no PUT e na pré-visualização, porque as duas chamam o Auvo.
- Cache do token por organização, conferindo também um hash da credencial: trocar a credencial descarta o token antigo. O teste de credencial usa uma sessão separada, como no legado.
- Credencial: a última gravação vence, sem controle de revision, porque a troca é sempre do valor inteiro.
- Caminho fora da allowlist → 500 (erro de programação, não entrada do usuário). O legado respondia 400.
- Auditoria: entityType: integration, entityId: auvo, after: { testedAt, replaced }.

4. Checklist do AGENTS.md §6

Build e qualidade

- ✅ typecheck sem erros
- ✅ lint sem erros
- ✅ testes verdes: 64 unitários e 12 de integração novos
- ✅ sem console.log, any ou TODO

Segurança

- ✅ config.access com o menor escopo em cada rota; só usuários, sem contas de serviço.
- ✅ Toda consulta filtra pelo organization_id do principal, com teste de isolamento entre organizações.
- ✅ Credenciais nunca aparecem em resposta, auditoria, log, URL ou mensagem de erro, e os testes conferem isso.
- ✅ Corpo validado por Zod (strictObject, até 2000 caracteres), e as respostas também têm schema.

Banco

- N/A migration: a tabela connection_secrets já existia.
- N/A nomes de constraints e índices: nenhum novo.
- ✅ A gravação e a auditoria ficam na mesma transação.

Contratos e documentação

- ✅ Respostas com schema; /docs mostra escopos e o 502 (há teste).
- ✅ SPEC.md atualizado.
- N/A ADR: o ADR-009 já decide o token em memória do processo.
- N/A .env: nenhuma variável nova.

Operação

- ✅ Auditoria registra quem, quando e o contexto, sem valores.
- ✅ Métricas auvo_requests_total e auvo_request_duration_seconds; falhas logadas com recurso, status e página.
- N/A cache novo: não há Redis; o token fica em memória (ADR-009) e é descartado quando a credencial muda.

5. Pendências e riscos

- Versão do SPEC em conflito: esta branch e fix/auth-adr-003-audit usam 0.7.0, e feat/auth-change-password usa 0.8.0. Será preciso renumerar no merge.
- Comportamento contra o Auvo real não verificado: nenhum teste chama a API real, por regra. Por exemplo, se o Auvo responde 404 para credencial errada e o formato de pageInformation. Copiei o comportamento do legado, mas vale acompanhar o primeiro uso real.
- Para o B05: pages() com competência e operationFilter já existem. normalizeOperation e technicalDetail ficaram para lá.
- Front: precisa se adaptar ao 422, aos details do 502 e ao formato da pré-visualização.
- Rate limit por IP depende de TRUST_PROXY correto atrás do proxy.
- Se houver mais de uma réplica da API, o cache do token precisa ser revisto (ADR-009).
- Migração do D1: o legado cifrava com o owner_id antigo, então as credenciais vão precisar ser recifradas (já previsto no ADR-001).
