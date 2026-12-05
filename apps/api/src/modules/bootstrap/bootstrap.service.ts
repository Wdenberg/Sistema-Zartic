import { parseOrThrow } from '../../shared/zod.js';
import { fullPermissions } from '../access/permissions.js';
import type { AuditActor } from '../audit/audit.service.js';
import { invitationUrl, newInvitation } from '../users/users.invitations.js';
import { createOwnerInputSchema, type CreateOwnerInput } from './bootstrap.schemas.js';
import type { BootstrapUnitOfWork } from './bootstrap.repository.js';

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

export { invitationUrl };

/**
 * Caso de uso de implantação inicial, executado pelo CLI `owner:create` (não há rota HTTP para ele):
 * criar a organização com o proprietário convidado. Contas de serviço ficam no módulo `service-accounts`.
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
}
