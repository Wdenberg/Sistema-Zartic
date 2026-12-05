# B01 — Administração de usuários e convites

**Pré-requisitos:** B00
**Leitura obrigatória do agente:** `SPEC.md` RF-05, RF-07, RF-10–12, RN-01–07, §8.5; ADR-003, 006, 007

---

## Prompt

Implemente o módulo `src/modules/users/` (routes, schemas, service, repository, testes) conforme o `SPEC.md` §8.5:
- `GET /api/admin/users` (`admin:view`): paginação por cursor (`limit` 1–100, `cursor` opaco baseado em `name,id`), filtro `status`.
- `POST /api/admin/users/invitations` (`admin:edit`): cria o usuário `invited` e o convite (token de 256 bits, guarda SHA-256, expira em `INVITE_TTL_SECONDS`) e devolve `{ user, invitation: { url, expiresAt } }`. Regras:
  - e-mail normalizado;
  - e-mail do proprietário recusado;
  - duplicado → 409 com a mensagem de `uq_users__email`;
  - matriz validada por `permissionMatrixSchema`.
- `POST /api/admin/users/{id}/invitations` (`admin:edit`): só para `invited`; revoga os convites anteriores e cria um novo.
- `PATCH /api/admin/users/{id}` (`admin:edit`): `{ revision, name?, permissions?, status? }`. Regras:
  - RN-03: proprietário não é editável;
  - RN-04: ninguém altera o próprio acesso;
  - RN-01: e-mail imutável (rejeite o campo com 400);
  - revisão divergente → 409 `REVISION_CONFLICT`;
  - mudança de permissão ou status incrementa `permission_version`;
  - suspensão chama `AuthService.revokeAllSessions`;
  - invalidar `CacheKeys.principal(userId)` depois do commit.
- Porta `Mailer` (`sendInvitation(to, name, url)`) com implementação `LogMailer` (loga só o e-mail do destinatário, **nunca a URL com token**). O link é devolvido ao administrador na resposta para ele enviar manualmente na v1.
- Auditoria na mesma transação: `user.invited`, `user.invitation_resent`, `user.updated`, `user.suspended`, `user.reactivated` (before/after só com os campos alterados).
- Use a unidade de trabalho no mesmo padrão de `auth.repository.ts`.

### Testes obrigatórios
- Unitários do service com fakes: cada regra acima, incluindo as rejeições.
- Integração: 401 sem sessão, 403 sem `admin:edit`, 400 payload inválido, 409 duplicado, 409 revisão; usuário suspenso perde o acesso na requisição seguinte; usuário da organização A não vê nem edita a organização B.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
