import { beforeEach, describe, expect, it } from 'vitest';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { FakeReportsUnitOfWork } from '../../../test/fakes/reports-uow.js';
import { CacheKeys, MemoryCache } from '../../infra/cache/cache.js';
import { AppError } from '../../shared/errors.js';
import type { UserPrincipal } from '../access/principal.js';
import { notesBodySchema, reportQuerySchema, reviewBodySchema } from './reports.schemas.js';
import { CUSTOMER_NOT_FOUND_MESSAGE, OPERATION_NOT_FOUND_MESSAGE, ReportsService } from './reports.service.js';

const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';
const CUSTOMER = '00000000-0000-4000-a000-000000000101';
const CUSTOMER_B = '00000000-0000-4000-a000-000000000202';
const OP = (n: number) => `00000000-0000-4000-a000-0000000090${String(n).padStart(2, '0')}`;
const SP = 'America/Sao_Paulo';
const OCTOBER = reportQuerySchema.parse({ from: '2026-10-01', to: '2026-10-31' });

const principal = (organizationId = ORG_A): UserPrincipal => ({
  kind: 'user',
  userId: '00000000-0000-4000-a000-000000000001',
  organizationId,
  name: 'Pessoa Teste',
  email: 'pessoa@empresa.invalid',
  role: 'owner',
  scopes: new Set(['reports:edit']),
  sessionId: '00000000-0000-4000-a000-000000000099',
});

async function appErrorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('esperava AppError');
}

const review = (extra: Record<string, unknown> = {}) =>
  reviewBodySchema.parse({
    review: {
      reviewedBy: 'Analista fictícia',
      type: 'corrective',
      priority: 'emergency',
      demandAt: '2026-10-03T09:00:00-03:00',
      firstServiceAt: '2026-10-03T10:00:00-03:00',
      startedAt: '2026-10-03T10:00:00-03:00',
      endedAt: '2026-10-03T11:30:00-03:00',
      timingVerified: true,
      occurrences: [{ system: 'Cancela', location: 'Entrada', equipment: 'Cancela 01', problem: 'Falha fictícia', result: 'normalized' }],
      ...extra,
    },
  });

