import { describe, expect, it } from 'vitest';
import { AppError } from '../../shared/errors.js';
import { encodeCursor } from '../../shared/pagination.js';
import type { UserPrincipal } from '../access/principal.js';
import type { AuditRecord, AuditRepository, ListAuditFilter } from './audit.repository.js';
import { AuditQueryService, diff, redact } from './audit.service.js';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';

function principal(organizationId = ORG_A): UserPrincipal {
  return { kind: 'user', userId: '00000000-0000-4000-8000-0000000000a1', organizationId, name: 'Admin', email: 'admin@empresa.invalid', role: 'member', scopes: new Set(), sessionId: 's' };
}

/** Repositório em memória com a mesma semântica do Drizzle: tenant, filtros, ordem e cursor. */
function fakeAuditRepo(rows: (AuditRecord & { organizationId: string })[]) {
  const calls: { organizationId: string; filter: ListAuditFilter }[] = [];
  const repo: AuditRepository = {
    async list(organizationId, filter) {
      calls.push({ organizationId, filter });
      return rows
        .filter((r) => r.organizationId === organizationId)
        .filter((r) => !filter.action || r.action === filter.action)
        .filter((r) => !filter.actorId || r.actorId === filter.actorId)
        .filter((r) => !filter.from || r.createdAt >= filter.from)
        .filter((r) => !filter.to || r.createdAt < filter.to)
        .sort((a, b) => (a.cursorAt === b.cursorAt ? (a.id < b.id ? 1 : -1) : a.cursorAt < b.cursorAt ? 1 : -1))
        .filter((r) => !filter.before || r.cursorAt < filter.before.at || (r.cursorAt === filter.before.at && r.id < filter.before.id))
        .slice(0, filter.take)
        .map(({ organizationId: _org, ...r }) => r);
    },
  };
  return { repo, calls };
}

function row(i: number, organizationId = ORG_A, at = `2026-12-02T12:00:00.${String(i).padStart(6, '0')}Z`): AuditRecord & { organizationId: string } {
  return {
    organizationId,
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    actorType: 'user',
    actorId: null,
    actorName: 'Admin',
    action: i % 2 ? 'user.invited' : 'user.updated',
    entityType: 'user',
    entityId: `e-${i}`,
    before: null,
    after: { name: `n${i}` },
    requestId: 'req-1',
    ip: '127.0.0.1',
    userAgent: 'vitest',
    createdAt: new Date(at.slice(0, 23) + 'Z'),
    cursorAt: at,
  };
}

const baseQuery = { limit: 50 } as const;

