import { beforeEach, describe, expect, it } from 'vitest';
import { rawAuvoTask, rawAuvoTicket } from '../../../test/fakes/auvo.js';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { FakeOperationsUnitOfWork } from '../../../test/fakes/operations-uow.js';
import { CacheKeys, MemoryCache } from '../../infra/cache/cache.js';
import { AppError, Errors } from '../../shared/errors.js';
import type { UserPrincipal } from '../access/principal.js';
import { AuvoError } from '../integrations/auvo/auvo.client.js';
import { kindOf, normalizeOperation, type NormalizedOperation } from '../integrations/auvo/auvo.operations.js';
import type { SyncResource } from './operations.schemas.js';
import { SYNC_FAILED_MESSAGE, SYNC_STALE_AFTER_MS, SyncService, type OperationsSource } from './sync.service.js';

const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';
const CUSTOMER_10 = '00000000-0000-4000-a000-000000000010';

const user: UserPrincipal = {
  kind: 'user',
  userId: '00000000-0000-4000-a000-000000000001',
  organizationId: ORG_A,
  name: 'Pessoa Teste',
  email: 'pessoa@empresa.invalid',
  role: 'owner',
  scopes: new Set(['integrations:edit']),
  sessionId: '00000000-0000-4000-a000-000000000099',
};
const ctxA = { organizationId: ORG_A, actor: user };

async function appErrorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof AppError) return err;
    throw err;
  }
  throw new Error('deveria ter falhado');
}

