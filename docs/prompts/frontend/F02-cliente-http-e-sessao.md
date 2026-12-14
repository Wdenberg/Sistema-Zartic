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

## Relatório de entrega

A F02 está pronta em `feat/web-api-client`, a partir da `Developer` (`0e9a856`). Verificado: `typecheck`, `lint`, `test` (43 no Vitest, 9 legados), `build`, `bundle:check` e `audit --prod` do front; `gen:api` sem diferença; `typecheck`, `lint` e `test` da API (71 arquivos, 808 testes, 12 pulados). No navegador (Chrome), contra a API local com access de 60 s, foram conferidos: a ponte instalada antes do legado, o CSRF aceito pela API, 5 chamadas com o cookie vencido gerando 1 refresh e o fim de sessão levando a `/login?next=%2F%23%2Fprocesses`, sem laço em `/login`.

1. Resumo

- **Cliente único** em `apps/web/src/api/`: `openapi-fetch` tipado pelo `schema.d.ts`, sobre um `fetch` de sessão com `credentials: 'include'`, `cache: 'no-store'`, `X-Request-Id` por requisição e `X-CSRF-Token` nos métodos não seguros (cookie com ou sem `__Host-`, senão o `csrfToken` em memória).
- **Renovação:** um refresh *single-flight* por vez, repetição única a partir de uma cópia feita antes do envio, `409 refresh_race` repete, e `session:ended` leva a `/login?next=…`. Erros viram `ApiError { status, code, message, details, requestId }`, e `userMessage()` dá o texto do aviso.
- **Contrato:** o teste `openapi-file` grava o OpenAPI em `apps/api/openapi.json`, e o `gen:api` do front gera o `src/api/schema.d.ts`. A CI falha se algum dos dois estiver desatualizado.
- **Legado:** os três `api()` delegam a `window.ZarticApi.request(método, caminho, corpo)`, com os mesmos caminhos. Os scripts legados ganharam `defer` para rodar depois da ponte. O ESLint recusa `fetch` fora de `src/api/`.

2. Arquivos

Criados
- `apps/api/openapi.json` (gerado) e `apps/api/test/integration/openapi-file.test.ts`.
- `apps/web/src/api/`: `client.ts`, `session-fetch.ts`, `errors.ts`, `schema.d.ts` (gerado), `client.test.ts` e `session-fetch.test.ts`.
- `apps/web/src/legacy/api-bridge.ts`.
- `docs/changelog/unreleased/feat-web-api-client.md`.

Alterados
- `apps/web/`: `package.json` (`openapi-fetch` 0.17, `openapi-typescript` 7 em dev, script `gen:api`), `eslint.config.js`, `index.html` (`defer`), `src/main.tsx`, `public/legacy/{internal,processes,recruitment}.js`, os testes legados `tests/{process-members-ui,process-render-ui,questionnaires-ui}.mjs` (simulam a ponte em vez do `fetch`) e `README.md`.
- `.github/workflows/ci.yml` (passo "Tipos da API em dia" no job `web`) e `pnpm-lock.yaml` (só o bloco do `apps/web`).
- Documentação: `SPEC.md` (§8.1 e §8.2), `docs/ADR/013-estrategia-frontend.md` (§2.4), `DEVELOPER.md` (§3, front), `docs/TAREFAS-RESTANTES.md` e este prompt.

3. Decisões que não estavam na documentação

