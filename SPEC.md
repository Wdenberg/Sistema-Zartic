# SPEC.md — Especificação funcional e técnica · Zartic 360°

> **Spec-Driven Development.** Este documento e os arquivos de módulo em [`docs/spec/`](docs/spec/) são a fonte da verdade do **que** o sistema faz. Código, testes e OpenAPI derivam deles. Mudou um requisito, regra, modelo ou contrato? Atualize o arquivo do módulo (ou este, no que vale para todos os módulos) **no mesmo PR**.
>
> Termos normativos: **DEVE** (obrigatório), **NÃO DEVE** (proibido), **PODE** (opcional).
> Identificadores: `RF-xx` requisito funcional · `RNF-xx` não funcional · `RN-xx` regra de negócio. IDs nunca são reutilizados.
> Status: ✅ implementado · 🔧 em implementação · 📋 especificado (a fazer).

**Versão da spec:** 0.12.0 · **Data:** 2026-12-10 · **Decisões de base:** [ADR-001](docs/ADR/001-stack-e-arquitetura.md)

---

## Módulos

A especificação tem dois níveis. Este arquivo traz o que vale para todos os módulos: visão, atores e escopos, requisitos da plataforma e não funcionais, auditoria, modelo geral de dados, convenções da API, cache, observabilidade, migração e glossário. Cada módulo tem um arquivo em `docs/spec/`, com as mesmas seções: requisitos, regras de negócio, endpoints, contratos e regras detalhadas, modelo de dados, auditoria e cache.

| Módulo | Arquivo | Código (`apps/api/src/modules/`) | RF | RN |
|---|---|---|---|---|
| Identidade: autenticação e administração | [identidade.md](docs/spec/identidade.md) | `auth`, `users`, `service-accounts`, `audit`, `access`, `bootstrap` | RF-01 a RF-19 | RN-01 a RN-19 |
| Clientes | [clientes.md](docs/spec/clientes.md) | `customers` | RF-20 a RF-29 | RN-20 e RN-21; novas em RN-60 a RN-69 |
| Auvo e atendimentos | [auvo-atendimentos.md](docs/spec/auvo-atendimentos.md) | `integrations/auvo`, `operations` | RF-30 a RF-39 | RN-22 a RN-29 |
| Relatórios | [relatorios.md](docs/spec/relatorios.md) | `reports` | RF-40 a RF-49 | RN-30 a RN-39; novas em RN-70 a RN-79 |
| Processos e anexos | [processos.md](docs/spec/processos.md) | `processes` | RF-50 a RF-59 | RN-40 a RN-49 |
| Recrutamento | [recrutamento.md](docs/spec/recrutamento.md) | `recruitment` | RF-60 a RF-69 | RN-50 a RN-59 |
| Artigos e visão geral | [artigos-visao-geral.md](docs/spec/artigos-visao-geral.md) | `articles`, `overview` | RF-70 a RF-79 | RN-80 a RN-89 |
| Plataforma (este arquivo, §3.7 e §4) | — | `app.ts`, `infra/` | RF-90 a RF-99 | RNF-01 em diante |

- **IDs novos:** o próximo número livre da faixa do módulo. IDs nunca são reutilizados. Faixa esgotada: reserve outra faixa livre nesta tabela, no mesmo PR. RNF ficam sempre neste arquivo.
- **Módulo novo:** crie `docs/spec/<módulo>.md` com as mesmas seções dos outros e acrescente uma linha nesta tabela, com faixas livres.

---

## Changelog

> Branches **não** alteram o número de versão. Cada uma registra a sua mudança em **Não lançado**. No merge para a `main`, essa seção vira a próxima versão, e a linha "Versão da spec" acima é atualizada (regra em `AGENTS.md` §2.4; passo a passo em `DEVELOPER.md` §7.4). Minor: requisito, regra, modelo ou contrato novo ou alterado. Patch: só correção de texto.