describe('SyncService', () => {
  let clock: FakeClock;
  let uow: FakeOperationsUnitOfWork;
  let cache: MemoryCache;
  let logs: { level: string; obj: object; msg: string }[];
  let data: Record<SyncResource, unknown[]>;
  let failure: Partial<Record<SyncResource, Error>>;
  let service: SyncService;

  const source: OperationsSource = {
    async fetchOperations(_org, resource) {
      const err = failure[resource];
      if (err) throw err;
      return data[resource].map((r) => normalizeOperation(kindOf(resource), r, { timeZone: 'America/Sao_Paulo', now: clock() })) as NormalizedOperation[];
    },
    fetchTaskDetail: () => Promise.reject(new Error('não usado')),
  };

  const stateOf = (resource: SyncResource, period = '2026-10', org = ORG_A) => uow.state.syncState.get(`${org}:${resource}:${period}`);
  const actions = () => uow.state.audit.map((a) => a.entry.action);

  beforeEach(() => {
    clock = fakeClock();
    uow = new FakeOperationsUnitOfWork();
    uow.state.customers.set(`${ORG_A}:auvo:10`, CUSTOMER_10);
    cache = new MemoryCache(() => clock().getTime());
    logs = [];
    data = { tasks: [rawAuvoTask(501), rawAuvoTask(502, { customerId: 99 })], tickets: [rawAuvoTicket(77)] };
    failure = {};
    service = new SyncService(
      uow,
      source,
      cache,
      { warn: (obj, msg) => logs.push({ level: 'warn', obj, msg }), error: (obj, msg) => logs.push({ level: 'error', obj, msg }) },
      clock,
    );
  });

  it('caminho feliz: grava atendimentos, estado `succeeded` com contagem e auditoria de início e fim', async () => {
    const result = await service.sync(ctxA, { resource: 'tasks', period: '2026-10' });
    expect(result).toEqual({
      resource: 'tasks',
      period: '2026-10',
      status: 'succeeded',
      count: 2,
      upstreamStatus: 200,
      errorMessage: null,
      startedAt: '2026-12-02T12:00:00.000Z',
      finishedAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:00:00.000Z',
    });
    const ops = [...uow.state.operations.values()];
    expect(ops.map((o) => [o.sourceId, o.customerId, o.sourcePeriod])).toEqual([
      ['501', CUSTOMER_10, '2026-10'],
      ['502', null, '2026-10'],
    ]);
    expect(actions()).toEqual(['auvo.sync_started', 'auvo.sync_finished']);
    expect(uow.state.audit[1]?.entry).toMatchObject({
      entityType: 'sync_state',
      entityId: 'tasks:2026-10',
      organizationId: ORG_A,
      after: { resource: 'tasks', period: '2026-10', count: 2, created: 2, updated: 0 },
    });
  });

  it('sincronizar de novo não duplica e preserva a ficha técnica gravada (RN-26)', async () => {
    await service.sync(ctxA, { resource: 'tasks', period: '2026-10' });
    const [first] = uow.state.operations.values();
    if (!first) throw new Error('sem atendimento');
    first.technicalDetail = { collectedAt: '2026-11-01T00:00:00.000Z', report: 'Ficha já gravada', answers: [], times: [] };
    data.tasks = [rawAuvoTask(501, { orientation: 'Título novo', report: 'Ficha da listagem' }), rawAuvoTask(502)];

    await service.sync(ctxA, { resource: 'tasks', period: '2026-10' });
    expect(uow.state.operations.size).toBe(2);
    const again = uow.state.operations.get(first.id);
    expect(again?.technicalDetail).toMatchObject({ report: 'Ficha já gravada' });
    expect(again?.payload).toMatchObject({ title: 'Título novo' });
    expect(uow.state.audit.at(-1)?.entry.after).toMatchObject({ created: 0, updated: 2 });
  });

  it('troca a versão dos dados dos relatórios no início e no fim, com sucesso ou falha, e invalida a visão geral', async () => {
    const version = () => cache.get<string>(CacheKeys.reportDataVersion(ORG_A));
    let atFetch: string | undefined;
    const watching = new SyncService(
      uow,
      {
        ...source,
        async fetchOperations(org, resource, period) {
          atFetch = await version();
          return source.fetchOperations(org, resource, period);
        },
      },
      cache,
      { warn: () => undefined, error: () => undefined },
      clock,
    );
    await cache.set(CacheKeys.overview(ORG_A), { customers: 1 }, 60);
    await cache.set(CacheKeys.reportDataVersion(ORG_B), 'versao-da-b', 60);

    await watching.sync(ctxA, { resource: 'tasks', period: '2026-10' });
    // No início: a cobertura do relatório mostra a competência em andamento.
    expect(atFetch).toEqual(expect.any(String));
    const afterSuccess = await version();
    expect(afterSuccess).toEqual(expect.any(String));
    expect(afterSuccess).not.toBe(atFetch);
    expect(await cache.get(CacheKeys.overview(ORG_A))).toBeUndefined();

    // Uma competência antiga também troca: os relatórios dos períodos seguintes a leem como histórico.
    failure.tickets = Errors.upstream('Falha fictícia do Auvo.', { resource: 'tickets', upstreamStatus: 503 });
    await cache.set(CacheKeys.overview(ORG_A), { customers: 1 }, 60);
    await appErrorOf(watching.sync(ctxA, { resource: 'tickets', period: '2026-02' }));
    expect(atFetch).not.toBe(afterSuccess);
    expect(await version()).not.toBe(atFetch);
    expect(await cache.get(CacheKeys.overview(ORG_A))).toBeUndefined();
    expect(await cache.get(CacheKeys.reportDataVersion(ORG_B))).toBe('versao-da-b');
  });

  it('409 (outra execução): não troca a versão dos dados dos relatórios', async () => {
    await cache.set(CacheKeys.reportDataVersion(ORG_A), 'versao-atual', 60);
    uow.state.syncState.set(`${ORG_A}:tasks:2026-10`, {
      organizationId: ORG_A,
      resource: 'tasks',
      period: '2026-10',
      status: 'running',
      count: null,
      upstreamStatus: null,
      errorMessage: null,
      startedAt: clock(),
      finishedAt: null,
      updatedAt: clock(),
    });
    expect((await appErrorOf(service.sync(ctxA, { resource: 'tasks', period: '2026-10' }))).statusCode).toBe(409);
    expect(await cache.get(CacheKeys.reportDataVersion(ORG_A))).toBe('versao-atual');
  });

  it('RN-24: falha de chamados grava `failed` só para chamados; tarefas continuam como estavam', async () => {
    await service.sync(ctxA, { resource: 'tasks', period: '2026-10' });
    const tasksBefore = stateOf('tasks');
    failure.tickets = new AuvoError('O Auvo limitou ou recusou a consulta de chamados (HTTP 429). Aguarde antes de repetir.', {
      resource: 'tickets',
      upstreamStatus: 429,
      page: 2,
    });

    const err = await appErrorOf(service.sync(ctxA, { resource: 'tickets', period: '2026-10' }));
    expect(err).toMatchObject({ code: 'UPSTREAM_ERROR', statusCode: 502 });
    expect(stateOf('tickets')).toMatchObject({ status: 'failed', count: null, upstreamStatus: 429, errorMessage: err.message });
    expect(stateOf('tasks')).toEqual(tasksBefore);
    expect(uow.state.operations.size).toBe(2);
    expect(actions().slice(-2)).toEqual(['auvo.sync_started', 'auvo.sync_failed']);
    expect(uow.state.audit.at(-1)?.entry.after).toEqual({ resource: 'tickets', period: '2026-10', upstreamStatus: 429, code: 'UPSTREAM_ERROR' });
    expect(logs).toContainEqual({ level: 'warn', obj: { resource: 'tickets', period: '2026-10', upstreamStatus: 429, code: 'UPSTREAM_ERROR', page: 2 }, msg: 'auvo_sync_failed' });
  });

  it('a falha também invalida a visão geral, que conta as sincronizações com falha', async () => {
    await cache.set(CacheKeys.overview(ORG_A), { customers: 1 }, 60);
    failure.tasks = new AuvoError('O Auvo recusou a consulta de tarefas (HTTP 500).', { resource: 'tasks', upstreamStatus: 500 });
    await expect(service.sync(ctxA, { resource: 'tasks', period: '2026-10' })).rejects.toThrow();
    expect(stateOf('tasks')).toMatchObject({ status: 'failed' });
    expect(await cache.get(CacheKeys.overview(ORG_A))).toBeUndefined();
  });

  it('erro inesperado grava a mensagem genérica da versão Sites, sem detalhe técnico', async () => {
    failure.tasks = new Error('connection reset by peer at 10.0.0.1');
    await expect(service.sync(ctxA, { resource: 'tasks', period: '2026-10' })).rejects.toThrow('connection reset');
    expect(stateOf('tasks')).toMatchObject({ status: 'failed', errorMessage: SYNC_FAILED_MESSAGE, upstreamStatus: null });
  });

  it('sem credencial (422) também fica registrado como falha, com a mensagem para o usuário', async () => {
    failure.tasks = Errors.unprocessable('Configure a API Key e o API Token para conectar o Auvo.');
    const err = await appErrorOf(service.sync(ctxA, { resource: 'tasks', period: '2026-10' }));
    expect(err.statusCode).toBe(422);
    expect(stateOf('tasks')).toMatchObject({ status: 'failed', errorMessage: 'Configure a API Key e o API Token para conectar o Auvo.' });
  });

  it('outra execução em andamento → 409, sem tocar no estado; execução abandonada é retomada', async () => {
    uow.state.syncState.set(`${ORG_A}:tasks:2026-10`, {
      organizationId: ORG_A,
      resource: 'tasks',
      period: '2026-10',
      status: 'running',
      count: null,
      upstreamStatus: null,
      errorMessage: null,
      startedAt: new Date(clock().getTime() - SYNC_STALE_AFTER_MS + 1000),
      finishedAt: null,
      updatedAt: clock(),
    });
    const err = await appErrorOf(service.sync(ctxA, { resource: 'tasks', period: '2026-10' }));
    expect(err).toMatchObject({ code: 'CONFLICT', statusCode: 409 });
    expect(stateOf('tasks')?.status).toBe('running');
    expect(uow.state.audit).toHaveLength(0);

    // O mesmo recurso em outra competência, e o outro recurso, não estão bloqueados.
    await service.sync(ctxA, { resource: 'tasks', period: '2026-09' });
    await service.sync(ctxA, { resource: 'tickets', period: '2026-10' });

    clock.advance(2000);
    await expect(service.sync(ctxA, { resource: 'tasks', period: '2026-10' })).resolves.toMatchObject({ status: 'succeeded' });
  });

  it('competência inválida (chamada fora da rota, ex.: fila) → 400 sem gravar estado', async () => {
    for (const period of ['2026-13', '1999-01', '2026-1', '']) {
      const err = await appErrorOf(service.sync(ctxA, { resource: 'tasks', period }));
      expect(err).toMatchObject({ code: 'VALIDATION_ERROR', message: 'Selecione uma competência válida.' });
    }
    expect(uow.state.syncState.size).toBe(0);
  });

  it('isolamento: estado e atendimentos ficam na organização do contexto', async () => {
    await service.sync(ctxA, { resource: 'tasks', period: '2026-10' });
    expect((await service.listState(ORG_B, {})).items).toEqual([]);
    await service.sync({ organizationId: ORG_B, actor: { ...user, organizationId: ORG_B } }, { resource: 'tasks', period: '2026-10' });
    // O cliente "10" da organização A não é vinculado na B.
    const inB = [...uow.state.operations.values()].filter((o) => o.organizationId === ORG_B);
    expect(inB.map((o) => o.customerId)).toEqual([null, null]);
    expect((await service.listState(ORG_A, {})).items).toHaveLength(1);
  });

  it('listState: filtro por competência e ordem da mais recente', async () => {
    for (const period of ['2026-08', '2026-09', '2026-10']) await service.sync(ctxA, { resource: 'tasks', period });
    await service.sync(ctxA, { resource: 'tickets', period: '2026-09' });
    const { items } = await service.listState(ORG_A, { from: '2026-09', to: '2026-10' });
    expect(items.map((s) => `${s.period}:${s.resource}`)).toEqual(['2026-10:tasks', '2026-09:tasks', '2026-09:tickets']);
    await expect(service.listState(ORG_A, { from: '2026-10', to: '2026-09' })).rejects.toThrow('A competência inicial precisa ser anterior ou igual à final.');
  });
});