describe('ReportsService', () => {
  let uow: FakeReportsUnitOfWork;
  let cache: MemoryCache;
  let clock: FakeClock;
  let warnings: string[];
  let service: ReportsService;

  beforeEach(() => {
    uow = new FakeReportsUnitOfWork();
    cache = new MemoryCache();
    clock = fakeClock(new Date('2026-10-26T17:00:00Z'));
    warnings = [];
    service = new ReportsService(uow, cache, { warn: (_obj, msg) => warnings.push(msg) }, clock, SP);
    uow.addCustomer(ORG_A, CUSTOMER, 'Condomínio Fictício', '101', 'Recife');
    uow.addCustomer(ORG_B, CUSTOMER_B, 'Cliente da B');
    const task = (n: number, scheduledAt: string | null, extra: Record<string, unknown> = {}) =>
      uow.addOperation({
        id: OP(n),
        organizationId: ORG_A,
        customerId: CUSTOMER,
        sourceId: String(9000 + n),
        scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
        payload: { title: `OS fictícia ${n}`, owner: 'Técnico Fictício', system: 'Manutenção Corretiva', finished: true, ...extra },
      });
    task(1, '2026-10-03T11:00:00Z');
    task(2, '2026-10-22T12:00:00Z', { finished: false, title: 'Ajustar leitor de acesso' });
    task(3, null);
    task(4, '2026-09-03T11:00:00Z');
    // Mesmo cliente, outra organização: nunca entra.
    uow.addOperation({ id: OP(9), organizationId: ORG_B, customerId: CUSTOMER, sourceId: '9999', scheduledAt: new Date('2026-10-05T11:00:00Z'), payload: { title: 'Da B' } });
    uow.addSyncState(ORG_A, { resource: 'tasks', period: '2026-10', status: 'succeeded', count: 4 });
    uow.addSyncState(ORG_A, { resource: 'tickets', period: '2026-10', status: 'failed', upstreamStatus: 429, errorMessage: 'Falha fictícia' });
    uow.addSyncState(ORG_B, { resource: 'tickets', period: '2026-10', status: 'succeeded', count: 1 });
  });

  describe('get (RF-40)', () => {
    it('atendimentos do período com revisão, cobertura por competência (RN-25) e análise', async () => {
      uow.setReview(ORG_A, OP(1), review().review);
      const report = await service.get(principal(), CUSTOMER, OCTOBER);
      expect(report.customer).toEqual({ id: CUSTOMER, name: 'Condomínio Fictício', source: 'auvo', sourceId: '101', address: null, city: 'Recife' });
      expect(report.months).toEqual(['2026-10']);
      expect(report.generatedAt).toBe('2026-10-26T17:00:00.000Z');
      expect(report.coverage.tasks).toMatchObject({ available: true, count: 4 });
      expect(report.coverage.tickets).toMatchObject({ available: false, status: 'failed', count: null, upstreamStatus: 429 });
      expect(report.coverage.months).toEqual([{ period: '2026-10', tasks: 'succeeded', tickets: 'failed' }]);
      expect(report.analysis.visits.all).toEqual([OP(1), OP(2), OP(3)]);
      expect(report.analysis.totals).toMatchObject({ count: 3, reviewed: 1, overdue: 1 });
      expect(report.analysis.timing).toMatchObject({ averageFirstHours: 1, averageDurationHours: 1.5, slaPercent: 100 });
      expect(report.operations.map((o) => o.id)).toEqual([OP(1), OP(2), OP(3)]);
      expect(report.operations[0]?.review).toMatchObject({ operationId: OP(1), revision: 1, review: { reviewedBy: 'Analista fictícia' } });
      expect(report.operations[1]?.review).toBeNull();
      expect(report.notes).toBeNull();
    });

    it('404 para cliente de outra organização ou inexistente', async () => {
      expect((await appErrorOf(service.get(principal(), CUSTOMER_B, OCTOBER))).message).toBe(CUSTOMER_NOT_FOUND_MESSAGE);
      const fromB = await appErrorOf(service.get(principal(ORG_B), CUSTOMER, OCTOBER));
      expect(fromB.statusCode).toBe(404);
    });

    it('lê revisão no formato da versão Sites e ignora a ilegível com log', async () => {
      uow.setReview(ORG_A, OP(1), { reviewedBy: 'Analista', demandAt: '', firstServiceAt: '', occurrences: [], action: {}, updatedAt: '2026-10-20T00:00:00Z' });
      uow.setReview(ORG_A, OP(2), { reviewedBy: 42 });
      const report = await service.get(principal(), CUSTOMER, OCTOBER);
      expect(report.operations[0]?.review?.review).toMatchObject({ reviewedBy: 'Analista', demandAt: null, action: { description: '', dueAt: null } });
      expect(report.operations[1]?.review).toBeNull();
      expect(warnings).toEqual(['report_review_unreadable']);
    });

    it('cache: segunda leitura não consulta o banco; revisão, notas e dados da organização invalidam', async () => {
      await service.get(principal(), CUSTOMER, OCTOBER);
      await service.get(principal(), CUSTOMER, OCTOBER);
      expect(uow.reports.calls.listOperations).toBe(1);

      await service.saveReview(principal(), OP(2), review());
      const afterReview = await service.get(principal(), CUSTOMER, OCTOBER);
      expect(uow.reports.calls.listOperations).toBe(2);
      expect(afterReview.analysis.totals.reviewed).toBe(1);

      await service.saveNotes(principal(), CUSTOMER, notesBodySchema.parse({ startDate: '2026-10-01', endDate: '2026-10-31', notes: { conclusion: 'Conclusão fictícia' } }));
      expect((await service.get(principal(), CUSTOMER, OCTOBER)).notes?.notes.conclusion).toBe('Conclusão fictícia');
      expect(uow.reports.calls.listOperations).toBe(3);

      // D2: sync (de qualquer competência, inclusive anterior ao período), ficha e importação trocam a versão dos dados.
      await cache.set(CacheKeys.reportDataVersion(ORG_A), 'nova-versao', 60);
      await service.get(principal(), CUSTOMER, OCTOBER);
      expect(uow.reports.calls.listOperations).toBe(4);
      // A versão de outra organização não invalida.
      await cache.set(CacheKeys.reportDataVersion(ORG_B), 'outra', 60);
      await service.get(principal(), CUSTOMER, OCTOBER);
      expect(uow.reports.calls.listOperations).toBe(4);
    });

    describe('cache: TTL pelo que muda com o tempo (D2)', () => {
      let timed: ReportsService;
      beforeEach(() => {
        timed = new ReportsService(uow, new MemoryCache(() => clock().getTime()), { warn: () => undefined }, clock, SP);
      });
      const reads = () => uow.reports.calls.listOperations;

      it('período em curso: 10 min', async () => {
        await timed.get(principal(), CUSTOMER, OCTOBER);
        clock.advanceSeconds(10 * 60 - 1);
        await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(reads()).toBe(1);
        clock.advanceSeconds(1);
        await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(reads()).toBe(2);
      });

      it('período encerrado: 24 h', async () => {
        clock.set('2026-11-05T15:00:00Z');
        await timed.get(principal(), CUSTOMER, OCTOBER);
        clock.advanceSeconds(24 * 3600 - 1);
        await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(reads()).toBe(1);
        clock.advanceSeconds(1);
        await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(reads()).toBe(2);
      });

      it('período encerrado com ação aberta: até o prazo dela, quando passa a vencida', async () => {
        uow.setReview(
          ORG_A,
          OP(2),
          review({ action: { description: 'Trocar o leitor', owner: 'Equipe fictícia', dueAt: '2026-11-05T15:00:00-03:00', status: 'open' } }).review,
        );
        clock.set('2026-11-05T15:00:00Z');
        const before = await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(before.analysis.actions).toMatchObject([{ operationId: OP(2), overdue: false }]);
        clock.advanceSeconds(3 * 3600 - 1);
        await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(reads()).toBe(1);
        // No prazo, a ação ainda não venceu (`dueAt < agora`); 1 s depois, sim.
        clock.advanceSeconds(2);
        const after = await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(reads()).toBe(2);
        expect(after.analysis.actions).toMatchObject([{ operationId: OP(2), overdue: true }]);
      });

      it('ação já vencida ou concluída não encurta o período encerrado', async () => {
        const action = (dueAt: string, status: string) => review({ action: { description: 'Ação fictícia', owner: 'Equipe fictícia', dueAt, status } }).review;
        uow.setReview(ORG_A, OP(1), action('2026-11-01T09:00:00-03:00', 'open'));
        uow.setReview(ORG_A, OP(2), action('2026-11-05T13:00:00-03:00', 'done'));
        clock.set('2026-11-05T15:00:00Z');
        const report = await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(report.analysis.actions).toMatchObject([
          { operationId: OP(1), overdue: true },
          { operationId: OP(2), overdue: false, status: 'done' },
        ]);
        clock.advanceSeconds(24 * 3600 - 1);
        await timed.get(principal(), CUSTOMER, OCTOBER);
        expect(reads()).toBe(1);
      });
    });

    it('cache não vaza entre organizações', async () => {
      await service.get(principal(), CUSTOMER, OCTOBER);
      expect((await appErrorOf(service.get(principal(ORG_B), CUSTOMER, OCTOBER))).statusCode).toBe(404);
      const fromB = await service.get(principal(ORG_B), CUSTOMER_B, OCTOBER);
      expect(fromB.customer.name).toBe('Cliente da B');
      expect(fromB.operations).toEqual([]);
      expect(fromB.coverage.tickets).toMatchObject({ available: true, count: 1 });
      expect(fromB.coverage.tasks).toMatchObject({ available: false, status: 'not_synced' });
    });
  });

  describe('saveReview (RF-41)', () => {
    it('cria sem revision, atualiza com a revision atual e audita sem o conteúdo', async () => {
      const created = await service.saveReview(principal(), OP(1), review());
      expect(created).toMatchObject({ operationId: OP(1), revision: 1, updatedAt: '2026-10-26T17:00:00.000Z' });
      const updated = await service.saveReview(principal(), OP(1), { ...review(), revision: 1 });
      expect(updated.revision).toBe(2);
      expect(uow.state.audit.map((a) => a.entry)).toEqual([
        { action: 'report.review_saved', entityType: 'operation', entityId: OP(1), before: null, after: { revision: 1 } },
        { action: 'report.review_saved', entityType: 'operation', entityId: OP(1), before: { revision: 1 }, after: { revision: 2 } },
      ]);
    });

    it('409: já existe e veio sem revision; revision diferente da atual', async () => {
      await service.saveReview(principal(), OP(1), review());
      expect((await appErrorOf(service.saveReview(principal(), OP(1), review()))).code).toBe('REVISION_CONFLICT');
      expect((await appErrorOf(service.saveReview(principal(), OP(1), { ...review(), revision: 7 }))).code).toBe('REVISION_CONFLICT');
      expect((await appErrorOf(service.saveReview(principal(), OP(2), { ...review(), revision: 1 }))).code).toBe('REVISION_CONFLICT');
      expect(uow.state.audit).toHaveLength(1);
    });

    it('400: horário conferido no futuro (relógio injetado)', async () => {
      const error = await appErrorOf(service.saveReview(principal(), OP(1), review({ endedAt: '2026-10-27T10:00:00-03:00', startedAt: '2026-10-26T10:00:00-03:00' })));
      expect(error).toMatchObject({ code: 'VALIDATION_ERROR', message: 'Horários confirmados de atendimento não podem estar no futuro.' });
      expect(error.details).toEqual({ fields: [{ field: 'body.review.endedAt', message: 'Horários confirmados de atendimento não podem estar no futuro.' }] });
      // Sem conferência, horário futuro é aceito (programação).
      await expect(service.saveReview(principal(), OP(1), review({ timingVerified: false, endedAt: '2026-10-27T10:00:00-03:00', startedAt: '2026-10-26T10:00:00-03:00' }))).resolves.toBeDefined();
    });

    it('404: atendimento de outra organização ou inexistente', async () => {
      expect((await appErrorOf(service.saveReview(principal(), OP(9), review()))).message).toBe(OPERATION_NOT_FOUND_MESSAGE);
      expect((await appErrorOf(service.saveReview(principal(), OP(77), review()))).statusCode).toBe(404);
      expect(uow.state.reviews.size).toBe(0);
    });
  });

  describe('saveNotes (RF-42)', () => {
    const notes = (extra: Record<string, unknown> = {}) =>
      notesBodySchema.parse({ startDate: '2026-10-01', endDate: '2026-10-31', notes: { responsible: 'Responsável fictício', scope: 'Escopo fictício' }, ...extra });

    it('cria, atualiza por período e audita sem o texto', async () => {
      expect(await service.saveNotes(principal(), CUSTOMER, notes())).toMatchObject({
        customerId: CUSTOMER,
        startDate: '2026-10-01',
        endDate: '2026-10-31',
        revision: 1,
        notes: { responsible: 'Responsável fictício', scope: 'Escopo fictício', summary: '', conclusion: '', reviewedBy: '' },
      });
      expect((await service.saveNotes(principal(), CUSTOMER, notes({ revision: 1 }))).revision).toBe(2);
      // Outro período do mesmo cliente é outra nota.
      expect((await service.saveNotes(principal(), CUSTOMER, notes({ startDate: '2026-09-01' }))).revision).toBe(1);
      expect(uow.state.audit.at(-1)?.entry).toEqual({
        action: 'report.notes_saved',
        entityType: 'report_notes',
        entityId: `${CUSTOMER}:2026-09-01:2026-10-31`,
        before: null,
        after: { customerId: CUSTOMER, startDate: '2026-09-01', endDate: '2026-10-31', revision: 1 },
      });
    });

    it('409 sem revision quando já existe; 404 para cliente de outra organização', async () => {
      await service.saveNotes(principal(), CUSTOMER, notes());
      expect((await appErrorOf(service.saveNotes(principal(), CUSTOMER, notes()))).code).toBe('REVISION_CONFLICT');
      expect((await appErrorOf(service.saveNotes(principal(), CUSTOMER_B, notes()))).statusCode).toBe(404);
    });
  });

  describe('exportCsv (RF-43)', () => {
    it('BOM, separador ;, sem identificadores internos, datas locais e proteção contra fórmula', async () => {
      await service.saveReview(principal(), OP(1), review({ occurrences: [{ system: 'Cancela', problem: '=HYPERLINK("x")', result: 'normalized' }] }));
      await service.saveNotes(principal(), CUSTOMER, notesBodySchema.parse({ startDate: '2026-10-01', endDate: '2026-10-31', notes: { conclusion: 'Tudo conferido' } }));
      const { filename, content } = await service.exportCsv(principal(), CUSTOMER, OCTOBER);
      expect(filename).toBe('relatorio-2026-10-01-2026-10-31.csv');
      expect(content.startsWith('﻿"ZARTIC 360 - RELATORIO TECNICO / PREVIA"')).toBe(true);
      const lines = content.slice(1).split('\r\n');
      expect(lines).toContain('"Cliente";"Condomínio Fictício"');
      expect(lines).toContain('"Duracao media (horas)";"1,5";"Amostra";"1"');
      const row = lines.find((l) => l.startsWith('"9001";'));
      expect(row).toContain('"2026-10-03 08:00";"Técnico Fictício";"Finalizada no Auvo";"Corretiva";"Cancela"');
      expect(row).toContain(`"'=HYPERLINK(""x"")"`);
      expect(row).toContain('"2026-10-03 09:00";"2026-10-03 10:00";"2026-10-03 10:00";"2026-10-03 11:30";"Sim"');
      expect(lines.at(-2)).toBe('"CONCLUSAO TECNICA";"Tudo conferido"');
      expect(content).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/);
    });

    it('RN-70: texto da ficha sem conferência sai como "A conferir na ficha"; conferido, sai o da revisão', async () => {
      const answers = [
        ['Local específico', 'Apto 101 da Moradora Fictícia'],
        ['Equipamento atendido', 'Interfone da Moradora Fictícia'],
        ['Diagnóstico', 'Moradora Fictícia relatou ruído'],
        ['Serviço executado', 'Ajuste pedido pela Moradora Fictícia'],
        ['Testes realizados', 'Chamada com a Moradora Fictícia'],
      ].map(([question, answer]) => ({ question, answer }));
      const detail = (report: string, extra: { question: string; answer: string }[] = []) => ({
        collectedAt: '2026-10-20T12:00:00.000Z',
        report,
        answers: [...answers, ...extra],
        times: [],
      });
      const add = (n: number, day: string, technicalDetail: unknown) =>
        uow.addOperation({
          id: OP(n),
          organizationId: ORG_A,
          customerId: CUSTOMER,
          sourceId: String(9000 + n),
          scheduledAt: new Date(`2026-10-${day}T12:00:00Z`),
          payload: { title: `Interfone ${n}`, owner: 'Técnico Fictício', finished: true },
          technicalDetail,
        });
      add(20, '12', detail('Aguardando a Moradora Fictícia liberar o acesso.')); // pendência tirada do relato livre
      add(21, '13', detail('', [{ question: 'Pendência', answer: 'Trocar a peça com a Moradora Fictícia' }])); // e do questionário

      // Na tela, o texto continua: é com ele que a ficha é conferida.
      expect(JSON.stringify((await service.get(principal(), CUSTOMER, OCTOBER)).analysis)).toContain('Moradora Fictícia');

      const before = (await service.exportCsv(principal(), CUSTOMER, OCTOBER)).content;
      expect(before).not.toContain('Moradora');
      const row = before.split('\r\n').find((l) => l.startsWith('"9020";'));
      expect(row).toContain('"A conferir na ficha";"A conferir na ficha";"Interfone 20";"A conferir na ficha";"A conferir na ficha";"A conferir na ficha"');
      expect(before.match(/"Plano sugerido\. Evidência: A conferir na ficha · [^"]+"/g)?.length).toBeGreaterThanOrEqual(2);
      // Campo que a ficha não traz continua como estava.
      expect(before.split('\r\n').find((l) => l.startsWith('"9001";'))).not.toContain('A conferir na ficha');

      await service.saveReview(principal(), OP(20), review({ occurrences: [{ system: 'Interfonia', location: 'Bloco A', diagnosis: 'Ruído na linha', result: 'normalized' }] }));
      const after = (await service.exportCsv(principal(), CUSTOMER, OCTOBER)).content;
      expect(after).not.toContain('Moradora');
      expect(after.split('\r\n').find((l) => l.startsWith('"9020";'))).toMatch(/"Bloco A".*"Ruído na linha"/);
    });
  });
});
