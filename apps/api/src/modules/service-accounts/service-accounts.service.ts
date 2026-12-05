import { Errors } from '../../shared/errors.js';
import { parseOrThrow } from '../../shared/zod.js';
import type { Scope } from '../access/permissions.js';
import type { UserPrincipal } from '../access/principal.js';
import type { AuditActor } from '../audit/audit.service.js';
import { generateServiceKey } from './service-accounts.keys.js';
import type { ServiceAccountRecord, ServiceAccountsUnitOfWork } from './service-accounts.repository.js';
import {
  createServiceAccountCliSchema,
  SERVICE_ACCOUNT_MAX_DAYS,
  type CreateServiceAccountCliInput,
  type CreateServiceAccountInput,
  type ServiceAccountDto,
} from './service-accounts.schemas.js';

const DAY_MS = 86_400_000;
const NOT_FOUND = 'Conta de serviço não encontrada.';

export interface ServiceAccountCreated {
  serviceAccount: ServiceAccountDto;
  /** `zsk_<prefixo>_<segredo>`. Exibida uma única vez; só o SHA-256 do segredo é persistido. */
  key: string;
}

export function toServiceAccountDto(row: ServiceAccountRecord): ServiceAccountDto {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.keyPrefix,
    scopes: row.scopes,
    status: row.status,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface CreateCommand {
  organizationId: string;
  name: string;
  scopes: Scope[];
  expiresAt: Date | null;
  /** Usuário que criou; `null` quando veio do CLI. */
  createdBy: string | null;
  actor: AuditActor;
  /** O CLI recebe o id da organização pela linha de comando: confere que ela existe. */
  checkOrganization: boolean;
}

/** Contas de serviço (SPEC RF-14, RN-10, §8.5). A autenticação da chave fica em `AuthService`. */
export class ServiceAccountsService {
  constructor(
    private readonly uow: ServiceAccountsUnitOfWork,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async list(actor: UserPrincipal): Promise<{ items: ServiceAccountDto[] }> {
    const rows = await this.uow.repo.list(actor.organizationId);
    return { items: rows.map(toServiceAccountDto) };
  }

  /** `POST /api/admin/service-accounts`: a conta nasce na organização do administrador. */
  async create(actor: UserPrincipal, input: CreateServiceAccountInput): Promise<ServiceAccountCreated> {
    const now = this.clock();
    let expiresAt: Date | null = null;
    if (input.expiresAt !== undefined) {
      expiresAt = new Date(input.expiresAt);
      if (expiresAt.getTime() <= now.getTime()) {
        throw Errors.validation('A data de expiração precisa estar no futuro.', { fields: [{ field: 'body.expiresAt', message: 'Informe uma data futura.' }] });
      }
      if (expiresAt.getTime() > now.getTime() + SERVICE_ACCOUNT_MAX_DAYS * DAY_MS) {
        throw Errors.validation('A chave pode valer por no máximo 10 anos.', { fields: [{ field: 'body.expiresAt', message: 'Informe uma data em até 10 anos.' }] });
      }
    }
    return this.insert(
      { organizationId: actor.organizationId, name: input.name, scopes: input.scopes, expiresAt, createdBy: actor.userId, actor, checkOrganization: false },
      now,
    );
  }

  /** CLI `service-account:create`: entrada da linha de comando, validada aqui. */
  async createForOrganization(input: CreateServiceAccountCliInput, actor: AuditActor): Promise<ServiceAccountCreated> {
    const data = parseOrThrow(createServiceAccountCliSchema, input);
    const now = this.clock();
    const expiresAt = data.expiresInDays ? new Date(now.getTime() + data.expiresInDays * DAY_MS) : null;
    return this.insert(
      { organizationId: data.organizationId, name: data.name, scopes: data.scopes, expiresAt, createdBy: null, actor, checkOrganization: true },
      now,
    );
  }

  /** `DELETE /api/admin/service-accounts/{id}`: idempotente. Revogar de novo não grava nem audita. */
  async revoke(actor: UserPrincipal, id: string): Promise<void> {
    const now = this.clock();
    await this.uow.run(async ({ repo, audit }) => {
      const current = await repo.findById(actor.organizationId, id);
      if (!current) throw Errors.notFound(NOT_FOUND);
      // A condição `status = 'active'` no UPDATE resolve a corrida entre duas revogações simultâneas.
      if (!(await repo.revoke(actor.organizationId, id, now))) return;
      await audit(actor, {
        action: 'service_account.revoked',
        entityType: 'service_account',
        entityId: id,
        before: { status: 'active' },
        after: { status: 'revoked', name: current.name, keyPrefix: current.keyPrefix },
      });
    });
    // Sem cache a invalidar: a chave é conferida no banco a cada requisição (AuthService.authenticateServiceKey).
  }

  private async insert(cmd: CreateCommand, now: Date): Promise<ServiceAccountCreated> {
    const generated = generateServiceKey();
    const account = await this.uow.run(async ({ repo, audit }) => {
      if (cmd.checkOrganization && !(await repo.organizationExists(cmd.organizationId))) throw Errors.notFound('Organização não encontrada.');
      const created = await repo.insert({
        organizationId: cmd.organizationId,
        name: cmd.name,
        keyPrefix: generated.prefix,
        keyHash: generated.secretHash,
        scopes: cmd.scopes,
        expiresAt: cmd.expiresAt,
        createdBy: cmd.createdBy,
        at: now,
      });
      // Sem a chave nem o hash: só o prefixo, que identifica a chave sem autenticar.
      await audit(cmd.actor, {
        action: 'service_account.created',
        entityType: 'service_account',
        entityId: created.id,
        organizationId: cmd.organizationId,
        after: { name: created.name, scopes: created.scopes, keyPrefix: created.keyPrefix, expiresAt: created.expiresAt },
      });
      return created;
    });
    return { serviceAccount: toServiceAccountDto(account), key: generated.key };
  }
}
