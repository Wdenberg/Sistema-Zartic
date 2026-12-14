# Identidade: autenticação e administração

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/auth`, `users`, `service-accounts`, `audit`, `access` e `bootstrap`. **IDs:** RF-01 a RF-19 e RN-01 a RN-19.

## Requisitos funcionais

### Autenticação e sessão
| ID | Requisito | Status |
|---|---|---|
| RF-01 | O usuário DEVE entrar com e-mail e senha em `POST /api/auth/login`. A resposta define os cookies de sessão | ✅ |
| RF-02 | A sessão DEVE ser renovada em `POST /api/auth/refresh`, rotacionando o refresh token | ✅ |
| RF-03 | O usuário DEVE poder encerrar a sessão em `POST /api/auth/logout`, revogando a sessão inteira | ✅ |
| RF-04 | O sistema DEVE expor o usuário atual e seus escopos efetivos em `GET /api/auth/me` | ✅ |
| RF-05 | Usuários DEVEM entrar somente por convite: o administrador cadastra nome, e-mail e permissões; o sistema gera um link de uso único | ✅ |
| RF-06 | O convidado DEVE definir a senha em `POST /api/auth/invitations/accept`, o que ativa a conta e inicia a sessão. O mesmo endpoint aceita o link do RF-15 de um usuário `active`: redefine a senha e revoga todas as sessões abertas | ✅ |
| RF-07 | O administrador DEVE poder reemitir o convite de um usuário `invited`. O convite anterior é revogado | ✅ |
| RF-08 | O usuário autenticado DEVE poder trocar a própria senha informando a atual. Todas as outras sessões são revogadas | ✅ |

### Administração
| ID | Requisito | Status |
|---|---|---|
| RF-09 | O administrador DEVE poder cancelar o convite de um usuário `invited`: o usuário e os convites dele são removidos. Outros status → `422` | ✅ |
| RF-10 | Listar usuários da organização com status, permissões, último acesso e revisão | ✅ |
| RF-11 | Alterar nome, matriz de permissões e status (`active` ↔ `suspended`) com controle de revisão | ✅ |
| RF-12 | Suspender um usuário DEVE revogar todas as sessões dele imediatamente | ✅ |
| RF-13 | Consultar a trilha de auditoria da organização com filtros por ação, entidade, ator e período | ✅ |
| RF-14 | Criar, listar e revogar contas de serviço com escopos. A chave é exibida **uma única vez** na criação | ✅ |
| RF-15 | O operador do servidor DEVE poder reemitir, pelo CLI `user:reinvite`, o link de acesso de um usuário `invited` ou `active`, inclusive o proprietário (ADR-016). Os links pendentes do usuário são revogados. Usuário `suspended` → `422` | ✅ |

## Regras de negócio

| ID | Regra |
|---|---|
| RN-01 | O e-mail é a identidade de login: único em todo o sistema, armazenado em minúsculas e **imutável** após o cadastro. Para trocar, suspende-se o usuário e cria-se outro |
| RN-02 | Status do usuário: `invited` (sem senha) → `active` (aceitou o convite) ↔ `suspended`. Só `active` autentica. Suspender revoga os links de acesso pendentes (RF-15), e reativar não os restaura |
| RN-03 | O proprietário tem todos os escopos, não pode ser editado ou suspenso pelo menu e seu e-mail não pode ser convidado |
| RN-04 | Ninguém altera o próprio acesso pelo menu de administração |
| RN-05 | Editar implica visualizar. Módulos somente leitura (`home`, `articles`) não aceitam `edit` |
| RN-06 | `peopleProcesses` nunca excede o nível de `processes` (a API ajusta para baixo) |
| RN-07 | Qualquer mudança de permissão ou status incrementa `permission_version`, e os access tokens emitidos antes deixam de valer |
| RN-08 | Refresh token reapresentado após rotação (fora da janela de 10 s) indica roubo: a família inteira é revogada e o evento é auditado. Token revogado por outro motivo (logout, suspensão, troca de senha) só recebe `401 SESSION_REVOKED`, sem auditoria de reuso |
| RN-09 | Mensagem de falha de login é sempre a mesma ("E-mail ou senha inválidos."), exista ou não o e-mail |
| RN-10 | Conta de serviço só acessa rotas que permitem `principals: ['service']` e só com os escopos concedidos. A chave é armazenada como SHA-256 e nunca é reexibida |

## Endpoints: autenticação

| Método e caminho | Acesso | Corpo | 200/201 | Erros específicos |
|---|---|---|---|---|
| `POST /api/auth/login` | público + Origin | `{ email, password }` | `SessionResponse` + cookies | 401, 403 (não ativo), 429 |
| `POST /api/auth/refresh` | público + CSRF | — (cookie) | `SessionResponse` + cookies | 401 `SESSION_REVOKED`, 409 `refresh_race` |
| `POST /api/auth/logout` | público + CSRF | — | 204 + limpa cookies | — |
| `POST /api/auth/invitations/accept` | público + Origin | `{ token, password }` | `SessionResponse` + cookies | 400 (convite inválido/expirado/senha fraca; usuário suspenso) |
| `GET /api/auth/me` | autenticado | — | `{ user, scopes[] }` | 401 |
| `POST /api/auth/password` | autenticado + CSRF | `{ currentPassword, newPassword }` | 204 | 400 (senha atual errada; senha nova fraca, igual à atual ou com o e-mail), 401, 429 |

`SessionResponse`:
```json
{
  "user": { "id": "uuid", "organizationId": "uuid", "name": "Ana", "email": "ana@empresa.com.br", "role": "member",
            "permissions": { "home": "view", "customers": "view", "records": "edit", "reports": "edit", "...": "none" } },
  "csrfToken": "nonce.hmac",
  "accessExpiresAt": "2026-12-02T21:01:00.000Z"
}
```

**Regras do aceite (RF-06, RF-15):**
- O link vale uma vez, por 72 h, e só se não foi revogado. Convite desconhecido, usado, revogado ou expirado, e usuário `suspended` → `400` com a mesma mensagem.
- A senha segue o RNF-02 no primeiro acesso e na redefinição.
- Usuário `invited`: fica `active`; auditoria `user.invitation_accepted`.
- Usuário `active` (link do CLI `user:reinvite`): a senha é trocada, falhas e bloqueio são zerados, `permission_version` é incrementada e todas as famílias de refresh são revogadas (`password_changed`) na mesma transação, antes de abrir a sessão nova. As marcas `session-revoked` vão para o cache depois do commit. A senha antiga vale até o link ser usado. Auditoria `user.password_reset`.

**Regras da troca de senha (RF-08, `POST /api/auth/password`):**
- Só usuários (contas de serviço → `403`). Corpo estrito, cada senha com até 128 caracteres; campo desconhecido → `400`.
- A senha nova é conferida primeiro, sem gastar tentativa: política do RNF-02, sem o e-mail e diferente da atual. Falha → `400` com `details.fields` em `body.newPassword`.
- Depois, a senha atual, no mesmo contador atômico do login (RNF-04). Errada → `400` com `details.fields` em `body.currentPassword` e auditoria `auth.password_change_failed`; na 5ª falha, `auth.account_locked`. Conta bloqueada → `429`, aqui e no login. Não é `401`, para o front não tratar como sessão perdida.
- Sucesso → `204`. Na mesma transação: grava o argon2id da senha nova, zera falhas e bloqueio, revoga as outras famílias de refresh do usuário (`password_changed`) e audita `auth.password_changed`. As marcas `session-revoked` vão para o cache depois do commit. A sessão atual continua valendo, sem refresh, porque `permission_version` não muda (RN-07 trata de permissão e status).
- Usuário suspenso entre a autenticação e a gravação → `401 SESSION_REVOKED`, sem alterar nada.

## Endpoints: administração

| Método e caminho | Escopo | Corpo / query | Resposta |
|---|---|---|---|
| `GET /api/admin/users` | `admin:view` | `?status&limit&cursor` | `{ items: User[], nextCursor }` |
| `POST /api/admin/users/invitations` | `admin:edit` | `{ name (1–120), email, permissions: PermissionMatrix }` | 201 `{ user, invitation: { url, expiresAt } }` |
| `POST /api/admin/users/{id}/invitations` | `admin:edit` | — | 201 `{ invitation: { url, expiresAt } }` (só `invited`) |
| `PATCH /api/admin/users/{id}` | `admin:edit` | `{ revision, name?, permissions?, status?: "active"\|"suspended" }` | 200 `User` |
| `DELETE /api/admin/users/{id}` | `admin:edit` | — (sem corpo) | 204 (RF-09: cancela o convite; só `invited`) |
| `GET /api/admin/audit` | `admin:view` | `?action&entityType&entityId&actorId&from&to&limit&cursor` | `{ items: AuditEntry[], nextCursor }` |
| `GET /api/admin/service-accounts` | `admin:view` | — | `{ items: ServiceAccount[] }` (sem chave) |
| `POST /api/admin/service-accounts` | `admin:edit` | `{ name, scopes: Scope[], expiresAt? }` | 201 `{ serviceAccount, key }` (chave exibida uma vez) |
| `DELETE /api/admin/service-accounts/{id}` | `admin:edit` | — | 204 |

`User` = `{ id, name, email, role, status, permissions, revision, lastLoginAt, createdAt, updatedAt }`.
O link de convite é `${PUBLIC_APP_URL}/convite#token=<token>`. O token vai no fragmento (`#`), que o navegador não envia ao servidor nem a logs de proxy.
**Regras de usuários e convites (B01):**
- `GET /api/admin/users`: ordenado por `(name, id)`; `limit` 1–100 (padrão 50); `nextCursor` opaco, `null` na última página. Cursor adulterado → `400`.
- Convite: e-mail normalizado (minúsculas, sem espaços). E-mail já cadastrado → `409 CONFLICT` com a mensagem de `uq_users__email`. E-mail do proprietário da mesma organização → `409` com mensagem própria. A matriz passa por `PermissionMatrix` (RN-05/06). O usuário nasce `member`/`invited`, na organização do administrador.
- Reenviar convite: só `invited` (outro status → `422 UNPROCESSABLE`). Revoga os convites pendentes e emite um novo link. A rota não tem corpo: envie sem `Content-Type` ou com `{}`. Usuário ativo que esqueceu a senha e o proprietário não passam por aqui: o operador do servidor usa o CLI `user:reinvite` (RF-15).
- `PATCH`:
  - Ordem das checagens: `404` (inexistente ou de outra organização) → `403` proprietário (RN-03) → `403` próprio usuário (RN-04) → `409 REVISION_CONFLICT` → `422` mudança de status de usuário `invited`.
  - Campo `email` → `400` (RN-01). Corpo sem `name`, `permissions` ou `status` → `400`.
  - Sem mudança efetiva → `200` com o registro atual, sem gravar nem auditar.
  - Mudança de permissões ou status incrementa `permission_version` (RN-07). Tokens antigos recebem `401 TOKEN_EXPIRED` e o refresh emite um novo token.
