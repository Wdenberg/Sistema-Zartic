import { beforeEach, describe, expect, it } from 'vitest';
import { rawAuvoTask, rawAuvoTicket } from '../../../test/fakes/auvo.js';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { FakeOperationsUnitOfWork } from '../../../test/fakes/operations-uow.js';
import { CacheKeys, MemoryCache } from '../../infra/cache/cache.js';
import { AppError } from '../../shared/errors.js';
import { encodeCursor } from '../../shared/pagination.js';
import type { UserPrincipal } from '../access/principal.js';
import type { AuvoTaskDetail } from '../integrations/auvo/auvo.service.js';
import { normalizeOperation } from '../integrations/auvo/auvo.operations.js';
import type { StoredOperation } from './operations.repository.js';
import { listOperationsQuerySchema } from './operations.schemas.js';
import {
  DETAIL_MISMATCH_MESSAGE,
  DETAIL_ONLY_FOR_TASKS_MESSAGE,
  INVALID_AUVO_ID_MESSAGE,
  OPERATION_NOT_FOUND_MESSAGE,
  OperationsService,
  toOperationDto,
} from './operations.service.js';

const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';
const CUSTOMER_10 = '00000000-0000-4000-a000-000000000010';
const SP = 'America/Sao_Paulo';

const principal = (organizationId = ORG_A): UserPrincipal => ({
  kind: 'user',
  userId: '00000000-0000-4000-a000-000000000001',
  organizationId,
  name: 'Pessoa Teste',
  email: 'pessoa@empresa.invalid',
  role: 'owner',
  scopes: new Set(['records:edit']),
  sessionId: '00000000-0000-4000-a000-000000000099',
});

async function appErrorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof AppError) return err;
    throw err;
  }
  throw new Error('deveria ter falhado');
}

