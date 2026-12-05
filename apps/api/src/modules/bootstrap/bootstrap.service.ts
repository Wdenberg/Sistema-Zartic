import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import { randomToken, sha256 } from '../../infra/crypto/tokens.js';
import { Errors } from '../../shared/errors.js';
import { fullPermissions } from '../access/permissions.js';
import type { AuditActor } from '../audit/audit.service.js';
import { invitationUrl, newInvitation } from '../users/users.invitations.js';
import {
  createOwnerInputSchema,
  createServiceAccountInputSchema,
  type CreateOwnerInput,
  type CreateServiceAccountInput,
} from './bootstrap.schemas.js';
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

export interface ServiceAccountCreated {
  id: string;
  /** `zsk_<prefixo>_<segredo>`. Exibida uma única vez; só o SHA-256 do segredo é persistido. */
  key: string;
  expiresAt: Date | null;
}

export { invitationUrl };

/** Gera a chave de conta de serviço no formato aceito por `AuthService.authenticateServiceKey`. */
export function generateServiceKey(): { key: string; prefix: string; secretHash: string } {
  const prefix = randomBytes(6).toString('hex');
  const secret = randomToken(32);
  return { key: `zsk_${prefix}_${secret}`, prefix, secretHash: sha256(secret) };
}

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.map((i) => ({ field: i.path.map(String).join('.'), message: i.message }));
    throw Errors.validation('Dados inválidos.', { fields });
  }
  return result.data;
}

/**
 * Casos de uso de implantação inicial, executados pelos CLIs (não há rota HTTP para eles):
 * criar a organização com o proprietário convidado e emitir chaves de contas de serviço.
 */
export class BootstrapService {
  constructor(
    private readonly uow: BootstrapUnitOfWork,
    private readonly config: BootstrapConfig,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async createOwner(input: CreateOwnerInput, actor: AuditActor): Promise<OwnerCreated> {
    const data = parse(createOwnerInputSchema, input);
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

  async createServiceAccount(input: CreateServiceAccountInput, actor: AuditActor): Promise<ServiceAccountCreated> {
    const data = parse(createServiceAccountInputSchema, input);
    const now = this.clock();
    const expiresAt = data.expiresInDays ? new Date(now.getTime() + data.expiresInDays * 86_400_000) : null;
    const generated = generateServiceKey();

    const id = await this.uow.run(async ({ repo, audit }) => {
      if (!(await repo.organizationExists(data.organizationId))) throw Errors.notFound('Organização não encontrada.');
      const account = await repo.insertServiceAccount({
        organizationId: data.organizationId,
        name: data.name,
        keyPrefix: generated.prefix,
        keyHash: generated.secretHash,
        scopes: data.scopes,
        expiresAt,
        at: now,
      });
      await audit(actor, {
        action: 'service_account.created',
        entityType: 'service_account',
        entityId: account.id,
        organizationId: data.organizationId,
        after: { name: data.name, scopes: data.scopes, keyPrefix: generated.prefix, expiresAt },
      });
      return account.id;
    });

    return { id, key: generated.key, expiresAt };
  }
}