- Suspensão: grava e revoga os links de acesso pendentes (RF-15) na mesma transação; invalida `principal:v1:{userId}` e revoga todas as famílias de refresh **depois do commit** (RF-12). A requisição seguinte do usuário recebe `401 SESSION_REVOKED`. Reativar não restaura sessões: o usuário entra de novo.
- Auditoria: `user.updated` (nome e/ou só os módulos de permissão alterados), `user.suspended`, `user.reactivated` (antes/depois de `status`). Uma chamada que muda dados e status grava os dois eventos.
- Cancelar convite (RF-09, `DELETE /api/admin/users/{id}`):
  - Ordem das checagens: `404` (inexistente ou de outra organização) → `403` proprietário (RN-03, mesmo ainda `invited`) → `403` próprio usuário (RN-04) → `422 UNPROCESSABLE` se o status não for `invited` (para tirar o acesso de quem já entrou, suspenda).
  - Remove o usuário e **todos** os convites dele na mesma transação; o link enviado deixa de funcionar e o e-mail fica livre para um novo convite.
  - Se o convidado aceitar no mesmo instante, quem chegar primeiro vence: o aceite já gravado → `422`, sem remover nada.
  - Auditoria `user.invitation_cancelled`: `before` com nome, e-mail, status e permissões; `after` com `{ removed: true, pendingInvitations }`. As entradas antigas da trilha com o id do usuário são mantidas.