describe('OperationsService', () => {
  let clock: FakeClock;
  let uow: FakeOperationsUnitOfWork;
  let cache: MemoryCache;
  let fetched: AuvoTaskDetail;
  let fetchCalls: string[];
  let service: OperationsService;

  const query = (q: Record<string, unknown> = {}) => listOperationsQuerySchema.parse(q);
  const seed = async (org: string, raws: { kind: 'task' | 'ticket'; raw: unknown }[], period = '2026-10') => {
    uow.state.customers.set(`${org}:auvo:10`, CUSTOMER_10);
    uow.state.customerNames.set(CUSTOMER_10, 'Cliente Fictício 10');
    const rows = raws.map(({ kind, raw }) => normalizeOperation(kind, raw, { timeZone: SP, now: clock() }));
    await uow.run(({ operations }) => operations.upsertMany(org, 'auvo', period, rows, clock()));
  };
  const bySource = (sourceId: string, kind = 'task') => [...uow.state.operations.values()].find((o) => o.sourceId === sourceId && o.kind === kind) as StoredOperation;

  beforeEach(() => {
    clock = fakeClock();
    uow = new FakeOperationsUnitOfWork();
    cache = new MemoryCache(() => clock().getTime());
    fetchCalls = [];
    fetched = {
      taskId: '501',
      customerSourceId: '10',
      ticketId: '77',
      detail: { collectedAt: '2026-12-02T12:00:00.000Z', report: 'Relatório fictício', answers: [{ question: 'Ok?', answer: 'Sim' }], times: [] },
    };
    service = new OperationsService(
      uow,
      {
        fetchTaskDetail: async (_org, taskId) => {
          fetchCalls.push(taskId);
          return fetched;
        },
      },
      cache,
      clock,
      SP,
    );
  });

  describe('list (RF-35)', () => {
    beforeEach(async () => {
      await seed(ORG_A, [
        { kind: 'task', raw: rawAuvoTask(501, { taskDate: '2026-10-03T08:00:00' }) },
        { kind: 'task', raw: rawAuvoTask(502, { taskDate: '2026-10-31T22:00:00', customerId: 20 }) },
        { kind: 'task', raw: rawAuvoTask(503, { taskDate: '' }) },
        { kind: 'ticket', raw: rawAuvoTicket(77, { creationDate: '2026-10-05T14:00:00' }) },
      ]);
      await seed(ORG_B, [{ kind: 'task', raw: rawAuvoTask(900) }]);
    });

    it('ordem pela data de referência, sem data por último; só a organização do principal', async () => {
      const page = await service.list(principal(), query());
      expect(page.items.map((o) => `${o.kind}:${o.sourceId}`)).toEqual(['task:502', 'ticket:77', 'task:501', 'task:503']);
      expect(page.nextCursor).toBeNull();
    });

    it('busca (D10): número exato, responsável e cliente sem acento; aparada; vazia é sem filtro; só a organização do principal', async () => {
      const ids = async (q: string) => (await service.list(principal(), query({ q }))).items.map((o) => `${o.kind}:${o.sourceId}`);
      expect(await ids(' 501 ')).toEqual(['task:501']);
      expect(await ids('50')).toEqual([]);
      expect(await ids('tecnico ficticio')).toEqual(['task:502', 'task:501', 'task:503']);
      expect(await ids('ATENDENTE')).toEqual(['ticket:77']);
      expect(await ids('cliente ficticio 10')).toEqual(['ticket:77', 'task:501', 'task:503']);
      expect(await ids('900')).toEqual([]);
      expect(await ids('  ')).toEqual(['task:502', 'ticket:77', 'task:501', 'task:503']);
    });

    it('busca acima de 120 caracteres é recusada pelo schema', () => {
      expect(listOperationsQuerySchema.safeParse({ q: 'x'.repeat(121) }).success).toBe(false);
      expect(listOperationsQuerySchema.parse({ q: `  ${'x'.repeat(120)}  ` }).q).toHaveLength(120);
    });

    it('chamado: `scheduledAt` nulo na resposta e `openedAt` com a abertura', async () => {
      const ticket = (await service.list(principal(), query({ kind: 'ticket' }))).items;
      expect(ticket).toHaveLength(1);
      expect(ticket[0]).toMatchObject({ scheduledAt: null, openedAt: '2026-10-05T17:00:00.000Z', customerId: CUSTOMER_10, linkedTaskIds: ['501'] });
    });

    it('from/to são dias inclusivos no fuso configurado', async () => {
      // 22h de 31/10 em São Paulo = 01h de 01/11 em UTC: continua no dia 31.
      const oct31 = await service.list(principal(), query({ from: '2026-10-31', to: '2026-10-31' }));
      expect(oct31.items.map((o) => o.sourceId)).toEqual(['502']);
      const nov = await service.list(principal(), query({ from: '2026-11-01' }));
      expect(nov.items).toEqual([]);
      const early = await service.list(principal(), query({ to: '2026-10-04' }));
      expect(early.items.map((o) => o.sourceId)).toEqual(['501']);
    });

    it('filtro por cliente', async () => {
      const page = await service.list(principal(), query({ customerId: CUSTOMER_10 }));
      expect(page.items.map((o) => o.sourceId)).toEqual(['77', '501', '503']);
    });

    it('cada atendimento traz o nome do cliente vinculado; sem vínculo, `null`', async () => {
      const page = await service.list(principal(), query({ kind: 'task' }));
      expect(page.items.map((o) => [o.sourceId, o.customerId, o.customerName])).toEqual([
        ['502', null, null],
        ['501', CUSTOMER_10, 'Cliente Fictício 10'],
        ['503', CUSTOMER_10, 'Cliente Fictício 10'],
      ]);
    });

    it('paginação por cursor percorre tudo sem repetir, inclusive os sem data', async () => {
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await service.list(principal(), query({ limit: 1, ...(cursor ? { cursor } : {}) }));
        seen.push(...page.items.map((o) => `${o.kind}:${o.sourceId}`));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(seen).toEqual(['task:502', 'ticket:77', 'task:501', 'task:503']);
    });

    it('400: intervalo invertido ou cursor adulterado', async () => {
      expect(await appErrorOf(service.list(principal(), query({ from: '2026-10-10', to: '2026-10-01' })))).toMatchObject({ code: 'VALIDATION_ERROR' });
      for (const cursor of ['nao-e-cursor', encodeCursor(['ontem', '00000000-0000-4000-b000-000000000001']), encodeCursor(['', 'nao-uuid'])]) {
        expect(await appErrorOf(service.list(principal(), query({ cursor })))).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
    });
  });

  describe('fetchTechnicalDetail (RF-33)', () => {
    beforeEach(async () => {
      await seed(ORG_A, [
        { kind: 'task', raw: rawAuvoTask(501) },
        { kind: 'ticket', raw: rawAuvoTicket(77) },
      ]);
    });

    it('busca a ficha da OS, grava, atualiza o chamado vinculado e troca a versão dos dados dos relatórios', async () => {
      const task = bySource('501');
      const dto = await service.fetchTechnicalDetail(principal(), task.id);
      expect(fetchCalls).toEqual(['501']);
      expect(dto).toMatchObject({ id: task.id, ticketId: '77', technicalDetail: fetched.detail, customerName: 'Cliente Fictício 10' });
      expect(bySource('501').technicalDetail).toEqual(fetched.detail);
      expect(await cache.get(CacheKeys.reportDataVersion(ORG_A))).toEqual(expect.any(String));
    });

    it('`ticketId` "0" já gravado sai vazio', async () => {
      const task = bySource('501');
      task.payload = { ...(task.payload as object), ticketId: '0' };
      const { items } = await service.list(principal(), query({ kind: 'task' }));
      expect(items.find((o) => o.sourceId === '501')?.ticketId).toBeNull();
    });

    it('sem `ticketId` na ficha, mantém o do atendimento', async () => {
      const task = bySource('501');
      task.payload = { ...(task.payload as object), ticketId: '55' };
      fetched = { ...fetched, ticketId: null };
      expect((await service.fetchTechnicalDetail(principal(), task.id)).ticketId).toBe('55');
    });

    it('404 para id inexistente ou de outra organização, sem chamar o Auvo', async () => {
      const task = bySource('501');
      expect(await appErrorOf(service.fetchTechnicalDetail(principal(ORG_B), task.id))).toMatchObject({ statusCode: 404, message: OPERATION_NOT_FOUND_MESSAGE });
      expect(await appErrorOf(service.fetchTechnicalDetail(principal(), '00000000-0000-4000-b000-999999999999'))).toMatchObject({ statusCode: 404 });
      expect(fetchCalls).toEqual([]);
    });

    it('422 para chamado ou OS sem ID numérico do Auvo', async () => {
      expect(await appErrorOf(service.fetchTechnicalDetail(principal(), bySource('77', 'ticket').id))).toMatchObject({ statusCode: 422, message: DETAIL_ONLY_FOR_TASKS_MESSAGE });
      const task = bySource('501');
      task.sourceId = 'abc';
      expect(await appErrorOf(service.fetchTechnicalDetail(principal(), task.id))).toMatchObject({ statusCode: 422, message: INVALID_AUVO_ID_MESSAGE });
      expect(fetchCalls).toEqual([]);
    });

    it.each([
      ['outra OS', { taskId: '999' }],
      ['outro cliente', { customerSourceId: '20' }],
    ])('ficha de %s → 502 e nada gravado', async (_, override) => {
      fetched = { ...fetched, ...override };
      const task = bySource('501');
      const err = await appErrorOf(service.fetchTechnicalDetail(principal(), task.id));
      expect(err).toMatchObject({ code: 'UPSTREAM_ERROR', statusCode: 502, message: DETAIL_MISMATCH_MESSAGE, details: { resource: 'task', upstreamStatus: null } });
      expect(bySource('501').technicalDetail).toBeNull();
    });
  });

  it('toOperationDto lê o payload com defesa contra formato inesperado e repassa o nome do cliente', () => {
    const dto = toOperationDto({
      id: '00000000-0000-4000-b000-000000000001',
      organizationId: ORG_A,
      customerId: null,
      kind: 'task',
      owner: null,
      source: 'auvo',
      sourceId: '1',
      sourcePeriod: '2026-10',
      status: null,
      scheduledAt: null,
      closedAt: null, stage: null, firstAt: null, slaDue: null,
      payload: { title: 5, openedAt: '2026-10-01T09:00:00', linkedTaskIds: ['1', 2], finished: 'sim' },
      technicalDetail: { report: 'sem campos obrigatórios' },
      createdAt: clock(),
      updatedAt: clock(),
      customerName: 'Cliente Fictício',
    });
    expect(dto).toMatchObject({
      title: 'Tarefa 1',
      openedAt: null,
      linkedTaskIds: ['1'],
      finished: null,
      needsMapping: true,
      technicalDetail: null,
      owner: 'Não informado',
      customerName: 'Cliente Fictício',
    });
  });
});