describe('AuditQueryService.list', () => {
  it('filtra sempre pela organização do principal e repassa os filtros', async () => {
    const { repo, calls } = fakeAuditRepo([row(1), row(2, ORG_B)]);
    const service = new AuditQueryService(repo);
    const page = await service.list(principal(), {
      ...baseQuery,
      action: 'user.invited',
      entityType: 'user',
      entityId: 'e-1',
      actorId: '00000000-0000-4000-8000-0000000000a1',
      from: '2026-12-01T00:00:00-03:00',
      to: '2026-12-03T00:00:00Z',
    });
    expect(calls[0]).toEqual({
      organizationId: ORG_A,
      filter: {
        action: 'user.invited',
        entityType: 'user',
        entityId: 'e-1',
        actorId: '00000000-0000-4000-8000-0000000000a1',
        from: new Date('2026-12-01T03:00:00Z'),
        to: new Date('2026-12-03T00:00:00Z'),
        take: 51,
        before: undefined,
      },
    });
    expect(page.items.every((i) => i.id !== row(2).id)).toBe(true);
  });

  it('pagina por (created_at desc, id desc) com cursor de microssegundos, inclusive no mesmo instante', async () => {
    // 3 linhas no mesmo microssegundo (mesma transação) + 3 em microssegundos distintos do mesmo milissegundo.
    const same = '2026-12-02T12:00:00.000500Z';
    const rows = [row(1), row(2), row(3), row(4, ORG_A, same), row(5, ORG_A, same), row(6, ORG_A, same)];
    const { repo } = fakeAuditRepo(rows);
    const service = new AuditQueryService(repo);

    const ids: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await service.list(principal(), { limit: 2, ...(cursor ? { cursor } : {}) });
      expect(page.items.length).toBeLessThanOrEqual(2);
      ids.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);

    expect(pages).toBe(3);
    expect(ids).toEqual([row(6).id, row(5).id, row(4).id, row(3).id, row(2).id, row(1).id]);
  });

  it('400 para cursor adulterado (formato, data sem microssegundos ou id inválido)', async () => {
    const service = new AuditQueryService(fakeAuditRepo([]).repo);
    for (const cursor of ['xyz', encodeCursor(['2026-12-02T12:00:00.000Z', row(1).id]), encodeCursor(['2026-12-02T12:00:00.000000Z', 'nao-uuid']), encodeCursor(['a'])]) {
      const err = await service.list(principal(), { limit: 10, cursor }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe('VALIDATION_ERROR');
    }
  });

  it('devolve datas em ISO e nunca expõe o campo interno do cursor', async () => {
    const service = new AuditQueryService(fakeAuditRepo([row(7)]).repo);
    const page = await service.list(principal(), baseQuery);
    expect(page.items[0]).toMatchObject({ createdAt: '2026-12-02T12:00:00.000Z', after: { name: 'n7' }, before: null });
    expect(page.items[0]).not.toHaveProperty('cursorAt');
    expect(page.nextCursor).toBeNull();
  });
});

describe('redact', () => {
  it('remove segredos em qualquer nível, mesmo com nomes variados', () => {
    const out = redact({
      name: 'Ana',
      password: 'x',
      passwordHash: 'y',
      nested: { apiKey: 'k', apiToken: 't', api_key: 'k2', refreshToken: 'r', sealed: 's', list: [{ secret: 'z', ok: 1 }] },
      headers: { authorization: 'Bearer abc', cookie: 'a=b' },
    });
    expect(out).toEqual({
      name: 'Ana',
      password: '[redacted]',
      passwordHash: '[redacted]',
      nested: { apiKey: '[redacted]', apiToken: '[redacted]', api_key: '[redacted]', refreshToken: '[redacted]', sealed: '[redacted]', list: [{ secret: '[redacted]', ok: 1 }] },
      headers: { authorization: '[redacted]', cookie: '[redacted]' },
    });
  });

  it('serializa datas em ISO e preserva primitivos e null', () => {
    expect(redact({ at: new Date('2026-12-02T12:00:00.000Z'), n: 1, b: false, z: null, u: undefined })).toEqual({
      at: '2026-12-02T12:00:00.000Z', n: 1, b: false, z: null, u: null,
    });
    expect(redact('texto')).toBe('texto');
  });

  it('limita a profundidade para não recursar indefinidamente', () => {
    let deep: Record<string, unknown> = { password: 'x' };
    for (let i = 0; i < 10; i++) deep = { child: deep };
    expect(() => redact(deep)).not.toThrow();
  });
});

describe('diff', () => {
  it('devolve só os campos alterados', () => {
    expect(diff({ name: 'Ana', status: 'active', permissions: { a: 'view' } }, { name: 'Ana', status: 'suspended', permissions: { a: 'view' } })).toEqual({
      before: { status: 'active' },
      after: { status: 'suspended' },
    });
  });

  it('detecta campos adicionados, removidos e objetos aninhados', () => {
    expect(diff({ a: 1, p: { x: 'view' } }, { b: 2, p: { x: 'edit' } })).toEqual({
      before: { a: 1, b: undefined, p: { x: 'view' } },
      after: { a: undefined, b: 2, p: { x: 'edit' } },
    });
  });

  it('sem mudança → objetos vazios', () => {
    expect(diff({ a: 1 }, { a: 1 })).toEqual({ before: {}, after: {} });
  });
});
