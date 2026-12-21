import { beforeEach, describe, expect, it } from 'vitest';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { FakeRecruitmentUnitOfWork } from '../../../test/fakes/recruitment-uow.js';
import { AppError } from '../../shared/errors.js';
import { encodeCursor } from '../../shared/pagination.js';
import type { ServicePrincipal, UserPrincipal } from '../access/principal.js';
import catalogJson from './questionnaire-catalog.json' with { type: 'json' };
import { loadQuestionnaireCatalog, QuestionnaireMessages } from './questionnaires.js';
import { importedCandidateId } from './recruitment.rules.js';
import {
  assessmentsQuerySchema,
  createCandidateBodySchema,
  EXPORT_MAX_ROWS,
  exportQuerySchema,
  importCandidatesBodySchema,
  importQuestionnairesBodySchema,
  RecruitmentMessages,
  reviewAssessmentBodySchema,
  triageQuerySchema,
  triageSummaryQuerySchema,
  updateCandidateBodySchema,
  type CandidateDto,
} from './recruitment.schemas.js';
import { findDuplicateExternalIds, RecruitmentService } from './recruitment.service.js';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';
const catalog = loadQuestionnaireCatalog();

function user(organizationId = ORG_A): UserPrincipal {
  return { kind: 'user', userId: '00000000-0000-4000-8000-0000000000a1', organizationId, name: 'Analista RH', email: 'rh@empresa.invalid', role: 'member', scopes: new Set(), sessionId: 's' };
}

function robot(organizationId = ORG_A): ServicePrincipal {
  return { kind: 'service', serviceAccountId: '00000000-0000-4000-8000-0000000000f1', organizationId, name: 'Robô de recrutamento', scopes: new Set(['recruitment:import']) };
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

type RoleJson = { schema: string; key: { scores: number[] }[] };
const roles = catalogJson as unknown as Record<string, RoleJson>;

function roleResponse(role: string, nome = 'Pessoa de teste') {
  const c = roles[role] as RoleJson;
  return {
    schema: c.schema,
    vaga: role,
    nome,
    data: '2026-11-17',
    respostas: c.key.map((k) => ({ best: 'ABCD'[k.scores.indexOf(4)], worst: 'ABCD'[k.scores.indexOf(1)] })),
    caso: 'Exemplo fictício de revisão da decisão.',
    relato: 'Exemplo fictício de comunicação.',
  };
}

function importBody(candidates: unknown[], selection: Record<string, unknown> = {}) {
  return importCandidatesBodySchema.parse({
    selection: { id: 'selecao-2026-11', title: 'Técnico de manutenção', since: '2026-11-01', ...selection },
    candidates,
  });
}

function candidate(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: `Candidato ${id}`,
    email: `${id}@exemplo.invalid`,
    location: 'Bairro Fictício',
    summary: 'Resumo fictício da análise.',
    stability: 1,
    operations: 3,
    education: null,
    sources: [{ url: `https://mail.google.com/mail/u/0/#inbox/${id}`, subject: 'Currículo', received: '2026-11-03', files: ['cv.pdf'] }],
    ...extra,
  };
}