### Não lançado
- Processos e anexos (B07). RF-50 a RF-52 ✅: processos a partir do catálogo, etapas com as regras RN-40 a RN-48 e anexos pela porta `ObjectStorage`.
- Contratos novos: `GET /api/processes/catalog` (modelos e indicadores, que a versão Sites devolvia junto com a lista), `GET /api/processes/assignees` (RN-48; o `members` da versão Sites) e `DELETE /api/processes/files/{fileId}`. Contratos `ProcessSummary`, `Process`, `ProcessStep` e `ProcessFile`.
- RN-41 ampliada: o último anexo de uma etapa concluída não pode ser removido. RN-47 detalhada: sem `peopleProcesses:view` → 404; vê, mas não edita → 403.
- Índice `ix_process_runs__organization_id_updated_at_id` e métrica `storage_operation_duration_seconds`.
- Recrutamento (B08). RF-60 e RF-61 ✅: listagem paginada, cadastro e revisão de candidatos, importação e revisão de questionários (análise portada da versão Sites) e importação de candidatos pelo robô, só por conta de serviço.
- Contratos novos: `PATCH /api/recruitment/candidates/{id}`, `GET`/`PUT /api/recruitment/settings` (bases da vaga; o `settings` da versão Sites) e `GET /api/recruitment/questionnaires` (catálogo, que a versão Sites devolvia junto com a lista). Contratos `RecruitmentItem` (`RecruitmentCandidate`, `RecruitmentAssessment`, `RecruitmentSelection`, `RecruitmentImportRun`) e `RecruitmentSettings`.
- `POST /api/recruitment/import` substitui `/api/recruitment-service`. Usuário não importa lote de candidatos (a tela da versão Sites aceitava): só o robô.
- RN-50 detalhada (reimportação idêntica não duplica). Novas RN-52 (decisões humanas com justificativa) e RN-53 (importação idempotente por seleção e id externo; id do candidato em UUID derivado).
- Auditoria `recruitment.*` detalhada no §6.
- Artigos e visão geral (B09). RF-70 ✅: `GET /api/articles` com o conteúdo da versão Sites, versionado com a API e validado no boot (contrato `Article`).
- Novo RF-71 ✅: `GET /api/overview` só com agregados (clientes ativos, atendimentos da competência por tipo, sincronizações com falha e, com `processes:view`, processos atrasados). Contrato `Overview`; cache `overview:v1` de 60 s.
- §8.1: nenhuma rota devolve a base inteira. Toda leitura de lista é paginada, e as exceções limitadas por natureza ficam listadas e testadas. O equivalente ao antigo `GET /api/internal/data` não existe na API.
- A sync que falha também apaga `overview:v1:{orgId}` (antes, só a bem-sucedida), porque a visão geral conta as falhas (§9).
- `GET /api/processes/assignees` passa a ter teto de 500 itens (§8.1), o proprietário sempre primeiro.

### 0.12.0 · 2026-12-10 · Relatórios (B06)
- RF-40 a RF-43 ✅: relatório do cliente por período, revisão técnica do atendimento, notas do período e CSV de conferência.
- RN-31 reescrita: tempos, durações e SLA só contam com horários conferidos na revisão (`timingVerified`).
- Novas RN-35 a RN-39, regras da versão Sites que faltavam no SPEC: prazo de SLA em horário comercial com feriados, classificação por sistema, extração da ficha do Auvo, casos e retornos, e plano de ação sugerido.
- Contratos `Report`, `ReportReview` e `ReportNotes`. Cache `report:v1` com versões por cliente e por competência (§9).

### 0.11.0 · 2026-12-10 · Sincronização e atendimentos (B05)
- RF-31, RF-32, RF-33 e RF-35 ✅: sincronização por competência e recurso, estado da sincronização, ficha técnica e listagem de atendimentos.
- Datas do Auvo sem fuso lidas em `AUVO_TIMEZONE`. Modelo `operations`, contratos `SyncState` e `Operation`, e regras de sincronização que detalham as RN-24, RN-26 e RN-27.

### 0.10.0 · 2026-12-10 · Auvo: credenciais e pré-visualização (B04)
- RF-23 e RF-30 ✅: pré-visualização dos clientes do Auvo e credenciais testadas antes de salvar.
- Regras do cliente HTTP do Auvo (allowlist, timeout, paginação; RN-22) e erro `502 UPSTREAM_ERROR` com `details.upstreamStatus`. A pré-visualização devolve os itens no formato da importação, em lotes de até 1000 (RN-20).

### 0.9.0 · 2026-12-10 · Clientes (B03) e armazenamento local (ADR-015)
- RF-20 a RF-22 ✅: listar, cadastrar e importar clientes, com o contrato `Customer` e as regras de clientes.
- RNF-09 e RNF-13: arquivos em disco local no servidor (ADR-015) e backup do banco junto com o volume de uploads.
- Reúne as mudanças numeradas 0.5.0 e 0.6.0 nas branches, que nunca foram lançadas na `main`.