- E-mail (v1): porta `Mailer` com `LogMailer`, que registra só o destinatário **mascarado** (`a***@dominio`, RNF-14) e nunca a URL. O link volta na resposta e o administrador o envia manualmente.

`ServiceAccount` = `{ id, name, keyPrefix, scopes, status: "active"|"revoked", expiresAt, lastUsedAt, revokedAt, createdBy, createdAt, updatedAt }`. Nunca contém a chave nem o hash dela.
**Regras de contas de serviço (B02):**
- Chave: `zsk_<prefixo>_<segredo>`, prefixo de 12 caracteres alfanuméricos (48 bits, hex) e segredo de 43 caracteres base64url (256 bits). Só o SHA-256 do segredo é gravado (RN-10). `keyPrefix` é público: identifica qual chave está em uso, mas não autentica.
- A rota HTTP e o CLI `service-account:create` usam o mesmo caso de uso (`ServiceAccountsService`): mesma geração de chave, validação e auditoria.
- `POST`: `name` 1–120; `scopes` com 1–32 escopos de `allScopes`, sem repetição; `expiresAt` opcional (ISO-8601 com fuso), no futuro e em até 10 anos. Fora disso → `400`. A conta nasce `active`, na organização do administrador, com `createdBy` = administrador (`null` quando vem do CLI). O administrador pode conceder qualquer escopo de `allScopes`, mas a conta só usa rotas com `principals: ['service']` (RN-10).
- `GET`: todas as contas da organização (ativas e revogadas), ordenadas por `(createdAt desc, id desc)`, sem paginação.
- `DELETE`: `404` se não existir na organização. Revoga (`status = revoked`, `revokedAt`), e a chave recebe `401` na requisição seguinte (a chave é conferida no banco a cada requisição, sem cache). Revogar uma conta já revogada → `204`, sem gravar nem auditar de novo. Sem corpo: envie sem `Content-Type`.
- Chave revogada ou expirada → `401 UNAUTHENTICATED`. Conta de serviço com o escopo certo numa rota sem `principals: ['service']` → `403 FORBIDDEN`.
- Auditoria: `service_account.created` (`after`: `name`, `scopes`, `keyPrefix`, `expiresAt`) e `service_account.revoked` (`before`/`after` de `status`, com `name` e `keyPrefix`). Nunca a chave, o segredo ou o hash.