describe('RecruitmentService', () => {
  let uow: FakeRecruitmentUnitOfWork;
  let clock: FakeClock;
  let logs: { obj: object; msg: string }[];
  let service: RecruitmentService;

  beforeEach(() => {
    uow = new FakeRecruitmentUnitOfWork();
    clock = fakeClock('2026-12-02T12:00:00.000Z');
    logs = [];
    service = new RecruitmentService(uow, catalog, { error: (obj, msg) => void logs.push({ obj, msg }) }, clock);
  });

  describe('importCandidates (RF-61, RN-53)', () => {
    it('grava seleção, candidatos e histórico; audita com a conta de serviço', async () => {
      const result = await service.importCandidates(robot(), importBody([candidate('c1'), candidate('c2', { email: undefined, text: 'Texto do currículo' })]));
      expect(result).toMatchObject({ selection: 'selecao-2026-11', selectionCreated: true, added: 2, existing: 0, total: 2 });
      expect(uow.count(ORG_A, 'candidate')).toBe(2);
      expect(uow.count(ORG_A, 'selection')).toBe(1);
      expect(uow.count(ORG_A, 'run')).toBe(1);

      const id = importedCandidateId(ORG_A, 'selecao-2026-11', 'c1');
      const page = await service.list(user(), { kind: 'candidate', limit: 50 });
      const c1 = page.items.find((i) => i.id === id) as CandidateDto;
      expect(c1).toMatchObject({
        kind: 'candidate',
        origin: 'import',
        externalId: 'c1',
        selection: 'selecao-2026-11',
        reviewStatus: 'A revisar',
        notes: '',
        distance: { Olinda: null, Paiva: null },
        revision: 1,
        history: [{ at: '2026-12-02T12:00:00.000Z', actor: 'Robô de recrutamento', action: 'Análise importada' }],
      });
      expect(page.items.find((i) => i.id === importedCandidateId(ORG_A, 'selecao-2026-11', 'c2'))).toMatchObject({ email: '', text: 'Texto do currículo' });

      const [audit] = uow.state.audit;
      expect(audit?.actor.kind).toBe('service');
      expect(audit?.entry).toMatchObject({
        action: 'recruitment.candidates_imported',
        entityType: 'recruitment_selection',
        entityId: 'selecao-2026-11',
        after: { selectionCreated: true, added: 2, existing: 0, total: 2, runId: result.runId, source: 'Importação assistida' },
      });
      // Sem dados pessoais dos candidatos na auditoria.
      expect(JSON.stringify(audit?.entry)).not.toContain('exemplo.invalid');
    });

    it('idempotente: reimportar não duplica, preserva a revisão humana e a seleção da primeira importação', async () => {
      await service.importCandidates(robot(), importBody([candidate('c1')]));
      const id = importedCandidateId(ORG_A, 'selecao-2026-11', 'c1');
      await service.updateCandidate(user(), id, updateCandidateBodySchema.parse({ revision: 1, reviewStatus: 'Entrevistar', notes: 'Chamar na segunda.' }));

      clock.advance(60_000);
      const again = await service.importCandidates(robot(), importBody([candidate('c1', { name: 'Outro nome' }), candidate('c3')], { title: 'Título novo' }));
      expect(again).toMatchObject({ selectionCreated: false, added: 1, existing: 1, total: 2 });
      expect(uow.count(ORG_A, 'candidate')).toBe(2);
      expect(uow.count(ORG_A, 'run')).toBe(2);

      const items = (await service.list(user(), { limit: 50 })).items;
      expect(items.find((i) => i.id === id)).toMatchObject({ name: 'Candidato c1', reviewStatus: 'Entrevistar', notes: 'Chamar na segunda.', revision: 2 });
      expect(items.find((i) => i.kind === 'selection')).toMatchObject({ id: 'selecao-2026-11', title: 'Técnico de manutenção' });
    });

    it('ids externos repetidos recusam o lote inteiro (400), sem gravar', async () => {
      const error = await rejection(service.importCandidates(robot(), importBody([candidate('c1'), candidate('c2'), candidate('c1')])));
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe(RecruitmentMessages.duplicates);
      expect(error.details).toEqual({ duplicates: ['c1'], duplicateCount: 1 });
      expect(uow.count(ORG_A)).toBe(0);
      expect(uow.state.audit).toHaveLength(0);
    });

    it('lote sem candidatos registra a seleção e a execução', async () => {
      const result = await service.importCandidates(robot(), importCandidatesBodySchema.parse({ selection: { id: 'sel-vazia', title: 'Seleção', since: '2026-11-01T00:00:00-03:00' }, candidates: [], source: 'Robô Gmail' }));
      expect(result).toMatchObject({ added: 0, existing: 0, total: 0 });
      const run = (await service.list(user(), { kind: 'run', limit: 50 })).items[0];
      expect(run).toMatchObject({ kind: 'run', selection: 'sel-vazia', added: 0, existing: 0, actor: 'Robô de recrutamento', source: 'Robô Gmail' });
    });

    it('findDuplicateExternalIds devolve cada repetido uma vez', () => {
      expect(findDuplicateExternalIds([{ id: 'a' }, { id: 'b' }, { id: 'a' }, { id: 'a' }, { id: 'b' }])).toEqual(['a', 'b']);
    });
  });

  describe('list (RF-60)', () => {
    it('mais recente primeiro, sem as bases; filtro por tipo; isolamento por organização', async () => {
      await service.importCandidates(robot(), importBody([candidate('c1')]));
      clock.advance(1000);
      await service.saveSettings(user(), { Olinda: 'Rua Fictícia, 1', Paiva: '' });
      clock.advance(1000);
      await service.importQuestionnaires(user(), importQuestionnairesBodySchema.parse({ responses: [roleResponse('supervisor')] }));

      const all = await service.list(user(), { limit: 50 });
      expect(all.items.map((i) => i.kind)).toEqual(['assessment', 'selection', 'run', 'candidate']);
      expect(all.nextCursor).toBeNull();
      expect((await service.list(user(), { kind: 'assessment', limit: 50 })).items).toHaveLength(1);
      expect((await service.list(user(ORG_B), { limit: 50 })).items).toEqual([]);
    });

    it('pagina por cursor sem pular nem repetir; cursor adulterado → 400', async () => {
      await service.importCandidates(robot(), importBody([candidate('c1'), candidate('c2'), candidate('c3')]));
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await service.list(user(), { limit: 2, cursor });
        seen.push(...page.items.map((i) => `${i.kind}:${i.id}`));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);

      for (const bad of ['nao-e-base64', encodeCursor(['2026-12-02T12:00:00.000000Z', 'settings', 'bases']), encodeCursor(['2026-12-02', 'candidate', 'x'])]) {
        const error = await rejection(service.list(user(), { limit: 2, cursor: bad }));
        expect(error.statusCode).toBe(400);
      }
    });

    it('payload ilegível → 500 com log, sem o conteúdo', async () => {
      uow.seed(ORG_A, 'candidate', '00000000-0000-4000-8000-0000000000c1', { name: 'Pessoa com dado quebrado' }, clock());
      const error = await rejection(service.list(user(), { limit: 50 }));
      expect(error.code).toBe('INTERNAL_ERROR');
      expect(logs).toHaveLength(1);
      expect(logs[0]?.msg).toBe('recruitment_payload_unreadable');
      expect(JSON.stringify(logs[0]?.obj)).not.toContain('Pessoa com dado quebrado');
    });
  });

  describe('createCandidate (RF-60)', () => {
    it('cria na etapa "A revisar", com critérios a confirmar; audita sem dados pessoais', async () => {
      const created = await service.createCandidate(user(), createCandidateBodySchema.parse({ name: '  Pessoa Indicada ', email: 'pessoa@exemplo.invalid' }));
      expect(created).toMatchObject({
        kind: 'candidate',
        origin: 'manual',
        externalId: null,
        selection: null,
        name: 'Pessoa Indicada',
        email: 'pessoa@exemplo.invalid',
        stability: null,
        operations: 0,
        education: null,
        sources: [],
        reviewStatus: 'A revisar',
        revision: 1,
        history: [{ action: 'Cadastro manual', actor: 'Analista RH' }],
      });
      expect(uow.state.audit[0]?.entry).toEqual({
        action: 'recruitment.candidate_created',
        entityType: 'recruitment_candidate',
        entityId: created.id,
        after: { origin: 'manual', selection: null, reviewStatus: 'A revisar' },
      });
    });

    it('seleção informada precisa existir na organização (400)', async () => {
      await service.importCandidates(robot(ORG_B), importBody([]));
      const error = await rejection(service.createCandidate(user(), createCandidateBodySchema.parse({ name: 'X', selection: 'selecao-2026-11' })));
      expect(error.statusCode).toBe(400);
      expect(error.details).toEqual({ fields: [{ field: 'body.selection', message: RecruitmentMessages.selectionNotFound }] });
      expect(uow.count(ORG_A)).toBe(0);

      await service.importCandidates(robot(), importBody([]));
      const ok = await service.createCandidate(user(), createCandidateBodySchema.parse({ name: 'X', selection: 'selecao-2026-11' }));
      expect(ok.selection).toBe('selecao-2026-11');
    });
  });

  describe('updateCandidate (RF-60, RN-51, RN-52)', () => {
    let id: string;
    beforeEach(async () => {
      id = (await service.createCandidate(user(), createCandidateBodySchema.parse({ name: 'Pessoa' }))).id;
      uow.state.audit = [];
    });

    it('ordem: 404 (inclusive de outra organização) → 409 revisão → 400 regra', async () => {
      expect((await rejection(service.updateCandidate(user(ORG_B), id, { revision: 1, notes: 'x' }))).statusCode).toBe(404);
      expect((await rejection(service.updateCandidate(user(), id, { revision: 7, reviewStatus: 'Contratado' }))).code).toBe('REVISION_CONFLICT');
      const error = await rejection(service.updateCandidate(user(), id, { revision: 1, reviewStatus: 'Contratado' }));
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe(RecruitmentMessages.decisionNotes);
    });

    it('grava a revisão, incrementa a revision, acumula o histórico e audita só a etapa e indicadores de mudança', async () => {
      clock.advance(5000);
      const saved = await service.updateCandidate(user(), id, updateCandidateBodySchema.parse({
        revision: 1,
        reviewStatus: 'Não avançar',
        notes: 'Sem disponibilidade de horário.',
        distance: { Olinda: 8.5 },
        distanceEvidence: { Olinda: 'Rota consultada em 02/12/2026' },
      }));
      expect(saved).toMatchObject({ revision: 2, reviewStatus: 'Não avançar', distance: { Olinda: 8.5, Paiva: null }, updatedAt: '2026-12-02T12:00:05.000Z' });
      expect(saved.history.at(-1)).toEqual({ at: '2026-12-02T12:00:05.000Z', actor: 'Analista RH', action: 'Revisão humana', status: 'Não avançar', notes: 'Sem disponibilidade de horário.', distance: { Olinda: 8.5, Paiva: null } });
      expect(uow.state.audit[0]?.entry).toEqual({
        action: 'recruitment.candidate_updated',
        entityType: 'recruitment_candidate',
        entityId: id,
        before: { revision: 1, reviewStatus: 'A revisar' },
        after: { revision: 2, reviewStatus: 'Não avançar', notesChanged: true, distanceChanged: true, distanceEvidenceChanged: true },
      });
      expect(JSON.stringify(uow.state.audit)).not.toContain('Sem disponibilidade');
    });

    it('sem mudança efetiva → devolve o atual sem gravar nem auditar', async () => {
      const same = await service.updateCandidate(user(), id, { revision: 1, reviewStatus: 'A revisar', notes: '' });
      expect(same.revision).toBe(1);
      expect(uow.state.audit).toHaveLength(0);
    });

    it('histórico guarda as últimas 100 revisões', async () => {
      let revision = 1;
      for (let i = 0; i < 105; i++) {
        revision = (await service.updateCandidate(user(), id, { revision, notes: `nota ${i}` })).revision;
      }
      const page = await service.list(user(), { kind: 'candidate', limit: 1 });
      const history = (page.items[0] as CandidateDto).history;
      expect(history).toHaveLength(100);
      expect(history.at(-1)?.notes).toBe('nota 104');
    });
  });

  describe('importQuestionnaires (RN-50)', () => {
    it('analisa e grava; reimportação idêntica conta como existente e preserva a revisão', async () => {
      const body = importQuestionnairesBodySchema.parse({ responses: [roleResponse('manutencao'), roleResponse('instalacao'), roleResponse('aux_instalacao')] });
      const first = await service.importQuestionnaires(user(), body);
      expect(first).toMatchObject({ added: 3, existing: 0, total: 3 });
      expect(first.ids.every((id) => /^[0-9a-f]{64}$/.test(id))).toBe(true);
      expect(uow.state.audit[0]?.entry).toMatchObject({ action: 'recruitment.questionnaires_imported', entityType: 'recruitment_assessment', after: { added: 3, existing: 0, total: 3, ids: first.ids } });

      const id = first.ids[0] as string;
      await service.reviewAssessment(user(), id, reviewAssessmentBodySchema.parse({ revision: 1, reviewStatus: 'Revisado', notes: 'Conferido com evidências.' }));
      const again = await service.importQuestionnaires(user(), body);
      expect(again).toMatchObject({ added: 0, existing: 3, total: 3, ids: first.ids });
      const assessment = (await service.list(user(), { kind: 'assessment', limit: 50 })).items.find((i) => i.id === id);
      expect(assessment).toMatchObject({ notes: 'Conferido com evidências.', reviewStatus: 'Revisado', actor: 'Analista RH' });
    });

    it('lote com 1 arquivo inválido não grava nenhum (400 com o número de cada arquivo)', async () => {
      const broken = { ...roleResponse('supervisor', 'Outra pessoa'), respostas: [] };
      const error = await rejection(service.importQuestionnaires(user(), importQuestionnairesBodySchema.parse({ responses: [roleResponse('supervisor'), broken, {}] })));
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe(`Arquivo 2: ${QuestionnaireMessages.answerCount}`);
      expect(error.details).toEqual({
        fields: [
          { field: 'body.responses.1', message: QuestionnaireMessages.answerCount },
          { field: 'body.responses.2', message: QuestionnaireMessages.incompatible },
        ],
      });
      expect(uow.count(ORG_A)).toBe(0);
      expect(uow.state.audit).toHaveLength(0);
    });

    it('arquivo repetido no mesmo lote é gravado uma vez', async () => {
      const result = await service.importQuestionnaires(user(), importQuestionnairesBodySchema.parse({ responses: [roleResponse('supervisor'), roleResponse('supervisor')] }));
      expect(result).toMatchObject({ added: 1, existing: 1, total: 2 });
      expect(result.ids[0]).toBe(result.ids[1]);
    });
  });

  describe('reviewAssessment', () => {
    let id: string;
    beforeEach(async () => {
      id = (await service.importQuestionnaires(user(), importQuestionnairesBodySchema.parse({ responses: [roleResponse('supervisor')] }))).ids[0] as string;
      uow.state.audit = [];
    });

    it('404 → 409 → 400 "Revisado" sem evidências', async () => {
      expect((await rejection(service.reviewAssessment(user(), 'f'.repeat(64), { revision: 1, reviewStatus: 'A revisar', notes: '' }))).statusCode).toBe(404);
      expect((await rejection(service.reviewAssessment(user(ORG_B), id, { revision: 1, reviewStatus: 'A revisar', notes: '' }))).statusCode).toBe(404);
      expect((await rejection(service.reviewAssessment(user(), id, { revision: 2, reviewStatus: 'Revisado', notes: '' }))).code).toBe('REVISION_CONFLICT');
      const error = await rejection(service.reviewAssessment(user(), id, { revision: 1, reviewStatus: 'Revisado', notes: '' }));
      expect(error.message).toBe(RecruitmentMessages.reviewNotes);
      expect(error.details).toEqual({ fields: [{ field: 'body.notes', message: RecruitmentMessages.reviewNotes }] });
    });

    it('grava quem revisou e quando; audita sem o texto', async () => {
      clock.advance(1000);
      const saved = await service.reviewAssessment(user(), id, { revision: 1, reviewStatus: 'Revisado', notes: 'Boa leitura do caso.' });
      expect(saved).toMatchObject({ revision: 2, reviewStatus: 'Revisado', reviewedBy: 'Analista RH', reviewedAt: '2026-12-02T12:00:01.000Z' });
      expect(uow.state.audit[0]?.entry).toEqual({
        action: 'recruitment.assessment_reviewed',
        entityType: 'recruitment_assessment',
        entityId: id,
        before: { revision: 1, reviewStatus: 'A revisar' },
        after: { revision: 2, reviewStatus: 'Revisado', notesChanged: true },
      });
      // Repetir o mesmo conteúdo não grava.
      expect((await service.reviewAssessment(user(), id, { revision: 2, reviewStatus: 'Revisado', notes: 'Boa leitura do caso.' })).revision).toBe(2);
      expect(uow.state.audit).toHaveLength(1);
    });
  });

  describe('settings', () => {
    it('padrão vazio; cria sem revision; recria → 409; atualiza com a revision atual; audita a mudança', async () => {
      expect(await service.getSettings(user())).toEqual({ Olinda: '', Paiva: '', radiusKm: 10, revision: null, updatedAt: null });

      const created = await service.saveSettings(user(), { Olinda: 'Rua Fictícia, 57, Olinda/PE', Paiva: '' });
      expect(created).toEqual({ Olinda: 'Rua Fictícia, 57, Olinda/PE', Paiva: '', radiusKm: 10, revision: 1, updatedAt: '2026-12-02T12:00:00.000Z' });
      expect((await rejection(service.saveSettings(user(), { Olinda: 'Outra', Paiva: '' }))).code).toBe('REVISION_CONFLICT');
      expect((await rejection(service.saveSettings(user(), { revision: 3, Olinda: 'Outra', Paiva: '' }))).code).toBe('REVISION_CONFLICT');
      expect((await rejection(service.saveSettings(user(ORG_B), { revision: 1, Olinda: 'Outra', Paiva: '' }))).code).toBe('REVISION_CONFLICT');

      const updated = await service.saveSettings(user(), { revision: 1, Olinda: 'Rua Fictícia, 57, Olinda/PE', Paiva: 'Avenida Fictícia, 100' });
      expect(updated.revision).toBe(2);
      expect(await service.getSettings(user())).toMatchObject({ Paiva: 'Avenida Fictícia, 100', revision: 2 });
      expect(await service.getSettings(user(ORG_B))).toMatchObject({ revision: null });
      expect(uow.state.audit.map((a) => a.entry.action)).toEqual(['recruitment.settings_updated', 'recruitment.settings_updated']);
      expect(uow.state.audit[1]?.entry).toMatchObject({ before: { Paiva: '', revision: 1 }, after: { Paiva: 'Avenida Fictícia, 100', revision: 2 } });

      // Sem mudança: não grava nem audita.
      expect((await service.saveSettings(user(), { revision: 2, Olinda: 'Rua Fictícia, 57, Olinda/PE', Paiva: 'Avenida Fictícia, 100' })).revision).toBe(2);
      expect(uow.state.audit).toHaveLength(2);
    });
  });

  it('questionnaires lista o catálogo', () => {
    expect(service.questionnaires().items).toHaveLength(7);
  });

  describe('triagem (RF-62 a RF-64, RN-54)', () => {
    const SEL = 'selecao-2026-11';
    const idOf = (externalId: string, selection = SEL, org = ORG_A) => importedCandidateId(org, selection, externalId);
    const triage = (query: Record<string, unknown> = {}, org = ORG_A) => service.triage(user(org), triageQuerySchema.parse(query));
    const names = async (query: Record<string, unknown> = {}) => (await triage(query)).items.map((c) => c.name);

    async function measure(externalId: string, km: number) {
      const id = idOf(externalId);
      await service.updateCandidate(user(), id, updateCandidateBodySchema.parse({ revision: 1, distance: { Olinda: km }, distanceEvidence: { Olinda: 'Rota fictícia, 01/12/2026' } }));
    }

    beforeEach(async () => {
      // Pontuação: a 85, b 30, c e e 80 (empate, vale o nome), d 100.
      await service.importCandidates(
        robot(),
        importBody([
          candidate('a', { name: 'Ana', stability: 1, operations: 3, education: null }),
          candidate('b', { name: 'Bruno', stability: 0, operations: 1, education: 2 }),
          candidate('c', { name: 'Carla', stability: 1, operations: 2, education: 1 }),
          candidate('d', { name: 'Davi', stability: 1, operations: 3, education: 2 }),
          candidate('e', { name: 'Caio', stability: 1, operations: 2, education: 1 }),
        ]),
      );
      await measure('a', 4);
      await measure('b', 10);
      await measure('d', 25);
      // Outra seleção e outra organização não entram.
      await service.importCandidates(robot(), importBody([candidate('x', { name: 'Xavier' })], { id: 'outra-selecao' }));
      await service.importCandidates(robot(ORG_B), importBody([candidate('a', { name: 'Ana de B' })]));
    });

    it('ordena por grupo de distância, pontuação e nome, com a pontuação e o grupo na resposta', async () => {
      const page = await triage({ selection: SEL });
      expect(page.items.map((c) => [c.name, c.distanceGroup, c.score])).toEqual([
        ['Ana', 0, 85],
        ['Bruno', 0, 30],
        ['Caio', 1, 80],
        ['Carla', 1, 80],
        ['Davi', 2, 100],
      ]);
      expect(page.nextCursor).toBeNull();
      // A base muda o grupo: ninguém tem distância até Paiva.
      expect(await names({ selection: SEL, base: 'Paiva' })).toEqual(['Davi', 'Ana', 'Caio', 'Carla', 'Bruno']);
      // Sem seleção: todas as seleções da organização, nunca a outra organização.
      expect(await names()).toEqual(['Ana', 'Bruno', 'Xavier', 'Caio', 'Carla', 'Davi']);
    });

    it('filtra por critério e etapa', async () => {
      expect(await names({ selection: SEL, criterion: 'near' })).toEqual(['Ana', 'Bruno']);
      expect(await names({ selection: SEL, criterion: 'pending' })).toEqual(['Caio', 'Carla']);
      expect(await names({ selection: SEL, criterion: 'far' })).toEqual(['Davi']);
      expect(await names({ selection: SEL, criterion: 'stable' })).toEqual(['Ana', 'Caio', 'Carla', 'Davi']);
      await service.updateCandidate(user(), idOf('c'), updateCandidateBodySchema.parse({ revision: 1, reviewStatus: 'Entrevistar' }));
      expect(await names({ selection: SEL, reviewStatus: 'Entrevistar' })).toEqual(['Carla']);
      expect(await names({ selection: 'selecao-inexistente' })).toEqual([]);
    });

    it('pagina por posição, sem repetir nem pular, e recusa cursor adulterado', async () => {
      const first = await triage({ selection: SEL, limit: 2 });
      const second = await triage({ selection: SEL, limit: 2, cursor: first.nextCursor });
      const third = await triage({ selection: SEL, limit: 2, cursor: second.nextCursor });
      expect([...first.items, ...second.items, ...third.items].map((c) => c.name)).toEqual(['Ana', 'Bruno', 'Caio', 'Carla', 'Davi']);
      expect(third.nextCursor).toBeNull();
      // O cursor não carrega nada do candidato.
      expect(Buffer.from(first.nextCursor as string, 'base64url').toString('utf8')).toBe('["p","2"]');

      for (const values of [['p', '0'], ['x', '2'], ['p', 'abc'], ['p', '99999999'], ['p']]) {
        const error = await rejection(triage({ cursor: encodeCursor(values) }));
        expect(error.statusCode, values.join(',')).toBe(400);
      }
    });

    it('resumo: contadores da seleção, com as distâncias pendentes até a base', async () => {
      const summary = (query: Record<string, unknown>) => service.triageSummary(user(), triageSummaryQuerySchema.parse(query));
      expect(await summary({ selection: SEL })).toEqual({ total: 5, stable: 4, directOperations: 2, distancePending: 2 });
      expect(await summary({ selection: SEL, base: 'Paiva' })).toMatchObject({ distancePending: 5 });
      expect(await summary({})).toMatchObject({ total: 6 });
      expect(await service.triageSummary(user(ORG_B), triageSummaryQuerySchema.parse({}))).toMatchObject({ total: 1 });
    });

    it('consulta um candidato com a base pedida; de outra organização é 404', async () => {
      expect(await service.getCandidate(user(), idOf('a'), 'Olinda')).toMatchObject({ name: 'Ana', score: 85, distanceGroup: 0 });
      expect(await service.getCandidate(user(), idOf('a'), 'Paiva')).toMatchObject({ distanceGroup: 1 });
      expect((await rejection(service.getCandidate(user(), idOf('a', SEL, ORG_B), 'Olinda'))).statusCode).toBe(404);
    });

    it('CSV: as colunas da versão Sites, na ordem da triagem; a exportação é auditada sem dado pessoal', async () => {
      const csv = await service.exportTriage(user(), exportQuerySchema.parse({ selection: SEL, criterion: 'near' }));
      expect(csv.filename).toBe('zartic-recrutamento-olinda.csv');
      const lines = csv.content.replace(/^\uFEFF/, '').split('\r\n');
      expect(lines).toEqual([
        '"Nome";"Local";"Base";"Pontuação";"24 meses";"Formação";"Distância km";"Etapa";"Resumo"',
        '"Ana";"Bairro Fictício";"Olinda";"85";"24+ meses declarados";"Formação a confirmar";"4";"A revisar";"Resumo fictício da análise."',
        '"Bruno";"Bairro Fictício";"Olinda";"30";"Sem vínculo de 24 meses";"Superior concluído";"10";"A revisar";"Resumo fictício da análise."',
      ]);
      const audit = uow.state.audit.at(-1);
      expect(audit?.entry).toEqual({
        action: 'recruitment.candidates_exported',
        entityType: 'recruitment_candidate',
        after: { rows: 2, base: 'Olinda', criterion: 'near', selection: SEL },
      });
      expect(JSON.stringify(audit)).not.toMatch(/Bruno|Fictício|exemplo\.invalid/);
    });

    it(`CSV acima de ${EXPORT_MAX_ROWS} linhas: 422, sem auditar`, async () => {
      const [row] = await uow.repo.triage(ORG_A, { base: 'Olinda', id: idOf('a') }, { offset: 0, take: 1 });
      for (let i = 0; i <= EXPORT_MAX_ROWS; i += 1) uow.seed(ORG_A, 'candidate', `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, row?.payload, clock());
      const audits = uow.state.audit.length;
      const error = await rejection(service.exportTriage(user(), exportQuerySchema.parse({})));
      expect(error).toMatchObject({ statusCode: 422, message: RecruitmentMessages.exportTooLarge });
      expect(uow.state.audit).toHaveLength(audits);
    });

    it('avaliações por vaga: filtro e ordem vaga → nota → nome; 404 de outra organização', async () => {
      const [first, second] = Object.keys(roles) as [string, string];
      const imported = await service.importQuestionnaires(
        user(),
        importQuestionnairesBodySchema.parse({ responses: [roleResponse(second, 'Zélia'), roleResponse(first, 'Mateus'), roleResponse(first, 'Lia')] }),
      );
      const list = (query: Record<string, unknown>) => service.listAssessments(user(), assessmentsQuerySchema.parse(query));
      const sorted = [first, second].sort();
      const all = await list({});
      expect(all.items.map((a) => a.role)).toEqual(sorted[0] === first ? [first, first, second] : [second, first, first]);
      expect((await list({ role: first })).items.map((a) => a.name)).toEqual(['Lia', 'Mateus']);
      const paged = await list({ role: first, limit: 1 });
      expect(paged.items.map((a) => a.name)).toEqual(['Lia']);
      expect((await list({ role: first, limit: 1, cursor: paged.nextCursor })).items.map((a) => a.name)).toEqual(['Mateus']);

      const id = imported.ids[0] as string;
      expect(await service.getAssessment(user(), id)).toMatchObject({ id, name: 'Zélia' });
      expect((await rejection(service.getAssessment(user(ORG_B), id))).statusCode).toBe(404);
    });
  });
});

describe('schemas de entrada', () => {
  const issues = (schema: { safeParse(v: unknown): { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } } }, input: unknown) => {
    const parsed = schema.safeParse(input);
    return parsed.success ? [] : (parsed.error?.issues ?? []).map((i) => `${i.path.join('.')}: ${i.message}`);
  };
  const validImport = { selection: { id: 'sel-1', title: 'Seleção', since: '2026-11-01' }, candidates: [candidate('c1')] };

  it('importação do robô: mensagens da versão Sites', () => {
    expect(issues(importCandidatesBodySchema, validImport)).toEqual([]);
    expect(issues(importCandidatesBodySchema, { ...validImport, candidates: Array.from({ length: 251 }, (_, i) => candidate(`c${i}`)) })).toEqual([`candidates: ${RecruitmentMessages.importCount}`]);
    expect(issues(importCandidatesBodySchema, { candidates: [] })).toEqual([`selection: ${RecruitmentMessages.selectionRequired}`]);
    expect(issues(importCandidatesBodySchema, { ...validImport, selection: { id: 'sel-1', title: 'Seleção', since: 'ontem' } })).toEqual([`selection.since: ${RecruitmentMessages.selectionFields}`]);
    expect(issues(importCandidatesBodySchema, { ...validImport, candidates: [candidate('c1', { sources: [{ url: 'javascript:alert(1)' }] })] })).toEqual([
      `candidates.0.sources.0.url: ${RecruitmentMessages.invalidSource}`,
    ]);
    expect(issues(importCandidatesBodySchema, { ...validImport, candidates: [candidate('c1', { operations: 4, stability: 2 })] })).toEqual([
      `candidates.0.stability: ${RecruitmentMessages.invalidCriteria}`,
      `candidates.0.operations: ${RecruitmentMessages.invalidCriteria}`,
    ]);
    expect(issues(importCandidatesBodySchema, { ...validImport, candidates: [candidate('c 1')] })).toEqual([`candidates.0.id: ${RecruitmentMessages.invalidCandidate}`]);
    expect(issues(importCandidatesBodySchema, { ...validImport, candidates: [candidate('c1', { sources: [] })] })).toEqual([`candidates.0.sources: ${RecruitmentMessages.invalidCandidate}`]);
    expect(issues(importCandidatesBodySchema, { ...validImport, candidates: [candidate('c1', { summary: 'x'.repeat(10001) })] })).toHaveLength(1);
    expect(issues(importCandidatesBodySchema, { ...validImport, extra: true })).toHaveLength(1);
    expect(issues(importCandidatesBodySchema, { ...validImport, selection: { ...validImport.selection, id: 'pessoa@exemplo' } })).toHaveLength(1);
  });

  it('questionários: 1 a 20 arquivos', () => {
    expect(issues(importQuestionnairesBodySchema, { responses: [] })).toEqual([`responses: ${RecruitmentMessages.questionnaireCount}`]);
    expect(issues(importQuestionnairesBodySchema, { responses: Array.from({ length: 21 }, () => ({})) })).toEqual([`responses: ${RecruitmentMessages.questionnaireCount}`]);
    expect(issues(importQuestionnairesBodySchema, {})).toEqual([`responses: ${RecruitmentMessages.questionnaireCount}`]);
  });

  it('revisão do candidato: ao menos um campo, distância de 0 a 20000, etapa da lista', () => {
    expect(issues(updateCandidateBodySchema, { revision: 1 })).toEqual([`: ${RecruitmentMessages.emptyUpdate}`]);
    expect(issues(updateCandidateBodySchema, { revision: 1, distance: { Olinda: -1 } })).toEqual([`distance.Olinda: ${RecruitmentMessages.invalidDistance}`]);
    expect(issues(updateCandidateBodySchema, { revision: 1, distance: { Olinda: 20001 } })).toEqual([`distance.Olinda: ${RecruitmentMessages.invalidDistance}`]);
    expect(issues(updateCandidateBodySchema, { revision: 1, reviewStatus: 'Aprovado' })).toEqual([`reviewStatus: ${RecruitmentMessages.invalidStatus}`]);
    expect(issues(updateCandidateBodySchema, { reviewStatus: 'Entrevistar' })).toEqual(['revision: Revisão obrigatória.']);
    expect(issues(updateCandidateBodySchema, { revision: 1, notes: 'x'.repeat(5001) })).toHaveLength(1);
  });

  it('cadastro manual: nome obrigatório e e-mail válido', () => {
    expect(issues(createCandidateBodySchema, {})).toEqual(['name: Informe o nome do candidato.']);
    expect(issues(createCandidateBodySchema, { name: 'X', email: 'sem-arroba' })).toEqual(['email: Informe um e-mail válido.']);
    expect(issues(createCandidateBodySchema, { name: 'X', email: '' })).toEqual([]);
  });
});
