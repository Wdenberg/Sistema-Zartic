import { beforeEach, describe, expect, it } from 'vitest';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { CacheKeys, MemoryCache } from '../../infra/cache/cache.js';
import type { Scope } from '../access/permissions.js';
import type { UserPrincipal } from '../access/principal.js';
import type { OverviewCounts, OverviewRepository } from './overview.repository.js';
import { currentPeriod, OverviewService } from './overview.service.js';

const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';
const TZ = 'America/Recife';

const principal = (scopes: Scope[], organizationId = ORG_A): UserPrincipal => ({
  kind: 'user',
  userId: '00000000-0000-4000-a000-000000000001',
  organizationId,
  name: 'Pessoa Teste',
  email: 'pessoa@empresa.invalid',
  role: 'member',
  scopes: new Set(scopes),
  sessionId: '00000000-0000-4000-a000-000000000099',
});

describe('OverviewService', () => {
  let clock: FakeClock;
  let cache: MemoryCache;
  let calls: { organizationId: string; period: string; now: string }[];
  let counts: OverviewCounts;
  let service: OverviewService;

  beforeEach(() => {
    clock = fakeClock('2026-12-10T15:00:00.000Z');
    cache = new MemoryCache(() => clock().getTime());
    calls = [];
    counts = { activeCustomers: 12, tasks: 30, tickets: 7, failedSyncs: 2, lateProcesses: 3, latePeopleProcesses: 1 };
    const repo: OverviewRepository = {
      async counts(organizationId, period, now) {
        calls.push({ organizationId, period, now: now.toISOString() });
        return { ...counts };
      },
    };
    service = new OverviewService(repo, cache, clock, TZ);
  });

  it('devolve só agregados, com a competência atual e o momento do cálculo', async () => {
    expect(await service.get(principal(['home:view']))).toEqual({
      generatedAt: '2026-12-10T15:00:00.000Z',
      customers: { active: 12 },
      operations: { period: '2026-12', tasks: 30, tickets: 7 },
      sync: { failed: 2 },
      processes: null,
    });
    expect(calls).toEqual([{ organizationId: ORG_A, period: '2026-12', now: '2026-12-10T15:00:00.000Z' }]);
  });

  it('processos só com processes:view; os de DP só com peopleProcesses:view (RN-47)', async () => {
    expect((await service.get(principal(['home:view', 'processes:view']))).processes).toEqual({ late: 3 });
    expect((await service.get(principal(['home:view', 'processes:view', 'peopleProcesses:view']))).processes).toEqual({ late: 4 });
    // Um cálculo só para a organização: o cache guarda os agregados sem filtro, e cada resposta filtra.
    expect(calls).toHaveLength(1);
  });

  it('cache de 60 s por organização; a invalidação faz recalcular na hora', async () => {
    await service.get(principal(['home:view']));
    counts.activeCustomers = 13;
    clock.advanceSeconds(59);
    expect((await service.get(principal(['home:view']))).customers.active).toBe(12);

    clock.advanceSeconds(2);
    const fresh = await service.get(principal(['home:view']));
    expect(fresh.customers.active).toBe(13);
    expect(fresh.generatedAt).toBe('2026-12-10T15:01:01.000Z');

    counts.activeCustomers = 14;
    await cache.del(CacheKeys.overview(ORG_A));
    expect((await service.get(principal(['home:view']))).customers.active).toBe(14);
    expect(calls).toHaveLength(3);
  });

  it('cada organização tem o seu cache', async () => {
    await service.get(principal(['home:view'], ORG_A));
    await service.get(principal(['home:view'], ORG_B));
    expect(calls.map((c) => c.organizationId)).toEqual([ORG_A, ORG_B]);
    expect(await cache.get(CacheKeys.overview(ORG_B))).toMatchObject({ period: '2026-12' });
  });

  it('a competência segue o fuso do Auvo, não o UTC', () => {
    // 01/12 às 01:00 UTC ainda é 30/11 em Recife (UTC−3).
    expect(currentPeriod(new Date('2026-12-01T01:00:00.000Z'), TZ)).toBe('2026-11');
    expect(currentPeriod(new Date('2026-12-01T03:00:00.000Z'), TZ)).toBe('2026-12');
    expect(currentPeriod(new Date('2027-01-01T02:59:59.999Z'), TZ)).toBe('2026-12');
  });
});
