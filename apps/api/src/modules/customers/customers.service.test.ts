import { beforeEach, describe, expect, it } from 'vitest';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { FakeCustomersUnitOfWork } from '../../../test/fakes/customers-uow.js';
import { CacheKeys, MemoryCache } from '../../infra/cache/cache.js';
import { AppError } from '../../shared/errors.js';
import { encodeCursor } from '../../shared/pagination.js';
import type { UserPrincipal } from '../access/principal.js';
import { escapeLike } from './customers.repository.js';
import {
  createCustomerBodySchema,
  DUPLICATES_MESSAGE,
  IMPORT_COUNT_MESSAGE,
  importCustomersBodySchema,
  NAME_REQUIRED_MESSAGE,
  SOURCE_ID_REQUIRED_MESSAGE,
} from './customers.schemas.js';
import { CustomersService, findDuplicateSourceIds, toCustomerValues } from './customers.service.js';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';

function principal(organizationId = ORG_A): UserPrincipal {
  return { kind: 'user', userId: '00000000-0000-4000-8000-0000000000a1', organizationId, name: 'Analista', email: 'analista@empresa.invalid', role: 'member', scopes: new Set(), sessionId: 's' };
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

/** Mensagens dos issues do Zod (as que viram `details.fields` na resposta 400). */
function issues(input: unknown): string[] {
  const parsed = importCustomersBodySchema.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
}

const item = (sourceId: string, name = `Cliente ${sourceId}`) => ({ sourceId, name });

describe('regras de importação (RN-20) — cenários de tests/api.mjs da versão Sites', () => {
  it('aceita de 1 a 1000 clientes; 0 ou 1001 → mensagem da versão Sites', () => {
    expect(issues({ source: 'csv', customers: [item('1')] })).toEqual([]);
    expect(issues({ source: 'csv', customers: Array.from({ length: 1000 }, (_, i) => item(String(i))) })).toEqual([]);
    expect(issues({ source: 'csv', customers: [] })).toEqual([`customers: ${IMPORT_COUNT_MESSAGE}`]);
    expect(issues({ source: 'csv', customers: Array.from({ length: 1001 }, (_, i) => item(String(i))) })).toEqual([`customers: ${IMPORT_COUNT_MESSAGE}`]);
    expect(issues({ source: 'csv' })).toEqual([`customers: ${IMPORT_COUNT_MESSAGE}`]);
  });

  it('todo cliente precisa de nome (ausente ou só espaços)', () => {
    expect(issues({ source: 'csv', customers: [{ sourceId: '1' }] })).toEqual([`customers.0.name: ${NAME_REQUIRED_MESSAGE}`]);
    expect(issues({ source: 'auvo', customers: [item('1'), { sourceId: '2', name: '   ' }] })).toEqual([`customers.1.name: ${NAME_REQUIRED_MESSAGE}`]);
  });

  it('csv e auvo exigem sourceId (ausente ou vazio)', () => {
    expect(issues({ source: 'csv', customers: [{ name: 'Sem ID' }] })).toEqual([`customers.0.sourceId: ${SOURCE_ID_REQUIRED_MESSAGE}`]);
    expect(issues({ source: 'auvo', customers: [{ name: 'Sem ID', sourceId: ' ' }] })).toEqual([`customers.0.sourceId: ${SOURCE_ID_REQUIRED_MESSAGE}`]);
  });

  it('origem só csv ou auvo; campos desconhecidos e textos acima do limite são recusados', () => {
    expect(issues({ source: 'manual', customers: [item('1')] })).toHaveLength(1);
    expect(issues({ source: 'csv', customers: [{ ...item('1'), source: 'csv' }] })).toHaveLength(1);
    expect(issues({ source: 'csv', customers: [{ ...item('1'), document: '1'.repeat(31) }] })).toEqual(['customers.0.document: Use no máximo 30 caracteres.']);
    expect(issues({ source: 'csv', customers: [item('x'.repeat(81))] })).toEqual(['customers.0.sourceId: Use no máximo 80 caracteres.']);
    expect(issues({ source: 'csv', customers: [{ ...item('1'), phone: '9'.repeat(251) }] })).toEqual(['customers.0.phone: Use no máximo 250 caracteres.']);
    const attributes = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`col${i}`, 'v']));
    expect(issues({ source: 'csv', customers: [{ ...item('1'), attributes }] })).toEqual(['customers.0.attributes: Use no máximo 20 atributos extras.']);
  });

  it('textos são aparados; vazio vira sem valor e active ausente = ativo', () => {
    const parsed = createCustomerBodySchema.parse({ name: '  Condomínio Fictício  ', city: '  ', document: ' 12.345.678/0001-90 ' });
    expect(toCustomerValues(parsed)).toEqual({
      name: 'Condomínio Fictício',
      document: '12.345.678/0001-90',
      active: true,
      address: null,
      city: null,
      contact: null,
      email: null,
      phone: null,
      attributes: {},
    });
    expect(toCustomerValues(createCustomerBodySchema.parse({ name: 'X', active: false })).active).toBe(false);
  });

  it('IDs repetidos: cada um listado uma vez, na ordem em que aparecem', () => {
    expect(findDuplicateSourceIds([item('2'), item('1'), item('2'), item('1'), item('2'), item('3')])).toEqual(['2', '1']);
    expect(findDuplicateSourceIds([item('1'), item('2')])).toEqual([]);
  });

  it('escapeLike neutraliza curingas e a barra invertida', () => {
    expect(escapeLike('50%_off\\x')).toBe('50\\%\\_off\\\\x');
  });
});