### 0.8.0 · 2026-12-10 · Troca de senha (RF-08)
- RF-08 ✅: `POST /api/auth/password` troca a senha e revoga as outras sessões. Auditoria `auth.password_changed` e `auth.password_change_failed`; a rota entra no limite das rotas de credencial (RNF-04).

### 0.7.0 · 2026-12-10 · Auditoria do ADR-003
- RF-15 ✅ (ADR-016): o CLI `user:reinvite` reemite o link de acesso, e o aceite redefine a senha de usuário ativo (`user.password_reset`).
- RNF-02: recusa senhas repetitivas, previsíveis ou com o e-mail. RNF-04: o limite de 10/min vale só nas rotas de credencial.

### Até 0.4.0
- Histórico no `git log -- SPEC.md`.

---

## 1. Visão e escopo

### 1.1 Objetivo
Sistema interno da Zartic (segurança eletrônica) que consolida clientes e atendimentos vindos do **Auvo/AuvoDesk**, produz **relatórios técnicos mensais** revisados por analistas e apoia a gestão de **processos internos** e **recrutamento**. O AuvoDesk continua sendo o canal do cliente final.

### 1.2 Dentro do escopo (v1 do backend)
- API REST própria (`apps/api`) que substitui as rotas `app/api/*` da versão Sites.
- Autenticação por e-mail/senha com convite, sessões por cookie e RBAC por escopo.
- Módulos: Administração (usuários, contas de serviço, auditoria), Clientes, Atendimentos + Sincronização Auvo, Relatórios, Processos, Recrutamento, Artigos, Integrações.
- Migração dos dados existentes do D1.

### 1.3 Fora do escopo (v1)
- Escrita no Auvo (a integração é **somente leitura**).
- Envio de e-mails a clientes, convites a clientes finais, assinatura eletrônica e laudos automáticos.
- Sincronização agendada automática com o Auvo (só manual na v1; ver RF-34).
- Integração OMIE e Gmail direto.
- Autoatendimento de "esqueci minha senha". Na v1, o administrador reemite o convite de quem ainda não entrou (RF-07). Para usuário ativo que esqueceu a senha, ou para o proprietário, o operador do servidor reemite o link pelo CLI `user:reinvite` (RF-15, ADR-016).
- 2FA (reavaliar se a API for exposta fora da rede da empresa).

---

## 2. Atores e perfis

| Ator | Descrição | Autenticação |
|---|---|---|
| **Proprietário** (`role=owner`) | Dono da organização. Tem todos os escopos; não pode ser editado nem suspenso pelo menu | Cookie de sessão |
| **Membro** (`role=member`) | Colaborador convidado. Escopos derivados da matriz de permissões | Cookie de sessão |
| **Conta de serviço** | Robô/integração (ex.: importador de recrutamento) | `Authorization: Bearer zsk_…` |
| **Visitante** | Não autenticado. Acessa apenas login, aceite de convite, health e docs | — |

### 2.1 Módulos e escopos

| Módulo (`id`) | Rótulo | Editável | Escopos | Padrão em perfis novos |
|---|---|---|---|---|
| `home` | Visão geral | não | `home:view` | — |
| `recruitment` | Recrutamento | sim | `recruitment:view`, `recruitment:edit` | `none` |
| `processes` | Processos e prazos | sim | `processes:view`, `processes:edit` | `none` |
| `peopleProcesses` | Processos de DP | sim | `peopleProcesses:view`, `peopleProcesses:edit` | `none` |
| `customers` | Clientes | sim | `customers:view`, `customers:edit` | — |
| `records` | Atendimentos | sim | `records:view`, `records:edit` | — |
| `reports` | Relatórios mensais | sim | `reports:view`, `reports:edit` | — |
| `articles` | Artigos 360 | não | `articles:view` | — |
| `integrations` | Integrações | sim | `integrations:view`, `integrations:edit` | — |
| `admin` | Administração | sim | `admin:view`, `admin:edit` | — |
| — | (só contas de serviço) | — | `recruitment:import` | — |

Perfis iniciais (atalhos na tela; a matriz final é o que vale): **Administrador**, **Gestor**, **Analista de relatórios**, **Somente consulta**. Definição em `apps/api/src/modules/access/permissions.ts` (`presets`).

