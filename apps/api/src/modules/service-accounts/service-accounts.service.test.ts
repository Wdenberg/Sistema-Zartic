import { beforeEach, describe, expect, it } from 'vitest';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { FakeServiceAccountsUnitOfWork } from '../../../test/fakes/service-accounts-uow.js';
import { sha256 } from '../../infra/crypto/tokens.js';
import { AppError } from '../../shared/errors.js';
import type { UserPrincipal } from '../access/principal.js';
import { SERVICE_KEY_PATTERN } from '../auth/auth.service.js';
import { generateServiceKey } from './service-accounts.keys.js';
import { ServiceAccountsService } from './service-accounts.service.js';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';
const ADMIN_ID = '00000000-0000-4000-8000-0000000000a1';
const DAY = 86_400_000;

function principal(organizationId = ORG_A): UserPrincipal {
  return { kind: 'user', userId: ADMIN_ID, organizationId, name: 'Admin', email: 'admin@empresa.invalid', role: 'member', scopes: new Set(), sessionId: 'sess-1' };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('esperava rejeição');
}

function splitKey(key: string) {
  const match = SERVICE_KEY_PATTERN.exec(key);
  expect(match).not.toBeNull();
  const [, prefix, secret] = match as unknown as [string, string, string];
  return { prefix, secret };
}

describe('generateServiceKey', () => {
  it('gera zsk_<12 alfanuméricos>_<43 base64url> aceito pela autenticação, com o SHA-256 do segredo', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const g = generateServiceKey();
      expect(g.key).toMatch(/^zsk_[A-Za-z0-9]{12}_[A-Za-z0-9_-]{43}$/);
      expect(SERVICE_KEY_PATTERN.test(g.key)).toBe(true);
      const { prefix, secret } = splitKey(g.key);
      expect(prefix).toBe(g.prefix);
      expect(g.secretHash).toBe(sha256(secret));
      seen.add(g.prefix);
    }
    expect(seen.size).toBe(50);
  });
});

