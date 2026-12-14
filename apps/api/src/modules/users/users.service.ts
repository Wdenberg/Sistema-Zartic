import { z } from 'zod';
import { CacheKeys, type Cache } from '../../infra/cache/cache.js';
import { constraintMessage } from '../../infra/db/pg-errors.js';
import type { Mailer } from '../../infra/mail/mailer.js';
import { Errors } from '../../shared/errors.js';
import { decodeCursor, toPage, type Page } from '../../shared/pagination.js';
import { fullPermissions, moduleIds, type ModuleId, type PermissionMatrix } from '../access/permissions.js';
import type { UserPrincipal } from '../access/principal.js';
import type { UserRecord, UsersUnitOfWork } from './users.repository.js';
import { invitationUrl, newInvitation } from './users.invitations.js';
import type { InviteUserInput, ListUsersQuery, UpdateUserInput, UserDto } from './users.schemas.js';

export interface UsersConfig {
  /** `PUBLIC_APP_URL`: base do link de convite. */
  publicAppUrl: string;
  inviteTtlSeconds: number;
}

/** Porta para o módulo de autenticação: encerra as sessões do usuário suspenso (RF-12). */
export interface SessionRevoker {
  revokeAllSessions(userId: string, reason: 'user_suspended'): Promise<void>;
}

type WarnLogger = { warn: (obj: object, msg: string) => void };

export interface InvitationDto {
  url: string;
  expiresAt: string;
}

const DUPLICATE_EMAIL = constraintMessage('uq_users__email') ?? 'Este e-mail já está cadastrado.';
const OWNER_EMAIL = 'Este e-mail é do proprietário da conta e não pode ser convidado.';
const OWNER_NOT_EDITABLE = 'O proprietário não pode ser alterado pelo menu de administração.';
const SELF_NOT_EDITABLE = 'Você não pode alterar o seu próprio acesso. Peça a outro administrador.';
const USER_NOT_FOUND = 'Usuário não encontrado.';
const INVITATION_NOT_CANCELLABLE = 'Só é possível cancelar o convite de quem ainda não entrou. Para tirar o acesso, suspenda o usuário.';

export function toUserDto(user: UserRecord): UserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    // RN-03: o proprietário sempre tem todos os escopos, independentemente do que está gravado.
    permissions: user.role === 'owner' ? fullPermissions : user.permissions,
    revision: user.revision,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

