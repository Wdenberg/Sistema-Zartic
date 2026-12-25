import { Errors } from '../../shared/errors.js';
import { parseOrThrow } from '../../shared/zod.js';
import { fullPermissions } from '../access/permissions.js';
import { initialArticles } from '../articles/articles.content.js';
import { initialCategories } from '../catalog/catalog.content.js';
import type { AuditActor } from '../audit/audit.service.js';
import { invitationUrl, newInvitation } from '../users/users.invitations.js';
import { createOwnerInputSchema, reissueAccessInputSchema, type CreateOwnerInput, type ReissueAccessInput } from './bootstrap.schemas.js';
import type { BootstrapUnitOfWork, BootstrapUserRecord } from './bootstrap.repository.js';

export interface BootstrapConfig {
  /** `PUBLIC_APP_URL`: base do link de convite. */
  publicAppUrl: string;
  inviteTtlSeconds: number;
}

export interface OwnerCreated {
  organizationId: string;
  userId: string;
  /** `${PUBLIC_APP_URL}/convite#token=...` — o token vai no fragmento, que não chega a servidores nem logs. */
  invitationUrl: string;
  expiresAt: Date;
}

export interface AccessReissued {
  userId: string;
  organizationId: string;
  role: BootstrapUserRecord['role'];
  /** `invited`: convite novo. `active`: o link redefine a senha; a senha atual vale até ele ser usado. */
  status: 'invited' | 'active';
  invitationUrl: string;
  expiresAt: Date;
  revokedInvitations: number;
}

export { invitationUrl };

/**
 * Casos de uso de operação do servidor, executados por CLI (não há rota HTTP para eles):
 *  - `owner:create`: criar a organização com o proprietário convidado;
 *  - `user:reinvite`: reemitir o link de acesso de qualquer usuário (RF-15, ADR-016).
 * Contas de serviço ficam no módulo `service-accounts`.
 */
export class BootstrapService {
  constructor(
    private readonly uow: BootstrapUnitOfWork,
    private readonly config: BootstrapConfig,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async createOwner(input: CreateOwnerInput, actor: AuditActor): Promise<OwnerCreated> {
    const data = parseOrThrow(createOwnerInputSchema, input);
    const now = this.clock();
    const { token, tokenHash, expiresAt } = newInvitation(now, this.config.inviteTtlSeconds);

    const ids = await this.uow.run(async ({ repo, audit }) => {
      const org = await repo.insertOrganization({ name: data.organizationName, at: now });
      await repo.insertArticles(initialArticles(org.id, now));
      await repo.insertCategories(initialCategories(org.id, now));
      const user = await repo.insertOwner({ organizationId: org.id, name: data.name, email: data.email, permissions: fullPermissions, at: now });
      await repo.insertInvitation({ userId: user.id, tokenHash, expiresAt, at: now });
      await audit(actor, { action: 'organization.created', entityType: 'organization', entityId: org.id, organizationId: org.id, after: { name: data.organizationName } });
      await audit(actor, {
        action: 'user.invited',
        entityType: 'user',
        entityId: user.id,
        organizationId: org.id,
        after: { name: data.name, email: data.email, role: 'owner', status: 'invited', invitationExpiresAt: expiresAt },
      });
      return { organizationId: org.id, userId: user.id };
    });

    return { ...ids, invitationUrl: invitationUrl(this.config.publicAppUrl, token), expiresAt };
  }

  /**
   * RF-15: reemite o link de acesso de um usuário `invited` ou `active`, inclusive o proprietário.
   * Revoga os links pendentes. Para `active`, o link redefine a senha e, ao ser usado, encerra todas as
   * sessões (o aceite fica em `AuthService.acceptInvitation`). Usuário suspenso → 422: reativar é decisão
   * do administrador (RF-11), não do link.
   */
  async reissueAccess(input: ReissueAccessInput, actor: AuditActor): Promise<AccessReissued> {
    const { email } = parseOrThrow(reissueAccessInputSchema, input);
    const now = this.clock();
    const { token, tokenHash, expiresAt } = newInvitation(now, this.config.inviteTtlSeconds);

    const result = await this.uow.run(async ({ repo, audit }) => {
      const user = await repo.findUserByEmail(email);
      if (!user) throw Errors.notFound('Nenhum usuário com este e-mail.');
      if (user.status === 'suspended') {
        throw Errors.unprocessable('Este usuário está suspenso. Reative o acesso pelo menu de administração antes de reemitir o link.');
      }
      const status = user.status;
      const revokedInvitations = await repo.revokePendingInvitations(user.id, now);
      await repo.insertInvitation({ userId: user.id, tokenHash, expiresAt, at: now });
      await audit(actor, {
        action: 'user.invitation_resent',
        entityType: 'user',
        entityId: user.id,
        organizationId: user.organizationId,
        after: { status, invitationExpiresAt: expiresAt, revokedInvitations },
      });
      return { userId: user.id, organizationId: user.organizationId, role: user.role, status, revokedInvitations };
    });

    return { ...result, invitationUrl: invitationUrl(this.config.publicAppUrl, token), expiresAt };
  }
}