describe('CustomersService', () => {
  let uow: FakeCustomersUnitOfWork;
  let cache: MemoryCache;
  let clock: FakeClock;
  let service: CustomersService;

  beforeEach(() => {
    uow = new FakeCustomersUnitOfWork();
    clock = fakeClock();
    cache = new MemoryCache(() => clock().getTime());
    service = new CustomersService(uow, cache, clock);
  });

  describe('import', () => {
    it('IDs repetidos recusam o lote inteiro com details.duplicates, sem gravar nem auditar', async () => {
      const err = await rejection(service.import(principal(), { source: 'csv', customers: [item('2'), item('3'), item('2')] }));
      expect(err.statusCode).toBe(400);
      expect(err.code).toBe('VALIDATION_ERROR');
      expect(err.message).toBe(DUPLICATES_MESSAGE);
      expect(err.details).toEqual({ duplicates: ['2'], duplicateCount: 1 });
      expect(uow.state.customers.size).toBe(0);
      expect(uow.state.audit).toEqual([]);
      expect(uow.repo.upsertCalls).toEqual([]);
    });

    it('upsert: importar duas vezes não duplica; só o que mudou conta como atualizado', async () => {
      const first = await service.import(principal(), { source: 'auvo', customers: [{ sourceId: '1', name: 'Cliente fictício', active: true }, item('2')] });
      expect(first).toEqual({ created: 2, updated: 0, total: 2 });

      const again = await service.import(principal(), { source: 'auvo', customers: [{ sourceId: '1', name: 'Cliente fictício', active: true }, item('2')] });
      expect(again).toEqual({ created: 0, updated: 0, total: 2 });

      const changed = await service.import(principal(), { source: 'auvo', customers: [{ sourceId: '1', name: 'Nome atualizado', active: false }] });
      expect(changed).toEqual({ created: 0, updated: 1, total: 1 });
      const updated = [...uow.state.customers.values()].find((c) => c.sourceId === '1');
      expect(updated).toMatchObject({ name: 'Nome atualizado', active: false, revision: 2 });
      expect(uow.state.customers.size).toBe(2);
    });

    it('auditoria customer.imported só com origem e contagens (sem a lista de clientes)', async () => {
      await service.import(principal(), { source: 'csv', customers: [{ ...item('1'), email: 'contato@cliente.invalid' }] });
      expect(uow.state.audit).toHaveLength(1);
      expect(uow.state.audit[0]?.entry).toEqual({ action: 'customer.imported', entityType: 'customer', after: { source: 'csv', created: 1, updated: 0, total: 1 } });
      expect(JSON.stringify(uow.state.audit)).not.toContain('contato@cliente.invalid');
    });

    it('grava na organização do principal e invalida a visão geral e os relatórios (nome do cliente) depois do commit', async () => {
      await cache.set(CacheKeys.overview(ORG_A), { customers: 0 }, 60);
      await cache.set(CacheKeys.overview(ORG_B), { customers: 9 }, 60);
      await cache.set(CacheKeys.reportDataVersion(ORG_A), 'versao-anterior', 60);
      await cache.set(CacheKeys.reportDataVersion(ORG_B), 'versao-da-b', 60);
      await service.import(principal(ORG_A), { source: 'csv', customers: [item('1')] });
      expect(uow.repo.upsertCalls[0]?.organizationId).toBe(ORG_A);
      expect(await cache.get(CacheKeys.overview(ORG_A))).toBeUndefined();
      expect(await cache.get(CacheKeys.overview(ORG_B))).toEqual({ customers: 9 });
      expect(await cache.get(CacheKeys.reportDataVersion(ORG_A))).not.toBe('versao-anterior');
      expect(await cache.get(CacheKeys.reportDataVersion(ORG_B))).toBe('versao-da-b');
    });

    it('falha na gravação: nada fica gravado nem auditado, e a visão geral não é invalidada', async () => {
      await cache.set(CacheKeys.overview(ORG_A), { customers: 0 }, 60);
      uow.repo.upsertImported = async () => {
        throw new Error('db down');
      };
      await expect(service.import(principal(), { source: 'csv', customers: [item('1')] })).rejects.toThrow('db down');
      expect(uow.state.audit).toEqual([]);
      expect(await cache.get(CacheKeys.overview(ORG_A))).toEqual({ customers: 0 });
      expect(await cache.get(CacheKeys.reportDataVersion(ORG_A))).toBeUndefined();
    });
  });

  describe('create', () => {
    it('cria cliente manual na organização do principal, audita customer.created e invalida a visão geral', async () => {
      await cache.set(CacheKeys.overview(ORG_A), { customers: 0 }, 60);
      const dto = await service.create(principal(), createCustomerBodySchema.parse({ name: 'Cliente manual', document: '12.345.678/0001-90' }));
      expect(dto).toMatchObject({ source: 'manual', sourceId: null, name: 'Cliente manual', active: true, revision: 1, createdAt: clock().toISOString() });
      expect([...uow.state.customers.values()][0]?.organizationId).toBe(ORG_A);
      expect(uow.state.audit[0]?.entry).toEqual({
        action: 'customer.created',
        entityType: 'customer',
        entityId: dto.id,
        after: { name: 'Cliente manual', document: '12.345.678/0001-90', active: true, source: 'manual' },
      });
      expect(await cache.get(CacheKeys.overview(ORG_A))).toBeUndefined();
    });

    it('dois cadastros manuais com o mesmo nome e documento são clientes distintos (RN-21)', async () => {
      const input = createCustomerBodySchema.parse({ name: 'Mesmo nome', document: '12.345.678/0001-90' });
      const a = await service.create(principal(), input);
      const b = await service.create(principal(), input);
      expect(a.id).not.toBe(b.id);
    });
  });

  describe('list', () => {
    it('só a organização do principal; paginação estável por (nome, id)', async () => {
      for (const name of ['Bravo', 'Alfa', 'Alfa', 'Charlie']) await service.create(principal(ORG_A), createCustomerBodySchema.parse({ name }));
      await service.create(principal(ORG_B), createCustomerBodySchema.parse({ name: 'Alfa de outra organização' }));

      const p1 = await service.list(principal(), { limit: 2 });
      expect(p1.items.map((c) => c.name)).toEqual(['Alfa', 'Alfa']);
      expect(p1.nextCursor).not.toBeNull();
      const p2 = await service.list(principal(), { limit: 2, cursor: p1.nextCursor ?? undefined });
      expect(p2.items.map((c) => c.name)).toEqual(['Bravo', 'Charlie']);
      expect(p2.nextCursor).toBeNull();
    });

    it('cursor adulterado → 400', async () => {
      expect((await rejection(service.list(principal(), { limit: 10, cursor: 'lixo' }))).statusCode).toBe(400);
      expect((await rejection(service.list(principal(), { limit: 10, cursor: encodeCursor(['Alfa', 'nao-e-uuid']) }))).statusCode).toBe(400);
    });
  });
});
