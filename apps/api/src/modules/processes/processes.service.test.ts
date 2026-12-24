import { buffer } from 'node:stream/consumers';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { MemoryObjectStorage } from '../../../test/fakes/memory-storage.js';
import { FakeProcessesUnitOfWork } from '../../../test/fakes/processes-uow.js';
import { SAMPLE_FILES } from '../../../test/fixtures/processes/files.js';
import { AppError } from '../../shared/errors.js';
import type { Scope } from '../access/permissions.js';
import type { UserPrincipal } from '../access/principal.js';
import { loadProcessCatalog } from './process-catalog.js';
import { MAX_FILE_BYTES } from '../../shared/files.js';
import { ASSIGNEES_LIMIT, listProcessesQuerySchema, updateStepBodySchema, type ProcessDetailDto } from './processes.schemas.js';
import { HISTORY_LIMIT, ProcessMessages, ProcessesService } from './processes.service.js';
import { StepRuleMessages } from './step.rules.js';

const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';
const ME = '00000000-0000-4000-a000-000000000001';
const OWNER = '00000000-0000-4000-a000-000000000002';
const ANA = '00000000-0000-4000-a000-000000000003';
const INVITED = '00000000-0000-4000-a000-000000000004';
const SUSPENDED = '00000000-0000-4000-a000-000000000005';
const OTHER_ORG_USER = '00000000-0000-4000-a000-000000000006';
const MISSING = '00000000-0000-4000-a000-0000000000ff';

const EDIT: Scope[] = ['processes:view', 'processes:edit'];
const DP_EDIT: Scope[] = [...EDIT, 'peopleProcesses:view', 'peopleProcesses:edit'];