`AuditEntry` = `{ id, actorType: "user"|"service"|"system"|"anonymous", actorId, actorName, action, entityType, entityId, before, after, requestId, ip, userAgent, createdAt }`.
**Regras da consulta de auditoria (B02):**
- Sempre filtrada pela organização do principal. Registros sem organização (ex.: login com e-mail inexistente) não aparecem.
- Filtros combinados com E e por igualdade exata: `action` (≤ 80), `entityType` (≤ 60), `entityId` (≤ 120), `actorId` (UUID). Período: `from` inclusivo e `to` exclusivo, em ISO-8601 com fuso; `from` precisa ser anterior a `to`. Fora disso → `400`.
- Ordenação `(createdAt desc, id desc)`; `limit` 1–100 (padrão 50); `nextCursor` opaco, `null` na última página. O cursor guarda o `created_at` com microssegundos, então registros da mesma transação (mesmo instante) não são pulados nem repetidos. Cursor adulterado → `400`.

## Modelo de dados

| Tabela | Colunas principais | Restrições/índices |
|---|---|---|
| `organizations` | `id`, `name`, `created_at`, `updated_at` | `pk_organizations` |
| `users` | `id`, `organization_id`, `name`, `email`, `password_hash?`, `role` (`owner`/`member`), `status` (`invited`/`active`/`suspended`), `permissions` jsonb, `permission_version`, `failed_login_count`, `locked_until?`, `last_login_at?`, `revision`, timestamps | `uq_users__email`; `uq_users__organization_id_id`; `ck_users__email_lowercase`; `ck_users__active_has_password`; `ix_users__organization_id_name` |
| `user_invitations` | `id`, `user_id`, `token_hash` (sha256), `expires_at`, `accepted_at?`, `revoked_at?`, `created_by?` | `uq_user_invitations__token_hash` |
| `refresh_tokens` | `id`, `user_id`, `family_id`, `token_hash`, `expires_at`, `session_expires_at`, `revoked_at?`, `revoked_reason?`, `replaced_by_id?`, `ip?`, `user_agent?` | `uq_refresh_tokens__token_hash`; `ix_refresh_tokens__family_id`; índice parcial de ativos por usuário |
| `service_accounts` | `id`, `organization_id`, `name`, `key_prefix`, `key_hash`, `scopes text[]`, `status`, `expires_at?`, `last_used_at?` | `uq_service_accounts__key_prefix`; `ck_service_accounts__has_scopes` |
| `audit_log` | ver SPEC §6 | `ix_audit_log__organization_id_created_at`, `ix_audit_log__entity`, `ix_audit_log__actor_id` |

## Auditoria

| Ação | Quando |
|---|---|
| `organization.created` | Criação da organização pelo CLI `owner:create` |
| `auth.refresh_reuse_detected` | RN-08 |
| `auth.password_changed` · `auth.password_change_failed` | RF-08: troca feita (`after.revokedSessions`) ou senha atual errada (`after.failedLoginCount`; na 5ª falha, `auth.account_locked`) |
| `user.invited` · `user.invitation_resent` · `user.invitation_accepted` · `user.invitation_cancelled` | Convites (RF-05–07, RF-09). `user.invitation_resent` também vem do CLI `user:reinvite` (RF-15), com ator `system` e `after.status` do usuário |
| `user.password_reset` | Usuário `active` usou o link do RF-15: senha redefinida; `after` = `{ revokedSessions }` |
| `user.updated` · `user.suspended` · `user.reactivated` | RF-11/12 |
| `service_account.created` · `service_account.revoked` | RF-14 |

## Cache

| Chave | Conteúdo | TTL | Invalidação |
|---|---|---|---|
| `principal:v1:{userId}` | status, permissões, `permission_version` | 60 s | Salvar usuário, aceitar convite, suspender |
| `session-revoked:v1:{familyId}` | marca de revogação | = TTL do access | Escrito em logout/reuso/suspensão |