- **Renovação em `401 UNAUTHENTICATED` (decisão do mantenedor, `SPEC.md` §8.2):** o cookie do access sai com `Max-Age` igual à vida do token, e o navegador o apaga ao vencer. A API responde `UNAUTHENTICATED`, não `TOKEN_EXPIRED` (conferido no navegador). Com cookie CSRF, o cliente renova; sem ele, encerra a sessão sem chamar o refresh. Fora do login, do refresh, do logout e do aceite de convite.
- **`401 SESSION_REVOKED` em qualquer chamada** encerra a sessão (a tabela do §8.3 já dizia "→ login"). Refresh com `429`, `5xx` ou falha de rede não encerra: a chamada recebe esse erro.
- **401 de requisição enviada antes de uma renovação já concluída** só repete, sem outro refresh (contador de renovações).
- **`csrfToken` em memória:** guardado sozinho nas respostas de login, aceite e refresh, e apagado no logout e no fim de sessão. O cookie tem precedência, porque outra aba pode ter renovado.
- **`X-Request-Id`:** UUID v4, novo em cada requisição enviada (a repetição tem outro). Sem `crypto.randomUUID` (HTTP fora de localhost), sai de `getRandomValues`. Resposta sem o header (proxy) recebe o id enviado.
- **Códigos só do front:** `NETWORK_ERROR` (status 0) e `UNEXPECTED_RESPONSE`. Corpo fora do envelope nunca chega ao usuário.
- **Ponte:** `window.ZarticApi` congelado, com um único método, `request`, que só aceita caminhos `/api/…`. Os scripts legados com `defer` rodam depois do módulo do app (ordem do documento). Sem isso, o `internal.js` chamaria a API antes da ponte existir.
- **"Detalhes" com o `requestId`:** `userMessage()` está pronto, mas o aviso visual fica para a F03, que traz os avisos em React. Os avisos do legado continuam só com a `message`.
- **Redirecionamento:** `location.replace`, nunca a partir de `/login` ou de `/convite`. O fragmento só entra no `next` quando é rota legada (`/#/<módulo>`).

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 71 arquivos, 808 testes, 12 pulados.
- ✅ Sem `console.log`, `any` ou `TODO`. Front: `typecheck`, `lint`, `test`, `build`, `bundle:check` (vendor 59,6 KiB, carga inicial 62,2 KiB) e `audit --prod` limpos.

Segurança
- N/A `config.access`: nenhuma rota nova ou alterada.
- N/A `organization_id`: nenhuma consulta.
- ✅ Nenhum segredo em resposta, log, URL ou teste: o cliente não registra nada, o CSRF só vai em header, e o `openapi.json` sai do ambiente de teste (`servers` = `http://app.zartic.invalid`). Testes com valores fictícios.
- N/A Zod: nenhuma entrada nova na API. A ponte recusa caminhos fora de `/api/`.

Banco
- N/A migration, nomes de constraints e transações: o banco não mudou.

Contratos e documentação
- ✅ Schemas: nenhuma rota mudou. O OpenAPI passa a ser versionado e conferido na CI.
- ✅ Especificação: `SPEC.md` §8.1 e §8.2, com o fragmento `docs/changelog/unreleased/feat-web-api-client.md`.
- ✅ ADR-013 §2.4 atualizado (local do OpenAPI e renovação em `UNAUTHENTICATED`). Não é decisão nova: o ADR-004 não muda.
- N/A `.env.example`: nenhuma variável nova.

Operação
- N/A auditoria: nenhuma ação sensível nova na API.
- N/A logs e métricas: nenhuma integração nova. O `X-Request-Id` do front liga o aviso ao log da API.
- N/A cache: nenhuma chave nova.

5. Pendências e riscos

- **F03:** login e convite pelo cliente (`api.POST(...)`, que já guarda o `csrfToken`); validar o `next` em `/login` (ADR-013 §2.6); aviso em React com `userMessage()` e o `requestId` em "detalhes"; não registrar outro redirecionamento de fim de sessão (o do `client.ts` já faz isso).
- **Revisão independente** antes da aprovação: a tarefa toca CSRF e renovação de sessão no front (`DEVELOPER.md` §7.3).
- **Limite do refresh (RNF-04, 10/min por IP):** cada aba renova sozinha; muitas pessoas atrás do mesmo IP podem receber `429` no refresh. O cliente devolve o erro sem encerrar a sessão.
- **`openapi.json` grande** (~520 KB, 18 mil linhas): mudança de contrato gera diff grande no PR, mas o arquivo é gerado.
- **`defer` no legado:** muda o momento em que os scripts rodam (depois do parse e do módulo). Conferido em dev e na ordem do `dist/index.html`. Os testes legados continuam verdes.