/** Só os módulos cujo nível mudou: a auditoria guarda o mínimo necessário (ADR-007). */
function permissionChanges(before: PermissionMatrix, after: PermissionMatrix) {
  const b: Partial<PermissionMatrix> = {};
  const a: Partial<PermissionMatrix> = {};
  for (const id of moduleIds as ModuleId[]) {
    if (before[id] !== after[id]) {
      b[id] = before[id];
      a[id] = after[id];
    }
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}

const uuidSchema = z.uuid();

/** Casos de uso da administração de usuários e convites (docs/spec/identidade.md, RF-05/07/10–12, RN-01–07). */
export class UsersService {
  constructor(
    private readonly uow: UsersUnitOfWork,
    private readonly sessions: SessionRevoker,
    private readonly cache: Cache,
    private readonly mailer: Mailer,
    private readonly config: UsersConfig,
    private readonly log: WarnLogger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  // ───────────────────────────── listar ────────────────────────────

  async list(actor: UserPrincipal, query: ListUsersQuery): Promise<Page<UserDto>> {
    let after: { name: string; id: string } | undefined;
    if (query.cursor) {
      const [name, id] = decodeCursor(query.cursor, 2) as [string, string];
      if (!uuidSchema.safeParse(id).success) throw Errors.validation('Cursor de paginação inválido. Recomece a listagem.');
      after = { name, id };
    }
    const rows = await this.uow.repo.list(actor.organizationId, { status: query.status, take: query.limit + 1, after });
    const page = toPage(rows, query.limit, (u) => [u.name, u.id]);
    return { items: page.items.map(toUserDto), nextCursor: page.nextCursor };
  }

  // ───────────────────────────── convidar ──────────────────────────

  async invite(actor: UserPrincipal, input: InviteUserInput): Promise<{ user: UserDto; invitation: InvitationDto }> {
    const now = this.clock();
    const invitation = newInvitation(now, this.config.inviteTtlSeconds);

    const user = await this.uow.run(async ({ repo, audit }) => {
      const existing = await repo.findByEmail(input.email);
      if (existing) {
        // RN-03: mensagem própria só dentro da organização (não revela o papel de usuários de outra).
        if (existing.organizationId === actor.organizationId && existing.role === 'owner') {
          throw Errors.conflict(OWNER_EMAIL, { constraint: 'uq_users__email' });
        }
        throw Errors.conflict(DUPLICATE_EMAIL, { constraint: 'uq_users__email' });
      }
      const created = await repo.insertInvited({
        organizationId: actor.organizationId,
        name: input.name,
        email: input.email,
        permissions: input.permissions,
        at: now,
      });
      await repo.insertInvitation({ userId: created.id, tokenHash: invitation.tokenHash, expiresAt: invitation.expiresAt, createdBy: actor.userId, at: now });
      await audit(actor, {
        action: 'user.invited',
        entityType: 'user',
        entityId: created.id,
        after: { name: created.name, email: created.email, status: created.status, permissions: created.permissions, invitationExpiresAt: invitation.expiresAt },
      });
      return created;
    });

    const url = invitationUrl(this.config.publicAppUrl, invitation.token);
    await this.notify(user, url);
    return { user: toUserDto(user), invitation: { url, expiresAt: invitation.expiresAt.toISOString() } };
  }

  // ─────────────────────────── reenviar convite ────────────────────

  async resendInvitation(actor: UserPrincipal, userId: string): Promise<{ invitation: InvitationDto }> {
    const now = this.clock();
    const invitation = newInvitation(now, this.config.inviteTtlSeconds);

    const user = await this.uow.run(async ({ repo, audit }) => {
      const target = await repo.findById(actor.organizationId, userId);
      if (!target) throw Errors.notFound(USER_NOT_FOUND);
      if (target.status !== 'invited') {
        throw Errors.unprocessable('Este usuário já aceitou o convite. Só é possível reenviar para quem ainda não entrou.');
      }
      // RF-07: o convite anterior deixa de valer.
      const revoked = await repo.revokePendingInvitations(target.id, now);
      await repo.insertInvitation({ userId: target.id, tokenHash: invitation.tokenHash, expiresAt: invitation.expiresAt, createdBy: actor.userId, at: now });
      await audit(actor, {
        action: 'user.invitation_resent',
        entityType: 'user',
        entityId: target.id,
        after: { invitationExpiresAt: invitation.expiresAt, revokedInvitations: revoked },
      });
      return target;
    });

    const url = invitationUrl(this.config.publicAppUrl, invitation.token);
    await this.notify(user, url);
    return { invitation: { url, expiresAt: invitation.expiresAt.toISOString() } };
  }

  // ─────────────────────────── cancelar convite ────────────────────

  /**
   * RF-09: remove um usuário que ainda não aceitou o convite, com todos os convites dele.
   * Ordem das checagens: 404 → 403 proprietário (RN-03) → 403 próprio usuário (RN-04) → 422 status ≠ invited.
   */
  async cancelInvitation(actor: UserPrincipal, userId: string): Promise<void> {
    await this.uow.run(async ({ repo, audit }) => {
      const target = await repo.findById(actor.organizationId, userId);
      if (!target) throw Errors.notFound(USER_NOT_FOUND);
      if (target.role === 'owner') throw Errors.forbidden(OWNER_NOT_EDITABLE);
      if (target.id === actor.userId) throw Errors.forbidden(SELF_NOT_EDITABLE);
      if (target.status !== 'invited') throw Errors.unprocessable(INVITATION_NOT_CANCELLABLE);

      const pendingInvitations = await repo.deleteInvitations(target.id);
      // A condição `status = 'invited'` no DELETE cobre o aceite simultâneo: se ele venceu, nada é apagado.
      if (!(await repo.deleteInvited(actor.organizationId, target.id))) throw Errors.unprocessable(INVITATION_NOT_CANCELLABLE);

      await audit(actor, {
        action: 'user.invitation_cancelled',
        entityType: 'user',
        entityId: target.id,
        before: { name: target.name, email: target.email, status: target.status, permissions: target.permissions },
        after: { removed: true, pendingInvitations },
      });
    });
    // Depois do commit (AGENTS §4.6). Um convidado não tem sessão, mas não deixa resíduo no cache.
    await this.cache.del(CacheKeys.principal(userId));
  }

  // ───────────────────────────── alterar ───────────────────────────

  async update(actor: UserPrincipal, userId: string, input: UpdateUserInput): Promise<UserDto> {
    const now = this.clock();

    const result = await this.uow.run(async ({ repo, audit }) => {
      const current = await repo.findById(actor.organizationId, userId);
      if (!current) throw Errors.notFound(USER_NOT_FOUND);
      if (current.role === 'owner') throw Errors.forbidden(OWNER_NOT_EDITABLE); // RN-03
      if (current.id === actor.userId) throw Errors.forbidden(SELF_NOT_EDITABLE); // RN-04
      if (current.revision !== input.revision) throw Errors.revision();

      const nameChanged = input.name !== undefined && input.name !== current.name;
      const permissions = input.permissions ? permissionChanges(current.permissions, input.permissions) : null;
      const statusChanged = input.status !== undefined && input.status !== current.status;
      if (statusChanged && current.status === 'invited') {
        throw Errors.unprocessable('Este usuário ainda não aceitou o convite. Reenvie o convite ou aguarde o aceite.');
      }
      if (!nameChanged && !permissions && !statusChanged) return { user: current, suspended: false };

      const updated = await repo.update(actor.organizationId, current.id, input.revision, {
        name: nameChanged ? input.name : undefined,
        permissions: permissions ? input.permissions : undefined,
        status: statusChanged ? input.status : undefined,
        bumpPermissionVersion: Boolean(permissions) || statusChanged, // RN-07
        at: now,
      });
      if (!updated) throw Errors.revision();
      // Um link de redefinição (RF-15) pendente não pode voltar a valer se o usuário for reativado depois.
      if (statusChanged && updated.status === 'suspended') await repo.revokePendingInvitations(current.id, now);

      if (nameChanged || permissions) {
        await audit(actor, {
          action: 'user.updated',
          entityType: 'user',
          entityId: current.id,
          before: { ...(nameChanged ? { name: current.name } : {}), ...(permissions ? { permissions: permissions.before } : {}) },
          after: { ...(nameChanged ? { name: updated.name } : {}), ...(permissions ? { permissions: permissions.after } : {}) },
        });
      }
      if (statusChanged) {
        await audit(actor, {
          action: updated.status === 'suspended' ? 'user.suspended' : 'user.reactivated',
          entityType: 'user',
          entityId: current.id,
          before: { status: current.status },
          after: { status: updated.status },
        });
      }
      return { user: updated, suspended: statusChanged && updated.status === 'suspended' };
    });

    // Depois do commit (AGENTS §4.6): o próximo request do usuário relê status e permissões.
    await this.cache.del(CacheKeys.principal(userId));
    if (result.suspended) {
      try {
        await this.sessions.revokeAllSessions(userId, 'user_suspended');
      } catch (err) {
        // A suspensão já vale: status e permission_version são conferidos em toda requisição e no refresh.
        this.log.warn({ err, userId }, 'user_sessions_revoke_failed');
      }
    }
    return toUserDto(result.user);
  }

  // ─────────────────────────── internos ────────────────────────────

  /** Envio do convite (v1: só registra). Nunca falha a operação: o link já está na resposta. */
  private async notify(user: Pick<UserRecord, 'id' | 'email' | 'name'>, url: string) {
    try {
      await this.mailer.sendInvitation(user.email, user.name, url);
    } catch (err) {
      // Só o tipo do erro: a mensagem de um provedor de e-mail poderia ecoar a URL com o token.
      this.log.warn({ errorType: err instanceof Error ? err.name : typeof err, userId: user.id }, 'invitation_mail_failed');
    }
  }
}