---

## 3. Requisitos funcionais

Os requisitos de cada módulo (antes, §3.1 a §3.6) ficam no arquivo dele, na seção **Requisitos funcionais** ([índice](#módulos)). Aqui ficam só os da plataforma.

### 3.7 Plataforma
| ID | Requisito | Status |
|---|---|---|
| RF-90 | `GET /health/live` e `GET /health/ready` (PostgreSQL, Redis, storage) | ✅ |
| RF-91 | `GET /metrics` no formato Prometheus (protegido por `METRICS_TOKEN` quando definido) | ✅ |
| RF-92 | `GET /docs` (Swagger UI) e `GET /docs/json` (OpenAPI 3) | ✅ |

---

## 4. Requisitos não funcionais

| ID | Requisito |
|---|---|
| RNF-01 | **Segurança de transporte:** HTTPS obrigatório em produção (TLS no proxy reverso, HSTS). Cookies `Secure` em produção, validado no boot |
| RNF-02 | **Senhas:** argon2id (m=64 MiB, t=3, p=1), 10–128 caracteres, sem regras de composição. Rehash automático quando os parâmetros mudarem. São recusadas (`infra/crypto/password.ts`): **repetitivas**, com menos de 4 caracteres distintos (sem diferenciar maiúsculas) ou um bloco repetido (`abcabcabca`, `1234512345`); **previsíveis**, que estão na lista curta de senhas comuns ou que ficam com menos de 4 caracteres distintos depois de retirar palavras do contexto (`zartic`, `senha`, `password`, `admin`, `qwerty`…), anos `19xx`/`20xx`, sequências de 3+ caracteres (alfabeto, dígitos, fileiras do teclado, nos dois sentidos) e repetições de 3+ caracteres iguais (`Senha@2026`, `abc1234567`, `qwertyuiop1`); e as que **contêm o e-mail** inteiro ou a parte local com 4+ letras/dígitos, ignorando maiúsculas e separadores (`AnaSouza2026` para `ana.souza@…`) |
| RNF-03 | **Sessão:** access 15 min · refresh 14 dias deslizantes · teto absoluto de 30 dias · convite 72 h |
| RNF-04 | **Força bruta:** rate limit global (`RATE_LIMIT_MAX_PER_MINUTE`, padrão 300/min por IP) e 10/min por IP nas rotas de credencial (`POST /api/auth/login`, `/refresh`, `/invitations/accept` e `/password`; logout e `/me` ficam só no limite global); 5 falhas de senha bloqueiam a conta por 15 min; a senha atual errada na troca de senha (RF-08) conta no mesmo contador. A tentativa é contada de forma atômica **antes** de conferir a senha: requisições simultâneas não conseguem testar mais de 5 senhas por bloqueio. O contador só zera com a senha certa; depois que um bloqueio expira, a próxima falha bloqueia de novo |
| RNF-05 | **Fail-fast:** a API NÃO DEVE iniciar com variável de ambiente inválida ou com rota sem declaração de acesso |
| RNF-06 | **Isolamento:** nenhuma consulta retorna dados de outra organização (testado em integração) |
| RNF-07 | **Desempenho:** p95 < 300 ms nas leituras paginadas e < 800 ms nas escritas simples, excluindo chamadas ao Auvo |
| RNF-08 | **Disponibilidade:** reinício automático do container; healthcheck no Compose; desligamento gracioso (drena requisições, fecha pool) em até 10 s |
| RNF-09 | **Backups:** banco e arquivos no mesmo ciclo diário: `pg_dump` e, logo depois, cópia do volume de uploads (`uploads-data`, `/data/uploads`; ADR-015). Retenção de 14 dias, cópia fora do servidor e teste de restauração mensal dos dois juntos, conferindo que todo `process_files.object_key` restaurado tem o arquivo. Com `STORAGE_DRIVER=s3`, o versionamento do bucket substitui a cópia do volume |
| RNF-10 | **Observabilidade:** logs JSON com `requestId` em todas as linhas; métricas HTTP (latência por rota/status), de integração Auvo e de cache |
| RNF-11 | **Privacidade:** dados de moradores, segredos e anotações internas NÃO DEVEM aparecer em relatórios, logs ou auditoria |
| RNF-12 | **Testabilidade:** regras de domínio testáveis sem banco/rede; integração com PostgreSQL real (PGlite) aplicando as migrations |
| RNF-13 | **Portabilidade:** a mesma imagem Docker roda no servidor da empresa e na nuvem, mudando só variáveis de ambiente. Os arquivos ficam atrás da porta `ObjectStorage`: disco local no servidor (`STORAGE_DRIVER=local`) e S3 na nuvem (`s3`). A troca é configuração mais `storage:migrate`, que copia as chaves sem mudá-las (ADR-015) |
| RNF-14 | **Retenção de logs:** logs de aplicação (stdout JSON da API e dos CLIs) DEVEM ser retidos por **30 dias** e então descartados, no coletor ou na rotação do Docker. Logs NÃO DEVEM conter e-mail completo: quando necessário, usa-se a forma mascarada (`a***@dominio`). A auditoria (`audit_log`) não é log de aplicação e segue a retenção do §6 |

---

## 5. Regras de negócio

As regras de negócio (antes, §5.1 a §5.5) ficam no arquivo de cada módulo, na seção **Regras de negócio** ([índice](#módulos)).

---

## 6. Auditoria

Tabela `audit_log`, append-only, gravada **na mesma transação** da mudança. Campos: organização, tipo/id/nome do ator, ação, entidade, `before`/`after` (só campos alterados, segredos redigidos), `request_id`, IP, user-agent, data.

Cada módulo lista as suas ações na seção **Auditoria** do arquivo dele (antes, a tabela desta seção). O formato da ação é `<entidade>.<verbo_passado>` (`AGENTS.md` §4.5).

Retenção: indefinida na v1. Consulta somente com `admin:view`.

---

## 7. Modelo de dados

PostgreSQL 16. Convenções em `AGENTS.md §4.3`. Fonte executável: `apps/api/src/infra/db/schema/*.ts` → `apps/api/migrations/*.sql`.
Toda coluna `organization_id` tem FK `fk_<tabela>__organization_id` para `organizations`. Toda FK entre tabelas com `organization_id` é composta, `(organization_id, <coluna>) → pai(organization_id, id)`: o banco recusa o filho que aponta para um pai de outra organização. Isso responde `409 CONFLICT` com uma mensagem de "não encontrado", sem revelar o registro. As duas regras são conferidas por teste de integração sobre as migrations.

```mermaid
erDiagram
  organizations ||--o{ users : tem
  organizations ||--o{ service_accounts : tem
  organizations ||--o{ customers : tem
  organizations ||--o{ operations : tem
  organizations ||--o{ process_runs : tem
  organizations ||--o{ recruitment_items : tem
  organizations ||--o{ audit_log : registra
  organizations ||--o{ connection_secrets : guarda
  organizations ||--o{ sync_state : acompanha
  users ||--o{ user_invitations : recebe
  users ||--o{ refresh_tokens : abre
  customers ||--o{ operations : "atendido em"
  customers ||--o{ report_notes : "resumo por período"
  operations ||--o| record_reviews : "revisão técnica"
  process_runs ||--o{ process_files : anexos
```

As tabelas de cada módulo, com colunas, restrições e origem no D1, ficam no arquivo dele, na seção **Modelo de dados** (antes, §7.1 Identidade e §7.2 Negócio).

---

## 8. Contratos de API

### 8.1 Convenções gerais
- Base: `/api`. JSON UTF-8. Datas ISO-8601 UTC (`2026-12-02T20:46:00.000Z`); datas sem hora `YYYY-MM-DD`; competência `YYYY-MM`.
- IDs: UUID v4.
- **Paginação** (listas): `?limit=1..100` (padrão 50) e `&cursor=<opaco>` → `{ "items": [...], "nextCursor": "…" | null }`.
- **Nenhuma rota devolve a base inteira** (o antigo `GET /api/internal/data` não tem equivalente). Toda leitura de dados que crescem com o uso é paginada. Sem paginação, só o que é limitado por natureza: a sessão, agregados, conteúdo estático, um registro, um cliente num período de até 12 meses, tabelas de controle (estado da sync), o cadastro de contas de serviço e os responsáveis elegíveis de processos (usuários ativos, RN-48), com teto de 500 no código: o proprietário vem sempre primeiro, e o corte gera o log `process_assignees_truncated`. A classificação de cada `GET` fica em `test/integration/list-routes.test.ts`: rota nova sem classificação falha no CI.
- **Concorrência**: entidades com `revision` exigem `revision` no corpo de `PATCH`; divergência → `409 REVISION_CONFLICT`.
- **Cabeçalhos**: `X-Request-Id` (aceito se válido, sempre devolvido); `X-CSRF-Token` em métodos não seguros com sessão; `Cache-Control: private, no-store` em respostas autenticadas.
- **Corpo máximo**: 2 MB (JSON); 4 MB nos lotes de recrutamento; 11 MB no upload multipart.
- O OpenAPI em `/docs/json` é gerado dos schemas Zod e é o contrato executável. Esta seção é o contrato de referência humano.

### 8.2 Autenticação nas requisições

| Mecanismo | Uso | Detalhe |
|---|---|---|
| Cookie `__Host-zartic_at` | Usuários | JWT HS256, 15 min, `HttpOnly; Secure; SameSite=Strict; Path=/` |
| Cookie `__Secure-zartic_rt` | Só `/api/auth/*` | Opaco, rotativo, `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` |
| Cookie `__Host-zartic_csrf` + header `X-CSRF-Token` | Usuários, métodos não seguros | Valores iguais + HMAC da sessão |
| `Authorization: Bearer zsk_<prefixo>_<segredo>` | Contas de serviço | Sem cookies e sem CSRF |

Em desenvolvimento HTTP os cookies perdem o prefixo (`zartic_at`, `zartic_rt`, `zartic_csrf`).

**Fluxo do front:**
1. `POST /api/auth/login` → guarda `csrfToken` em memória (também disponível no cookie).
2. Requisições com `credentials: 'include'` e `X-CSRF-Token` nos métodos não seguros.
3. Recebeu `401 TOKEN_EXPIRED` → `POST /api/auth/refresh` (uma vez, serializado entre chamadas) → repete a original.
4. Recebeu `409` com `details.reason = "refresh_race"` no refresh → repete a original (outra aba já renovou).
5. Recebeu `401 SESSION_REVOKED`/`UNAUTHENTICATED` no refresh → tela de login.

### 8.3 Erros

```json
{ "error": { "code": "FORBIDDEN", "message": "Você não tem permissão para esta operação.", "details": null, "requestId": "6f1c…" } }
```

| HTTP | `code` | Quando |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Schema Zod, regra de negócio de formato, check/not-null do banco. `details` traz os campos. Corpo com `Content-Type: application/json` vazio ou inválido → mensagem própria em PT-BR e `details.reason` = `empty_json_body` \| `invalid_json_body` \| `invalid_content_length` |
| 401 | `UNAUTHENTICATED` | Sem credencial ou credencial inválida |
| 401 | `TOKEN_EXPIRED` | Access token expirado ou com `permission_version` antiga → fazer refresh |
| 401 | `SESSION_REVOKED` | Sessão revogada, expirada ou usuário suspenso → login |
| 403 | `FORBIDDEN` | Escopo insuficiente, tipo de principal não permitido ou regra de acesso (RN-03 proprietário, RN-04 próprio acesso) |
| 403 | `CSRF_INVALID` / `ORIGIN_NOT_ALLOWED` | Falha de CSRF/Origin |
| 404 | `NOT_FOUND` | Registro inexistente **na organização do chamador** |
| 409 | `CONFLICT` / `REVISION_CONFLICT` | Unicidade/FK; revisão divergente; corrida de refresh |
| 413 / 415 | `PAYLOAD_TOO_LARGE` / `UNSUPPORTED_MEDIA_TYPE` | Limites de corpo/tipo |
| 422 | `UNPROCESSABLE` | Regra de negócio de estado (ex.: concluir etapa sem anexo) |
| 429 | `RATE_LIMITED` | Rate limit ou conta bloqueada |
| 502 | `UPSTREAM_ERROR` | Falha do Auvo (`details.upstreamStatus`, `details.resource`). `upstreamStatus` é `null` sem resposta HTTP (timeout, rede) ou com resposta em formato inválido |
| 503 | `SERVICE_UNAVAILABLE` | Banco/cache/storage indisponível, timeout, deadlock |
| 500 | `INTERNAL_ERROR` | Inesperado (mensagem genérica; detalhes só no log) |

### 8.4 a 8.6 Endpoints dos módulos

Os endpoints, contratos e regras detalhadas de cada módulo ficam no arquivo dele: autenticação (antes, §8.4) e administração (antes, §8.5) em [identidade.md](docs/spec/identidade.md); os módulos de negócio (antes, §8.6), cada um no seu ([índice](#módulos)).

### 8.7 Plataforma (✅)
| Caminho | Acesso | Resposta |
|---|---|---|
| `GET /health/live` | público | `200 { status: "ok" }` se o processo responde |
| `GET /health/ready` | público | `200`/`503` `{ status, checks: { database, cache, storage } }` |
| `GET /metrics` | `Bearer METRICS_TOKEN` (se definido) | Prometheus text |
| `GET /docs`, `/docs/json` | público em dev; **restrito à rede interna no proxy** em produção | Swagger UI / OpenAPI |

`/health/*` e `/metrics` ficam fora do rate limit (são chamados pelo Compose, pelo proxy e pelo Prometheus). Cada checagem do `ready` tem timeout de 2 s.

---

## 9. Cache

| Chave | Conteúdo | TTL | Invalidação |
|---|---|---|---|
| Catálogos/artigos | JSON estático | memória do processo | Deploy |

As chaves de cada módulo ficam no arquivo dele, na seção **Cache**. Toda chave passa por `CacheKeys`/`CacheTtl`, com a invalidação documentada no mesmo PR (`AGENTS.md` §4.6).

Redis é obrigatório em produção. Falhas de cache são logadas e ignoradas (RNF-08).

---

## 10. Observabilidade

- **Logs:** pino JSON; campos fixos `time`, `level`, `msg`, `reqId`, `actor` (após autenticação). Redação de `authorization`, `cookie`, `set-cookie`, `password`, `token`, `apiKey`, `apiToken`. E-mails só mascarados; retenção de 30 dias (RNF-14).
- **Correlation ID:** `X-Request-Id` recebido (8–64 caracteres `[A-Za-z0-9._:-]`) ou UUID gerado; devolvido na resposta e propagado ao contexto (auditoria, chamadas Auvo).
- **Métricas:** `http_request_duration_seconds{method,route,status}`, `auvo_requests_total{resource,status}` (`resource` ∈ `login`, `customers`, `tickets`, `tasks`, `task`; `status` = HTTP, `timeout` ou `error`), `auvo_request_duration_seconds{resource}`, `cache_operations_total{op,result}`, `storage_operation_duration_seconds{op,result}` (porta `ObjectStorage`; `op` ∈ `put`, `get`, `delete`; `result` ∈ `ok`, `not_found`, `error`), métricas padrão do processo Node.
- **Healthchecks:** usados pelo Docker Compose e pelo proxy.

---

## 11. Migração da versão Sites (D1 → PostgreSQL)

1. Exportar o D1 (`wrangler d1 export`) para SQL/JSON.
2. Criar a organização preservando o `owner_id` antigo como `organizations.id` quando for UUID; caso contrário, gerar um novo e **recriptografar** `connection_secrets` (o AAD muda).
3. Proprietário: criar `users` com `role=owner`, `status=invited` e emitir convite via CLI (`owner:create`).
4. Membros (`system_members`): criar como `invited` com a mesma matriz; enviar convites.
5. Converter os `payload` em colunas + jsonb conforme o modelo de dados de cada módulo (`docs/spec/`); mapear `customer_id` texto (`auvo:123`) → UUID novo via tabela de correspondência.
6. Validar: contagem por tabela, amostra de 22 tarefas com vínculo de cliente (mesma checagem da versão atual), relatório de um mês comparado lado a lado.
7. D1 fica somente leitura até o aceite.

---

## 12. Glossário

| Termo | Significado |
|---|---|
| **Competência** | Mês de referência `YYYY-MM` |
| **OS / tarefa** | Visita técnica registrada no Auvo (`tasks`) |
| **Chamado** | Ticket do AuvoDesk (`tickets`) |
| **Ficha técnica** | Detalhe de `GET /v2/tasks/{id}` (questionários, relato) |
| **Revisão** | Análise humana de uma OS no relatório (`record_reviews`) |
| **Escopo** | Permissão atômica `<módulo>:<view\|edit>` ou escopo de serviço |
| **Família (de sessão)** | Conjunto de refresh tokens de um mesmo login |
| **Principal** | Quem está chamando a API: usuário ou conta de serviço |
