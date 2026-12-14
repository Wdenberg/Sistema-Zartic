import { CacheKeys, CacheTtl, getOrSet, type Cache } from '../../infra/cache/cache.js';
import { zonedWallTime } from '../../shared/time-zone.js';
import type { Scope } from '../access/permissions.js';
import type { UserPrincipal } from '../access/principal.js';
import type { OverviewDto } from './overview.schemas.js';
import type { OverviewCounts, OverviewRepository } from './overview.repository.js';

/**
 * O que fica no cache `overview:v1:{orgId}`: os agregados da organização inteira, sem filtro por escopo.
 * Cada resposta filtra pelo principal (processos, DP). Mudou o formato → nova versão da chave.
 */
export interface OverviewSnapshot {
  generatedAt: string;
  period: string;
  counts: OverviewCounts;
}

/** Competência (`AAAA-MM`) do instante no fuso das datas do Auvo. */
export function currentPeriod(now: Date, timeZone: string): string {
  const t = zonedWallTime(now.getTime(), timeZone);
  return `${t.year}-${String(t.month).padStart(2, '0')}`;
}

/** Resposta do principal: processos só com `processes:view`; os de DP só com `peopleProcesses:view` (RN-47). */
export function toOverviewDto(snapshot: OverviewSnapshot, scopes: ReadonlySet<Scope>): OverviewDto {
  const { counts } = snapshot;
  const late = counts.lateProcesses + (scopes.has('peopleProcesses:view') ? counts.latePeopleProcesses : 0);
  return {
    generatedAt: snapshot.generatedAt,
    customers: { active: counts.activeCustomers },
    operations: { period: snapshot.period, tasks: counts.tasks, tickets: counts.tickets },
    sync: { failed: counts.failedSyncs },
    processes: scopes.has('processes:view') ? { late } : null,
  };
}

export class OverviewService {
  constructor(
    private readonly repo: OverviewRepository,
    private readonly cache: Cache,
    private readonly clock: () => Date,
    private readonly timeZone: string,
  ) {}

  /** `GET /api/overview`: agregados em cache por 60 s (docs/spec/artigos-visao-geral.md), filtrados pelos escopos de quem pede. */
  async get(principal: UserPrincipal): Promise<OverviewDto> {
    const { organizationId } = principal;
    const snapshot = await getOrSet(this.cache, CacheKeys.overview(organizationId), CacheTtl.overview, () => this.load(organizationId));
    return toOverviewDto(snapshot, principal.scopes);
  }

  private async load(organizationId: string): Promise<OverviewSnapshot> {
    const now = this.clock();
    const period = currentPeriod(now, this.timeZone);
    return { generatedAt: now.toISOString(), period, counts: await this.repo.counts(organizationId, period, now) };
  }
}