const principal = (scopes: Scope[] = DP_EDIT, organizationId = ORG_A): UserPrincipal => ({
  kind: 'user',
  userId: ME,
  organizationId,
  name: 'Pessoa Teste',
  email: 'pessoa@empresa.invalid',
  role: 'member',
  scopes: new Set(scopes),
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

const patch = (body: Record<string, unknown>) => updateStepBodySchema.parse(body);
const list = (query: Record<string, unknown> = {}) => listProcessesQuerySchema.parse(query);

describe('ProcessesService', () => {
  let uow: FakeProcessesUnitOfWork;
  let storage: MemoryObjectStorage;
  let clock: FakeClock;
  let logs: { level: 'warn' | 'error'; msg: string; obj: object }[];
  let service: ProcessesService;

  beforeEach(() => {
    uow = new FakeProcessesUnitOfWork();
    storage = new MemoryObjectStorage();
    clock = fakeClock('2026-12-02T12:00:00.000Z');
    logs = [];
    const log = {
      warn: (obj: object, msg: string) => logs.push({ level: 'warn', msg, obj }),
      error: (obj: object, msg: string) => logs.push({ level: 'error', msg, obj }),
    };
    service = new ProcessesService(uow, storage, loadProcessCatalog(), log, clock);
    uow.addUser(ORG_A, { id: ME, name: 'Pessoa Teste' });
    uow.addUser(ORG_A, { id: OWNER, name: 'Dona Fictícia', role: 'owner', status: 'invited' });
    uow.addUser(ORG_A, { id: ANA, name: 'Ana Fictícia' });
    uow.addUser(ORG_A, { id: INVITED, name: 'Bruno Convidado', status: 'invited' });
    uow.addUser(ORG_A, { id: SUSPENDED, name: 'Carla Suspensa', status: 'suspended' });
    uow.addUser(ORG_B, { id: OTHER_ORG_USER, name: 'Pessoa da B' });
  });

  /** P14 = Compras (6 etapas, começa em P14-1); P01 = DP e RH. */
  const create = (templateId = 'P14', p = principal()) => service.create(p, { templateId, title: 'Compra de câmeras fictícias' });
  const firstStep = (run: ProcessDetailDto) => run.steps[0]!.id;
  const upload = (run: ProcessDetailDto, bytes: Uint8Array = SAMPLE_FILES.pdf, filename = 'nota.pdf', p = principal()) =>
    service.uploadFile(p, run.id, firstStep(run), { filename, bytes });

  describe('catálogo e responsáveis', () => {
    it('catálogo: modelos e indicadores da versão Sites', () => {
      const catalog = service.getCatalog();
      expect(catalog.templates).toHaveLength(25);
      expect(catalog.indicators).toHaveLength(32);
    });

    it('RN-48: proprietário primeiro e usuários ativos por nome; sem convidados, suspensos ou outra organização', async () => {
      const { items } = await service.assignees(principal());
      expect(items).toEqual([
        { id: OWNER, name: 'Dona Fictícia', role: 'owner' },
        { id: ANA, name: 'Ana Fictícia', role: 'member' },
        { id: ME, name: 'Pessoa Teste', role: 'member' },
      ]);
      expect(logs).toEqual([]);
    });

    /** Membros fictícios "Membro 000", "Membro 001"…: por nome, ficam entre "Ana Fictícia" e "Pessoa Teste". */
    const addMembers = (count: number) => {
      for (let i = 0; i < count; i++) {
        uow.addUser(ORG_A, { id: `00000000-0000-4000-b000-${String(i).padStart(12, '0')}`, name: `Membro ${String(i).padStart(3, '0')}` });
      }
    };

    it('§8.1: exatamente no teto, devolve todos sem aviso', async () => {
      addMembers(ASSIGNEES_LIMIT - 3); // + proprietário, Ana e eu = 500
      const { items } = await service.assignees(principal());
      expect(items).toHaveLength(ASSIGNEES_LIMIT);
      expect(items.at(-1)).toEqual({ id: ME, name: 'Pessoa Teste', role: 'member' });
      expect(logs).toEqual([]);
    });

    it('§8.1: acima do teto, corta em 500 com o proprietário primeiro e avisa no log sem nomes', async () => {
      addMembers(ASSIGNEES_LIMIT); // 503 elegíveis
      const { items } = await service.assignees(principal());
      expect(items).toHaveLength(ASSIGNEES_LIMIT);
      expect(items[0]).toEqual({ id: OWNER, name: 'Dona Fictícia', role: 'owner' });
      expect(items.at(-1)?.name).toBe('Membro 497');
      expect(logs).toEqual([{ level: 'warn', msg: 'process_assignees_truncated', obj: { organizationId: ORG_A, limit: ASSIGNEES_LIMIT } }]);
    });
  });

  describe('criar (RF-50)', () => {
    it('copia as etapas do modelo em aberto, grava o histórico e audita', async () => {
      const run = await service.create(principal(), { templateId: 'P14', title: 'Compra fictícia', reference: '' });
      expect(run).toMatchObject({ templateId: 'P14', sector: 'Compras', title: 'Compra fictícia', reference: null, revision: 1, files: [] });
      expect(run.steps).toHaveLength(6);
      expect(run.steps.every((s) => s.status === 'Não iniciada' && s.assignee === null && s.due === null)).toBe(true);
      expect(run.history).toEqual([
        { at: '2026-12-02T12:00:00.000Z', actorId: ME, actorName: 'Pessoa Teste', action: ProcessMessages.created, stepId: null, before: null, after: null, reason: null },
      ]);
      expect(uow.state.audit.map((a) => a.entry)).toEqual([
        { action: 'process.created', entityType: 'process', entityId: run.id, after: { templateId: 'P14', sector: 'Compras', title: 'Compra fictícia' } },
      ]);
    });

    it('modelo inexistente → 400 em body.templateId', async () => {
      const error = await appErrorOf(service.create(principal(), { templateId: 'P99', title: 'x' }));
      expect(error.statusCode).toBe(400);
      expect(error.details).toEqual({ fields: [{ field: 'body.templateId', message: ProcessMessages.templateNotFound }] });
    });

    it('RN-47: modelo de DP exige peopleProcesses:edit (403); com o escopo, cria', async () => {
      for (const scopes of [EDIT, [...EDIT, 'peopleProcesses:view'] as Scope[]]) {
        expect((await appErrorOf(create('P01', principal(scopes)))).statusCode).toBe(403);
      }
      expect((await create('P01')).sector).toBe('DP e RH');
      expect(uow.state.runs.size).toBe(1);
    });

    it('sem processes:edit → 403 (o service confere de novo)', async () => {
      expect((await appErrorOf(create('P14', principal(['processes:view'])))).statusCode).toBe(403);
    });
  });

  describe('consultar e listar', () => {
    it('processo de outra organização → 404', async () => {
      const run = await create();
      const error = await appErrorOf(service.get(principal(DP_EDIT, ORG_B), run.id));
      expect(error.statusCode).toBe(404);
      expect(error.message).toBe(ProcessMessages.notFound);
      expect((await service.list(principal(DP_EDIT, ORG_B), list())).items).toEqual([]);
    });

    it('ordena por atualização (mais recente primeiro), pagina por cursor e filtra por setor', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) {
        ids.push((await create()).id);
        clock.advanceSeconds(60);
      }
      const dp = await create('P01');
      const page1 = await service.list(principal(), list({ limit: 2 }));
      expect(page1.items.map((r) => r.id)).toEqual([dp.id, ids[2]]);
      expect(page1.items[0]).not.toHaveProperty('history');
      const page2 = await service.list(principal(), list({ limit: 2, cursor: page1.nextCursor }));
      expect(page2.items.map((r) => r.id)).toEqual([ids[1], ids[0]]);
      expect(page2.nextCursor).toBeNull();
      expect((await service.list(principal(), list({ sector: 'DP e RH' }))).items.map((r) => r.id)).toEqual([dp.id]);
    });

    it('RF-54: repassa a busca e a situação com o relógio do service; busca vazia não filtra; RN-47 continua valendo', async () => {
      await service.list(principal(['processes:view']), list({ q: '  câmeras ', situation: 'late' }));
      await service.list(principal(['processes:view']), list({ q: '   ' }));
      const [searched, blank] = uow.processes.listFilters;
      expect(searched).toMatchObject({ q: 'câmeras', situation: { is: 'late', now: clock() }, excludeSector: 'DP e RH' });
      expect(blank?.q).toBeUndefined();
      expect(blank?.situation).toBeUndefined();
    });

    it('cursor adulterado → 400', async () => {
      for (const cursor of ['nao-e-base64', Buffer.from(JSON.stringify(['2026-12-02', MISSING])).toString('base64url'), Buffer.from(JSON.stringify(['2026-12-02T12:00:00.000000Z', 'x'])).toString('base64url')]) {
        expect((await appErrorOf(service.list(principal(), list({ cursor })))).statusCode).toBe(400);
      }
    });

    it('payload ilegível → 500 com log, sem o conteúdo', async () => {
      const run = await create();
      uow.state.runs.get(run.id)!.payload = { steps: 'quebrado' };
      expect((await appErrorOf(service.get(principal(), run.id))).statusCode).toBe(500);
      expect(logs).toEqual([expect.objectContaining({ level: 'error', msg: 'process_payload_unreadable' })]);
      expect(JSON.stringify(logs)).not.toContain('quebrado');
    });
  });

  describe('resumo (RF-53)', () => {
    it('conta etapas abertas, sem responsável elegível, atrasadas, concluídas e a pontualidade; soma as horas', async () => {
      const run = await create(); // P14: 6 etapas, todas em aberto
      const [s1, s2, s3, s4] = run.steps.map((s) => s.id) as [string, string, string, string];
      let revision = 1;
      const step = async (stepId: string, body: Record<string, unknown>) => {
        revision = (await service.updateStep(principal(), run.id, stepId, patch({ revision, ...body }))).revision;
      };
      await step(s1, { assignee: OWNER, due: '2026-12-10T12:00:00Z', hours: 2 }); // em dia
      await step(s2, { assignee: ANA, due: '2026-12-01T12:00:00Z', hours: 1.5 }); // vencida (o relógio está em 02/12)
      uow.addFile(ORG_A, run.id, s3);
      uow.addFile(ORG_A, run.id, s4);
      await step(s3, { due: '2026-12-05T12:00:00Z' });
      await step(s3, { status: 'Concluída' }); // concluída antes do prazo original
      await step(s4, { due: '2026-12-01T12:00:00Z' });
      await step(s4, { status: 'Concluída' }); // concluída depois do prazo original
      uow.state.users.find((u) => u.id === ANA)!.status = 'suspended'; // RN-48: deixa de ser responsável elegível

      expect(await service.summary(principal())).toEqual({
        runs: 1,
        steps: { open: 4, unassigned: 3, late: 1, completed: 2, completedWithOriginalDue: 2, completedOnTime: 1 },
        hours: 3.5,
      });
    });

    it('RN-47: sem peopleProcesses:view, os processos de DP ficam fora; outra organização não entra', async () => {
      await create();
      await create('P01');
      expect((await service.summary(principal(DP_EDIT))).runs).toBe(2);
      expect((await service.summary(principal(['processes:view']))).runs).toBe(1);
      expect(await service.summary(principal(DP_EDIT, ORG_B))).toEqual({
        runs: 0,
        steps: { open: 0, unassigned: 0, late: 0, completed: 0, completedWithOriginalDue: 0, completedOnTime: 0 },
        hours: 0,
      });
    });

    it('sem processes:view → 403 (o service confere de novo)', async () => {
      expect((await appErrorOf(service.summary(principal(['home:view'])))).statusCode).toBe(403);
    });
  });

  describe('RN-47: Processos de DP', () => {
    let dp: ProcessDetailDto;
    let fileId: string;
    beforeEach(async () => {
      dp = await create('P01');
      fileId = uow.addFile(ORG_A, dp.id, firstStep(dp));
    });

    it('sem peopleProcesses:view: não lista e responde 404 em tudo, com a mesma mensagem de inexistente', async () => {
      const p = principal(EDIT);
      expect((await service.list(p, list())).items).toEqual([]);
      const attempts: [Promise<unknown>, string][] = [
        [service.get(p, dp.id), ProcessMessages.notFound],
        [service.updateStep(p, dp.id, firstStep(dp), patch({ revision: 1, notes: 'x' })), ProcessMessages.notFound],
        [upload(dp, SAMPLE_FILES.pdf, 'x.pdf', p), ProcessMessages.notFound],
        [service.openFile(p, fileId), ProcessMessages.fileNotFound],
        [service.deleteFile(p, fileId), ProcessMessages.fileNotFound],
      ];
      for (const [attempt, message] of attempts) {
        const error = await appErrorOf(attempt);
        expect(error.statusCode).toBe(404);
        expect(error.message).toBe(message);
      }
      expect(storage.calls).toEqual([]);
    });

    it('com peopleProcesses:view sem :edit: lê, mas não altera (403)', async () => {
      const p = principal([...EDIT, 'peopleProcesses:view']);
      expect((await service.get(p, dp.id)).id).toBe(dp.id);
      expect((await service.list(p, list())).items.map((r) => r.id)).toEqual([dp.id]);
      for (const attempt of [service.updateStep(p, dp.id, firstStep(dp), patch({ revision: 1, notes: 'x' })), upload(dp, SAMPLE_FILES.pdf, 'x.pdf', p), service.deleteFile(p, fileId)]) {
        expect((await appErrorOf(attempt)).statusCode).toBe(403);
      }
    });
  });

  describe('alterar etapa (RF-51)', () => {
    it('grava, incrementa a revision, registra o histórico e audita só o que mudou (sem o texto das notas)', async () => {
      const run = await create();
      clock.advanceSeconds(3600);
      const updated = await service.updateStep(
        principal(),
        run.id,
        firstStep(run),
        patch({ revision: 1, status: 'Em andamento', assignee: ANA, due: '2026-12-10T18:00:00-03:00', hours: 1.5, notes: 'Cotação com dados internos' }),
      );
      expect(updated.revision).toBe(2);
      expect(updated.updatedAt).toBe('2026-12-02T13:00:00.000Z');
      expect(updated.steps[0]).toMatchObject({
        status: 'Em andamento',
        assignee: ANA,
        assigneeName: 'Ana Fictícia',
        due: '2026-12-10T21:00:00.000Z',
        originalDue: '2026-12-10T21:00:00.000Z',
        hours: 1.5,
        notes: 'Cotação com dados internos',
        startedAt: '2026-12-02T13:00:00.000Z',
      });
      expect(updated.history.at(-1)).toEqual({
        at: '2026-12-02T13:00:00.000Z',
        actorId: ME,
        actorName: 'Pessoa Teste',
        action: run.steps[0]!.title,
        stepId: firstStep(run),
        before: { status: 'Não iniciada', due: null, assignee: null, assigneeName: null, hours: 0 },
        after: { status: 'Em andamento', due: '2026-12-10T21:00:00.000Z', assignee: ANA, assigneeName: 'Ana Fictícia', hours: 1.5 },
        reason: null,
      });
      const audit = uow.state.audit.at(-1)!.entry;
      expect(audit).toEqual({
        action: 'process.step_updated',
        entityType: 'process',
        entityId: run.id,
        before: { stepId: firstStep(run), status: 'Não iniciada', due: null, assignee: null, hours: 0 },
        after: { stepId: firstStep(run), status: 'Em andamento', due: '2026-12-10T21:00:00.000Z', assignee: ANA, hours: 1.5, notesChanged: true },
      });
      expect(JSON.stringify(audit)).not.toContain('Cotação');
    });

    it('revision divergente → 409; etapa inexistente → 404; processo inexistente → 404', async () => {
      const run = await create();
      expect((await appErrorOf(service.updateStep(principal(), run.id, firstStep(run), patch({ revision: 2, notes: 'x' })))).code).toBe('REVISION_CONFLICT');
      const step = await appErrorOf(service.updateStep(principal(), run.id, 'P99-1', patch({ revision: 1, notes: 'x' })));
      expect([step.statusCode, step.message]).toEqual([404, ProcessMessages.stepNotFound]);
      expect((await appErrorOf(service.updateStep(principal(), MISSING, 'P14-1', patch({ revision: 1, notes: 'x' })))).statusCode).toBe(404);
      expect(uow.state.audit).toHaveLength(1);
    });

    it('sem mudança efetiva → 200 com o registro atual, sem gravar nem auditar', async () => {
      const run = await create();
      const same = await service.updateStep(principal(), run.id, firstStep(run), patch({ revision: 1, status: 'Não iniciada', notes: '' }));
      expect(same.revision).toBe(1);
      expect(same.history).toHaveLength(1);
      expect(uow.state.audit).toHaveLength(1);
    });

    describe('RN-48: responsável', () => {
      it('usuário ativo, o proprietário (mesmo ainda convidado) ou ninguém', async () => {
        const run = await create();
        let rev = 1;
        for (const [assignee, name] of [[OWNER, 'Dona Fictícia'], [ANA, 'Ana Fictícia'], [null, null]] as const) {
          const updated = await service.updateStep(principal(), run.id, firstStep(run), patch({ revision: rev, assignee }));
          rev = updated.revision;
          expect(updated.steps[0]).toMatchObject({ assignee, assigneeName: name });
        }
      });

      it('convidado, suspenso, de outra organização ou inexistente → 400 em body.assignee', async () => {
        const run = await create();
        for (const assignee of [INVITED, SUSPENDED, OTHER_ORG_USER, MISSING]) {
          const error = await appErrorOf(service.updateStep(principal(), run.id, firstStep(run), patch({ revision: 1, assignee })));
          expect(error.statusCode).toBe(400);
          expect(error.details).toEqual({ fields: [{ field: 'body.assignee', message: ProcessMessages.assignee }] });
        }
      });
    });

    it('RN-41: concluir sem anexo → 422; com anexo, conclui', async () => {
      const run = await create();
      const step = firstStep(run);
      const error = await appErrorOf(service.updateStep(principal(), run.id, step, patch({ revision: 1, status: 'Concluída' })));
      expect([error.statusCode, error.message]).toEqual([422, StepRuleMessages.completeWithoutFile]);
      // Anexo de outra etapa não conta.
      uow.addFile(ORG_A, run.id, run.steps[1]!.id);
      expect((await appErrorOf(service.updateStep(principal(), run.id, step, patch({ revision: 1, status: 'Concluída' })))).statusCode).toBe(422);
      uow.addFile(ORG_A, run.id, step);
      const done = await service.updateStep(principal(), run.id, step, patch({ revision: 1, status: 'Concluída' }));
      expect(done.steps[0]).toMatchObject({ status: 'Concluída', completedAt: '2026-12-02T12:00:00.000Z' });
      expect(done.files.map((f) => f.stepId).sort()).toEqual([step, run.steps[1]!.id].sort());
    });

    it('RN-42 a RN-44 pelo service: justificativa vai para a etapa e para o histórico', async () => {
      const run = await create();
      const step = firstStep(run);
      expect((await appErrorOf(service.updateStep(principal(), run.id, step, patch({ revision: 1, status: 'Bloqueada' })))).statusCode).toBe(400);
      const blocked = await service.updateStep(principal(), run.id, step, patch({ revision: 1, status: 'Bloqueada', reason: 'Aguardando fornecedor' }));
      expect(blocked.steps[0]).toMatchObject({ status: 'Bloqueada', reason: 'Aguardando fornecedor', blockedAt: '2026-12-02T12:00:00.000Z' });
      expect(blocked.history.at(-1)?.reason).toBe('Aguardando fornecedor');
      expect(uow.state.audit.at(-1)?.entry.after).toMatchObject({ status: 'Bloqueada', reasonChanged: true });
    });

    it(`histórico guarda só as últimas ${HISTORY_LIMIT} alterações`, async () => {
      const run = await create();
      const stored = uow.state.runs.get(run.id)!.payload as { history: unknown[] };
      stored.history = Array.from({ length: HISTORY_LIMIT }, (_, i) => ({ at: '2026-12-01T00:00:00.000Z', actorName: `antigo ${i}`, action: 'x' }));
      const updated = await service.updateStep(principal(), run.id, firstStep(run), patch({ revision: 1, notes: 'nova' }));
      expect(updated.history).toHaveLength(HISTORY_LIMIT);
      expect(updated.history[0]?.actorName).toBe('antigo 1');
      expect(updated.history.at(-1)?.actorName).toBe('Pessoa Teste');
    });
  });

  describe('anexos (RF-52, RN-46)', () => {
    it('PDF com extensão .png é aceito como PDF; grava o objeto na chave do servidor e depois o registro', async () => {
      const run = await create();
      const file = await upload(run, SAMPLE_FILES.pdf, 'C:\\fotos\\comprovante.png');
      expect(file).toMatchObject({ stepId: firstStep(run), name: 'comprovante.png', mime: 'application/pdf', sizeBytes: SAMPLE_FILES.pdf.length, uploadedBy: ME, uploadedByName: 'Pessoa Teste' });
      const key = `processes/${ORG_A}/${run.id}/${file.id}`;
      expect(storage.calls).toEqual([{ op: 'put', key }]);
      expect(storage.objects.get(key)).toEqual(SAMPLE_FILES.pdf);
      expect(uow.state.files.get(file.id)?.objectKey).toBe(key);
      expect(uow.state.audit.at(-1)?.entry).toEqual({
        action: 'process.file_uploaded',
        entityType: 'process_file',
        entityId: file.id,
        after: { runId: run.id, stepId: firstStep(run), name: 'comprovante.png', mime: 'application/pdf', sizeBytes: SAMPLE_FILES.pdf.length },
      });
      expect((await service.get(principal(), run.id)).files.map((f) => f.id)).toEqual([file.id]);
    });

    it('executável renomeado para .pdf → 415, sem gravar nada', async () => {
      const run = await create();
      const error = await appErrorOf(upload(run, SAMPLE_FILES.exe, 'nota.pdf'));
      expect([error.statusCode, error.code, error.message]).toEqual([415, 'UNSUPPORTED_MEDIA_TYPE', ProcessMessages.fileType]);
      expect(storage.calls).toEqual([]);
      expect(uow.state.files.size).toBe(0);
    });

    it('vazio → 400; acima de 10 MB → 413; etapa inexistente → 404', async () => {
      const run = await create();
      expect((await appErrorOf(upload(run, new Uint8Array()))).statusCode).toBe(400);
      const big = new Uint8Array(MAX_FILE_BYTES + 1);
      big.set(SAMPLE_FILES.pdf);
      expect((await appErrorOf(upload(run, big))).statusCode).toBe(413);
      expect((await appErrorOf(service.uploadFile(principal(), run.id, 'P01-1', { filename: 'x.pdf', bytes: SAMPLE_FILES.pdf }))).statusCode).toBe(404);
      expect(storage.calls).toEqual([]);
    });

    it('exatamente 10 MB é aceito', async () => {
      const run = await create();
      const max = new Uint8Array(MAX_FILE_BYTES);
      max.set(SAMPLE_FILES.png);
      expect((await upload(run, max, 'foto.png')).sizeBytes).toBe(MAX_FILE_BYTES);
    });

    it('31º anexo da etapa → 422, sem tocar no armazenamento', async () => {
      const run = await create();
      for (let i = 0; i < 30; i++) uow.addFile(ORG_A, run.id, firstStep(run));
      const error = await appErrorOf(upload(run));
      expect([error.statusCode, error.message]).toEqual([422, ProcessMessages.fileLimit]);
      expect(storage.calls).toEqual([]);
      // Outra etapa continua aceitando.
      expect((await service.uploadFile(principal(), run.id, run.steps[1]!.id, { filename: 'x.pdf', bytes: SAMPLE_FILES.pdf })).stepId).toBe(run.steps[1]!.id);
    });

    it('falha ao gravar o objeto → 503, sem registro nem auditoria', async () => {
      const run = await create();
      storage.failNext.put = new Error('disk full');
      const error = await appErrorOf(upload(run));
      expect([error.statusCode, error.message]).toEqual([503, ProcessMessages.storageUnavailable]);
      expect(uow.state.files.size).toBe(0);
      expect(uow.state.audit.map((a) => a.entry.action)).toEqual(['process.created']);
      expect(logs).toEqual([expect.objectContaining({ level: 'error', msg: 'process_storage_failed' })]);
    });

    it('falha ao gravar o registro → apaga o objeto já gravado', async () => {
      const run = await create();
      uow.hooks.beforeInsertFile = () => {
        throw new Error('insert failed');
      };
      await expect(upload(run)).rejects.toThrow('insert failed');
      expect(storage.calls.map((c) => c.op)).toEqual(['put', 'delete']);
      expect(storage.calls[0]?.key).toBe(storage.calls[1]?.key);
      expect(storage.objects.size).toBe(0);
      expect(uow.state.files.size).toBe(0);
    });

    it('falha ao gravar o registro e ao limpar → erro original, órfão registrado no log', async () => {
      const run = await create();
      uow.hooks.beforeInsertFile = () => {
        throw new Error('insert failed');
      };
      storage.failNext.delete = new Error('disk gone');
      await expect(upload(run)).rejects.toThrow('insert failed');
      expect(logs.map((l) => l.msg)).toEqual(['process_file_orphan_cleanup_failed']);
    });

    describe('download', () => {
      it('tipo vem de process_files.mime (o driver não devolve Content-Type); bytes e nome gravados', async () => {
        const run = await create();
        const file = await upload(run, SAMPLE_FILES.pdf, 'comprovante.png');
        const download = await service.openFile(principal(), file.id);
        expect(download).toMatchObject({ mime: 'application/pdf', name: 'comprovante.png', size: SAMPLE_FILES.pdf.length });
        expect(new Uint8Array(await buffer(download.body))).toEqual(SAMPLE_FILES.pdf);
      });

      it('registro sem objeto → 404 "Documento não disponível." com log; arquivo de outra organização → 404', async () => {
        const run = await create();
        const fileId = uow.addFile(ORG_A, run.id, firstStep(run));
        const missing = await appErrorOf(service.openFile(principal(), fileId));
        expect([missing.statusCode, missing.message]).toEqual([404, ProcessMessages.fileUnavailable]);
        expect(logs.map((l) => l.msg)).toEqual(['process_file_object_missing']);
        const other = await appErrorOf(service.openFile(principal(DP_EDIT, ORG_B), fileId));
        expect([other.statusCode, other.message]).toEqual([404, ProcessMessages.fileNotFound]);
      });

      it('falha do armazenamento → 503', async () => {
        const run = await create();
        const file = await upload(run);
        storage.failNext.get = new Error('io error');
        expect((await appErrorOf(service.openFile(principal(), file.id))).statusCode).toBe(503);
      });
    });

    describe('remoção', () => {
      it('remove o registro, audita e depois apaga o objeto', async () => {
        const run = await create();
        const file = await upload(run);
        await service.deleteFile(principal(), file.id);
        expect(uow.state.files.size).toBe(0);
        expect(storage.objects.size).toBe(0);
        expect(storage.calls.map((c) => c.op)).toEqual(['put', 'delete']);
        expect(uow.state.audit.at(-1)?.entry).toEqual({
          action: 'process.file_deleted',
          entityType: 'process_file',
          entityId: file.id,
          before: { runId: run.id, stepId: firstStep(run), name: 'nota.pdf', mime: 'application/pdf', sizeBytes: SAMPLE_FILES.pdf.length },
        });
        expect((await appErrorOf(service.deleteFile(principal(), file.id))).statusCode).toBe(404);
        expect((await appErrorOf(service.deleteFile(principal(DP_EDIT, ORG_B), file.id))).statusCode).toBe(404);
      });

      it('RN-41: o último anexo de etapa concluída não sai (422); havendo outro, sai', async () => {
        const run = await create();
        const first = await upload(run);
        await service.updateStep(principal(), run.id, firstStep(run), patch({ revision: 1, status: 'Concluída' }));
        const error = await appErrorOf(service.deleteFile(principal(), first.id));
        expect([error.statusCode, error.message]).toEqual([422, ProcessMessages.lastFileOfCompleted]);
        expect(uow.state.files.size).toBe(1);
        const second = await upload(run, SAMPLE_FILES.jpeg, 'foto.jpg');
        await service.deleteFile(principal(), first.id);
        expect([...uow.state.files.keys()]).toEqual([second.id]);
      });

      it('falha ao apagar o objeto não desfaz a remoção: sobra um órfão, registrado no log', async () => {
        const run = await create();
        const file = await upload(run);
        storage.failNext.delete = new Error('io error');
        await service.deleteFile(principal(), file.id);
        expect(uow.state.files.size).toBe(0);
        expect(logs.map((l) => l.msg)).toEqual(['process_file_object_delete_failed']);
      });
    });
  });
});