describe('ServiceAccountsService', () => {
  let uow: FakeServiceAccountsUnitOfWork;
  let clock: FakeClock;
  let service: ServiceAccountsService;
  const admin = principal();

  beforeEach(() => {
    uow = new FakeServiceAccountsUnitOfWork();
    uow.state.orgs.add(ORG_A);
    clock = fakeClock();
    service = new ServiceAccountsService(uow, clock);
  });

  describe('create', () => {
    it('cria na organização do administrador, devolve a chave uma vez e guarda só o SHA-256 do segredo', async () => {
      const expiresAt = new Date(clock().getTime() + 30 * DAY).toISOString();
      const out = await service.create(admin, { name: 'Importador', scopes: ['recruitment:import'], expiresAt });

      const { prefix, secret } = splitKey(out.key);
      expect(out.serviceAccount).toMatchObject({
        name: 'Importador',
        keyPrefix: prefix,
        scopes: ['recruitment:import'],
        status: 'active',
        expiresAt,
        createdBy: ADMIN_ID,
        revokedAt: null,
        lastUsedAt: null,
      });
      expect(JSON.stringify(out.serviceAccount)).not.toMatch(/hash/i);
      expect(JSON.stringify(out.serviceAccount)).not.toContain(secret);

      const stored = uow.stored(out.serviceAccount.id);
      expect(stored).toMatchObject({ organizationId: ORG_A, keyPrefix: prefix, keyHash: sha256(secret) });
      expect(JSON.stringify(stored)).not.toContain(secret);
    });

    it('audita service_account.created sem a chave, o segredo ou o hash', async () => {
      const out = await service.create(admin, { name: 'Importador', scopes: ['recruitment:import', 'customers:view'] });
      const { secret } = splitKey(out.key);

      expect(uow.audit).toHaveLength(1);
      expect(uow.audit[0]?.entry).toMatchObject({
        action: 'service_account.created',
        entityType: 'service_account',
        entityId: out.serviceAccount.id,
        organizationId: ORG_A,
        after: { name: 'Importador', scopes: ['recruitment:import', 'customers:view'], keyPrefix: out.serviceAccount.keyPrefix, expiresAt: null },
      });
      expect(uow.audit[0]?.actor).toMatchObject({ kind: 'user', userId: ADMIN_ID });
      const dump = JSON.stringify(uow.audit);
      expect(dump).not.toContain(out.key);
      expect(dump).not.toContain(secret);
      expect(dump).not.toContain(sha256(secret));
    });

    it('400 para expiração no passado, no instante atual ou além de 10 anos, sem gravar', async () => {
      for (const at of [new Date(clock().getTime() - 1000), clock(), new Date(clock().getTime() + 3651 * DAY)]) {
        const err = await rejection(service.create(admin, { name: 'X', scopes: ['recruitment:import'], expiresAt: at.toISOString() }));
        expect(err.code).toBe('VALIDATION_ERROR');
      }
      expect(uow.state.accounts.size).toBe(0);
      expect(uow.audit).toHaveLength(0);
    });

    it('aceita expiração com fuso horário e grava em UTC', async () => {
      const out = await service.create(admin, { name: 'X', scopes: ['recruitment:import'], expiresAt: '2027-01-01T00:00:00-03:00' });
      expect(out.serviceAccount.expiresAt).toBe('2027-01-01T03:00:00.000Z');
    });
  });

  describe('createForOrganization (CLI)', () => {
    it('valida a entrada da linha de comando e calcula a expiração em dias', async () => {
      const out = await service.createForOrganization({ organizationId: ORG_A, name: ' Importador ', scopes: ['recruitment:import'], expiresInDays: 90 }, { kind: 'system', name: 'cli:test' });
      expect(out.serviceAccount).toMatchObject({ name: 'Importador', createdBy: null, expiresAt: new Date(clock().getTime() + 90 * DAY).toISOString() });
      expect(uow.audit[0]?.actor).toEqual({ kind: 'system', name: 'cli:test' });
      expect(uow.audit[0]?.entry.organizationId).toBe(ORG_A);
    });

    it('rejeita escopo fora de allScopes, lista vazia, escopos repetidos e organização inexistente', async () => {
      const actor = { kind: 'system', name: 'cli:test' } as const;
      const code = async (scopes: string[], organizationId = ORG_A) =>
        (await rejection(service.createForOrganization({ organizationId, name: 'X', scopes }, actor))).code;
      expect(await code(['tudo:liberado'])).toBe('VALIDATION_ERROR');
      expect(await code([])).toBe('VALIDATION_ERROR');
      expect(await code(['customers:view', 'customers:view'])).toBe('VALIDATION_ERROR');
      expect(await code(['customers:view'], 'nao-uuid')).toBe('VALIDATION_ERROR');
      expect(await code(['customers:view'], ORG_B)).toBe('NOT_FOUND');
      expect(uow.state.accounts.size).toBe(0);
      expect(uow.audit).toHaveLength(0);
    });
  });

  describe('list', () => {
    it('só a organização do principal, das mais novas para as mais antigas, sem hash', async () => {
      const first = await service.create(admin, { name: 'Primeira', scopes: ['recruitment:import'] });
      clock.advanceSeconds(10);
      const second = await service.create(admin, { name: 'Segunda', scopes: ['recruitment:import'] });
      uow.state.orgs.add(ORG_B);
      await service.create(principal(ORG_B), { name: 'Da B', scopes: ['recruitment:import'] });

      const { items } = await service.list(admin);
      expect(items.map((i) => i.id)).toEqual([second.serviceAccount.id, first.serviceAccount.id]);
      expect(JSON.stringify(items)).not.toMatch(/keyHash|hash/i);
      expect((await service.list(principal(ORG_B))).items.map((i) => i.name)).toEqual(['Da B']);
    });
  });

  describe('revoke', () => {
    it('revoga e audita service_account.revoked; repetir é idempotente e não audita de novo', async () => {
      const out = await service.create(admin, { name: 'Importador', scopes: ['recruitment:import'] });
      clock.advanceSeconds(60);
      await service.revoke(admin, out.serviceAccount.id);

      expect(uow.stored(out.serviceAccount.id)).toMatchObject({ status: 'revoked', revokedAt: clock() });
      const revoked = uow.audit.filter((a) => a.entry.action === 'service_account.revoked');
      expect(revoked).toHaveLength(1);
      expect(revoked[0]?.entry).toMatchObject({ entityId: out.serviceAccount.id, before: { status: 'active' }, after: { status: 'revoked' } });
      expect(JSON.stringify(uow.audit)).not.toContain(out.key);

      await service.revoke(admin, out.serviceAccount.id);
      expect(uow.audit.filter((a) => a.entry.action === 'service_account.revoked')).toHaveLength(1);
    });

    it('404 para conta inexistente ou de outra organização, sem alterar nada', async () => {
      const out = await service.create(admin, { name: 'Importador', scopes: ['recruitment:import'] });
      expect((await rejection(service.revoke(principal(ORG_B), out.serviceAccount.id))).code).toBe('NOT_FOUND');
      expect((await rejection(service.revoke(admin, '00000000-0000-4000-8000-0000000000ff'))).code).toBe('NOT_FOUND');
      expect(uow.stored(out.serviceAccount.id)?.status).toBe('active');
    });
  });
});
