# Revisão de segurança — B11 (2026-12-11)

Escopo: as 52 operações da API (tabela gerada em [rotas-escopos.md](rotas-escopos.md)), a configuração de produção em `deploy/` e as dependências. Os itens seguem o prompt da B11 e o `AGENTS.md` §2.1. Tudo o que vira regra fica num teste, para não voltar.

## Achados corrigidos

| # | Achado | Gravidade | Correção | Teste |
|---|---|---|---|---|
| 1 | **O limite por IP rodava depois do guard.** Requisições recusadas na autenticação (sem sessão, chave `Bearer zsk_…` inválida, que custa uma consulta ao banco) nunca entravam no limite. Com o limite em 10, 13 requisições deram 13 × 401 e nenhum 429 | Alta | `infra/http/rate-limit.ts`: hook `onRequest` de instância, registrado antes do guard, com a mesma cota para rotas existentes e inexistentes (404) | `rate-limit.test.ts` |
| 2 | **Rotas de lote sem limite por principal** (pendência do B08): só o limite por IP, que é dividido entre pessoas atrás do mesmo NAT e renovado ao trocar de IP | Média | Limite por principal autenticado, contado depois da autenticação: 10/min por usuário (`POST /api/recruitment/questionnaires/import`) e 60/min por conta de serviço (`POST /api/recruitment/import`). Requisição sem sessão não consome a cota de ninguém | `rate-limit.test.ts` |
| 3 | **O append-only da auditoria dependia só do código** | Média | Papel `zartic_app` sem `UPDATE`/`DELETE`/`TRUNCATE` em `audit_log` e sem DDL; a API conecta com ele e as migrations com o dono (`deploy/db/`) | `db-app-role.test.ts` |
| 4 | Upload de anexo sem `bodyLimit` próprio na rota (o limite de 11 MiB vinha do multipart) | Baixa | `bodyLimit` explícito de 11 MiB, visível na tabela de rotas | `route-access.test.ts` |

## Conferências sem achado

- **Menor escopo por rota** (`route-access.test.ts`, sobre o OpenAPI):
  - rota pública em `/api` só sob `/api/auth`;
  - escrita exige `:edit` ou `recruitment:import`, com uma exceção: `POST /api/auth/password`, a própria senha, que exige só sessão;
  - `GET` nunca exige `:edit`;
  - conta de serviço só em `POST /api/recruitment/import`;
  - fora do rate limit só `/health/live`, `/health/ready` e `/metrics`.
- **Escopos de outro módulo:** as 5 rotas que pedem escopo de outro módulo estão na especificação e ficam numa lista justificada no teste:
  - `GET /api/customers`: `customers:view` ou `reports:view`, porque o relatório escolhe o cliente;
  - `POST /api/integrations/auvo/customers-preview`: `integrations:edit` **e** `customers:edit`, mais restrito, porque prepara a importação;
  - `GET /api/integrations/auvo/sync-state`: `integrations:view` ou `records:view`;
  - `GET /api/operations`: `records:view` ou `reports:view`;
  - `POST /api/operations/{id}/technical-detail`: `records:edit` ou `reports:edit`, porque faz parte da revisão do relatório.
- **`organization_id`:** uma varredura heurística marcou as consultas sem o filtro perto do `where`, e cada uma foi conferida à mão:
  - login e aceite de convite: buscam por e-mail ou hash de token antes da autenticação, e o e-mail é único no sistema;
  - CLIs de sistema (`owner:create`, `service-account:create`, `user:reinvite`): operam por id informado pelo operador;
  - atualizações por id já carregado e conferido na organização na mesma transação (auditoria, estado da sync, revogação de convites);
  - filtros montados em variável antes da consulta.

  O isolamento entre organizações também é coberto pelos testes de integração de cada módulo (RNF-06).
- **Segredos e e-mails** (`log-secrets.test.ts`): uma sessão completa com `LOG_LEVEL=trace` passa por login certo e errado, refresh, troca de senha, convite, reenvio e aceite, conta de serviço, chave inválida, credenciais do Auvo e logout. Nenhum log, registro de auditoria ou resposta contém senha, hash argon2, token de convite, refresh, cookie, chave `zsk_`, `Bearer`, credencial do Auvo nem **e-mail completo** (só a forma mascarada `a***@dominio`, RNF-14).
- **Cabeçalhos** (`security-headers.test.ts`): todas as respostas de `/api`, com e sem sessão, saem com:
  - `Cache-Control: private, no-store`;
  - CSP `default-src 'none'; frame-ancestors 'none'`, `nosniff`, `X-Frame-Options`, CORP `same-origin`, `Referrer-Policy: no-referrer`, HSTS e `X-Request-Id`;
  - sem `X-Powered-By`.

  Pelo proxy, o HSTS sai uma vez só (o Caddy substitui o da API) e sem `Server`.
- **Limites de corpo:** conforme o §8.1 (2 MB JSON, 4 MB nos lotes do recrutamento, 11 MB no upload), por rota na tabela. O proxy recusa acima de 12 MB.
- **Proxy e implantação** (ensaio de 2026-12-11, `DEVELOPER.md` §7.4):
  - `/uploads/…`, `/data/uploads/…` e uma chave real fora de `/api` → 404 do front;
  - o volume de uploads é montado só na API (conferido na CI);
  - `/docs` e `/metrics` de fora da rede interna → 404;
  - `X-Forwarded-For` forjado pelo cliente é descartado pelo Caddy, e a API só confia no IP fixo do proxy;
  - só o proxy publica portas, e PostgreSQL, Redis e API ficam nas redes internas.
- **Dependências:** `pnpm --filter @zartic360/api audit --prod` não acha vulnerabilidades conhecidas e entrou na CI (falha em moderada ou acima).

## Riscos aceitos e pendências

- **Front legado (`apps/web`):** `pnpm audit --prod` na raiz acha 18 vulnerabilidades, todas na pilha do Next/vinext do front atual, que a F01 substitui por um build estático. Fica fora da CI até lá.
- **Cabeçalhos do front estático:** pelo proxy, só HSTS e `nosniff`. A CSP e o `frame-ancestors` do front são da F05.
- **`/health/ready` público pelo proxy:** mostra `ok`/`error` por dependência (banco, cache, storage), sem detalhes. Aceito: é o que o monitor externo usa.
- **Anexos órfãos (B07):** se apagar o arquivo falhar, ele fica no disco, só com o log `process_file_object_delete_failed`. Não há limpeza. O backup copia esses arquivos também.
