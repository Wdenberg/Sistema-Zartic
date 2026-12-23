import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { AppError, Errors } from '../../shared/errors.js';
import { decodeCursor, encodeCursor, toPage, type Page } from '../../shared/pagination.js';
import type { ServicePrincipal, UserPrincipal } from '../access/principal.js';
import { analyzeQuestionnaire, questionnaireId, type QuestionnaireAnalysis, type QuestionnaireCatalog, type QuestionnaireSummary } from './questionnaires.js';
import { triageCsv, triageCsvFilename } from './recruitment.csv.js';
import type { NewRecruitmentItem, RecruitmentItemRecord, RecruitmentUnitOfWork, TriageRecord } from './recruitment.repository.js';
import { applyCandidateReview, changedReviewFields, importedCandidateId } from './recruitment.rules.js';
import {
  assessmentPayloadSchema,
  candidatePayloadSchema,
  EXPORT_MAX_ROWS,
  LIMITS,
  listedKinds,
  RADIUS_KM,
  RecruitmentMessages,
  runPayloadSchema,
  selectionPayloadSchema,
  settingsPayloadSchema,
  type AssessmentDto,
  type AssessmentPayload,
  type AssessmentsQuery,
  type Base,
  type CandidateDto,
  type CandidatePayload,
  type CreateCandidateInput,
  type ExportQuery,
  type ImportCandidatesInput,
  type ImportCandidatesResult,
  type ImportQuestionnairesInput,
  type ImportQuestionnairesResult,
  type ListedKind,
  type ListRecruitmentQuery,
  type RecruitmentItemDto,
  type RecruitmentKind,
  type ReviewAssessmentInput,
  type RunPayload,
  type SaveSettingsInput,
  type SelectionPayload,
  type SettingsDto,
  type SettingsPayload,
  type TriageCandidateDto,
  type TriageQuery,
  type TriageSummaryDto,
  type TriageSummaryQuery,
  type UpdateCandidateInput,
} from './recruitment.schemas.js';

type Logger = { error: (obj: object, msg: string) => void };

/** `updated_at` com microssegundos, como o repositório gera para o cursor. */
const CURSOR_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const INVALID_CURSOR = 'Cursor de paginação inválido. Recomece a listagem.';
/** Id fixo do registro de bases (`kind = settings`), como na versão Sites. */
const SETTINGS_ID = 'bases';
const DEFAULT_IMPORT_SOURCE = 'Importação assistida';
const MAX_REPORTED_DUPLICATES = 50;
/** Teto da posição no cursor da triagem e das avaliações: nenhuma organização chega perto; acima disso é adulteração. */
const MAX_POSITION = 1_000_000;

const payloadSchemas = {
  candidate: candidatePayloadSchema,
  assessment: assessmentPayloadSchema,
  selection: selectionPayloadSchema,
  run: runPayloadSchema,
  settings: settingsPayloadSchema,
} satisfies Record<RecruitmentKind, z.ZodType>;
type PayloadOf<K extends RecruitmentKind> = z.output<(typeof payloadSchemas)[K]>;

const itemMeta = (row: Pick<RecruitmentItemRecord, 'revision' | 'createdAt' | 'updatedAt'>) => ({
  revision: row.revision,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** Ids externos repetidos no lote (cada um uma vez, na ordem em que aparecem). */
export function findDuplicateExternalIds(items: readonly { id: string }[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of items) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return [...duplicates];
}

/** Casos de uso do recrutamento (docs/spec/recrutamento.md, RF-60/61, RN-50–53). */
export class RecruitmentService {
  constructor(
    private readonly uow: RecruitmentUnitOfWork,
    private readonly catalog: QuestionnaireCatalog,
    private readonly log: Logger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Questionários por vaga (links das provas estáticas do front). */
  questionnaires(): { items: QuestionnaireSummary[] } {
    return { items: this.catalog.summaries.map((s) => ({ ...s })) };
  }

  /** RF-60: candidatos, avaliações, seleções e histórico de importações, do mais recente para o mais antigo. */
  async list(actor: UserPrincipal, query: ListRecruitmentQuery): Promise<Page<RecruitmentItemDto>> {
    let before: { at: string; kind: string; id: string } | undefined;
    if (query.cursor) {
      const [at, kind, id] = decodeCursor(query.cursor, 3) as [string, string, string];
      if (!CURSOR_AT.test(at) || !listedKinds.includes(kind as ListedKind) || !id || id.length > 120) {
        throw Errors.validation(INVALID_CURSOR, { fields: [{ field: 'querystring.cursor', message: 'Cursor inválido.' }] });
      }
      before = { at, kind, id };
    }
    const rows = await this.uow.repo.list(actor.organizationId, { kinds: query.kind ? [query.kind] : listedKinds, take: query.limit + 1, before });
    const page = toPage(rows, query.limit, (r) => [r.cursorAt, r.kind, r.id]);
    return { items: page.items.map((r) => this.toItemDto(r)), nextCursor: page.nextCursor };
  }

  /** RF-62 e RF-65 (com `q`): triagem na ordem da RN-54, com os filtros da tela. O cursor guarda só a posição (nada do candidato na URL). */
  async triage(actor: UserPrincipal, query: TriageQuery & { q?: string }): Promise<Page<TriageCandidateDto>> {
    const offset = this.decodePosition(query.cursor);
    const rows = await this.uow.repo.triage(
      actor.organizationId,
      { q: query.q, base: query.base, selection: query.selection, reviewStatus: query.reviewStatus, criterion: query.criterion },
      { offset, take: query.limit + 1 },
    );
    return this.positionPage(rows, query.limit, offset, (row) => this.toTriageDto(row));
  }

  /** RF-63: contadores dos candidatos da seleção (ou de todas). Etapa e critério não mudam os números (versão Sites). */
  async triageSummary(actor: UserPrincipal, query: TriageSummaryQuery): Promise<TriageSummaryDto> {
    return this.uow.repo.triageCounts(actor.organizationId, { base: query.base, selection: query.selection });
  }

  /** Um candidato, com a pontuação e o grupo de distância até a base pedida. */
  async getCandidate(actor: UserPrincipal, id: string, base: Base): Promise<TriageCandidateDto> {
    const [row] = await this.uow.repo.triage(actor.organizationId, { base, id }, { offset: 0, take: 1 });
    if (!row) throw Errors.notFound(RecruitmentMessages.candidateNotFound);
    return this.toTriageDto(row);
  }

  /**
   * RF-63: CSV da triagem, na mesma ordem e com os mesmos filtros, até `EXPORT_MAX_ROWS` linhas (acima, 422).
   * A exportação de dados de candidatos é auditada, só com os filtros e o número de linhas (RNF-11).
   */
  async exportTriage(actor: UserPrincipal, query: ExportQuery): Promise<{ filename: string; content: string }> {
    return this.uow.run(async ({ repo, audit }) => {
      const rows = await repo.triage(
        actor.organizationId,
        { base: query.base, selection: query.selection, reviewStatus: query.reviewStatus, criterion: query.criterion },
        { offset: 0, take: EXPORT_MAX_ROWS + 1 },
      );
      if (rows.length > EXPORT_MAX_ROWS) throw Errors.unprocessable(RecruitmentMessages.exportTooLarge);
      const candidates = rows.map((row) => this.toTriageDto(row));
      await audit(actor, {
        action: 'recruitment.candidates_exported',
        entityType: 'recruitment_candidate',
        after: {
          rows: candidates.length,
          base: query.base,
          criterion: query.criterion,
          ...(query.selection ? { selection: query.selection } : {}),
          ...(query.reviewStatus ? { reviewStatus: query.reviewStatus } : {}),
        },
      });
      return { filename: triageCsvFilename(query.base), content: triageCsv(query.base, candidates) };
    });
  }

  /** RF-64: avaliações por vaga, em ordem vaga → nota ↓ → nome. */
  async listAssessments(actor: UserPrincipal, query: AssessmentsQuery): Promise<Page<AssessmentDto>> {
    const offset = this.decodePosition(query.cursor);
    const rows = await this.uow.repo.assessments(actor.organizationId, { role: query.role }, { offset, take: query.limit + 1 });
    return this.positionPage(rows, query.limit, offset, (row) => ({ kind: 'assessment' as const, id: row.id, ...this.readPayload('assessment', row), ...itemMeta(row) }));
  }

  /** Uma avaliação (a janela e o "Recarregar" do 409). */
  async getAssessment(actor: UserPrincipal, id: string): Promise<AssessmentDto> {
    const row = await this.uow.repo.find(actor.organizationId, 'assessment', id);
    if (!row) throw Errors.notFound(RecruitmentMessages.assessmentNotFound);
    return { kind: 'assessment', id, ...this.readPayload('assessment', row), ...itemMeta(row) };
  }

  /** RF-60: cadastro manual de um candidato, na etapa "A revisar". */
  async createCandidate(actor: UserPrincipal, input: CreateCandidateInput): Promise<CandidateDto> {
    const org = actor.organizationId;
    const now = this.clock();
    const id = randomUUID();
    const payload: CandidatePayload = {
      origin: 'manual',
      externalId: null,
      selection: input.selection ?? null,
      name: input.name,
      email: input.email ?? '',
      location: input.location ?? '',
      summary: input.summary ?? '',
      stability: input.stability ?? null,
      operations: input.operations ?? 0,
      education: input.education ?? null,
      sources: [],
      text: input.text ?? '',
      preference: input.preference ?? '',
      reviewStatus: 'A revisar',
      notes: '',
      distance: { Olinda: null, Paiva: null },
      distanceEvidence: { Olinda: '', Paiva: '' },
      history: [{ at: now.toISOString(), actor: actor.name, action: 'Cadastro manual' }],
    };
    const row = await this.uow.run(async ({ repo, audit }) => {
      if (payload.selection && !(await repo.find(org, 'selection', payload.selection))) {
        throw Errors.validation(RecruitmentMessages.selectionNotFound, { fields: [{ field: 'body.selection', message: RecruitmentMessages.selectionNotFound }] });
      }
      const [inserted] = await repo.insertIfAbsent(org, [{ kind: 'candidate', id, payload }], now);
      if (!inserted) throw Errors.conflict();
      // RNF-11: sem nome, e-mail ou texto do candidato na auditoria.
      await audit(actor, {
        action: 'recruitment.candidate_created',
        entityType: 'recruitment_candidate',
        entityId: id,
        after: { origin: 'manual', selection: payload.selection, reviewStatus: payload.reviewStatus },
      });
      return inserted;
    });
    return { kind: 'candidate', id, ...payload, ...itemMeta(row) };
  }

  /** RF-60: revisão humana do candidato (etapa, observações, distâncias), com `revision` (RN-51, RN-52). */
  async updateCandidate(actor: UserPrincipal, id: string, input: UpdateCandidateInput): Promise<CandidateDto> {
    const org = actor.organizationId;
    const now = this.clock();
    return this.uow.run(async ({ repo, audit }) => {
      const row = await repo.find(org, 'candidate', id);
      if (!row) throw Errors.notFound(RecruitmentMessages.candidateNotFound);
      if (row.revision !== input.revision) throw Errors.revision();
      const current = this.readPayload('candidate', row);
      const review = applyCandidateReview(current, input);
      const changes = changedReviewFields(current, review);
      if (!changes.any) return { kind: 'candidate' as const, id, ...current, ...itemMeta(row) };

      const history = [
        ...current.history,
        { at: now.toISOString(), actor: actor.name, action: 'Revisão humana', status: review.reviewStatus, notes: review.notes, distance: review.distance },
      ].slice(-LIMITS.history);
      const payload: CandidatePayload = { ...current, ...review, history };
      const saved = await repo.update(org, 'candidate', id, input.revision, payload, now);
      if (!saved) throw Errors.revision();
      // RNF-11: observações, distâncias e evidências só como indicação de mudança.
      await audit(actor, {
        action: 'recruitment.candidate_updated',
        entityType: 'recruitment_candidate',
        entityId: id,
        before: { revision: row.revision, ...(changes.statusChanged ? { reviewStatus: current.reviewStatus } : {}) },
        after: {
          revision: saved.revision,
          ...(changes.statusChanged ? { reviewStatus: review.reviewStatus } : {}),
          ...(changes.notesChanged ? { notesChanged: true } : {}),
          ...(changes.distanceChanged ? { distanceChanged: true } : {}),
          ...(changes.distanceEvidenceChanged ? { distanceEvidenceChanged: true } : {}),
        },
      });
      return { kind: 'candidate' as const, id, ...payload, ...itemMeta(saved) };
    });
  }

  /**
   * RN-50: analisa todos os arquivos antes de gravar qualquer um. Um arquivo inválido recusa o lote (400, com o
   * número de cada arquivo em `details.fields`). Reimportação idêntica não duplica e preserva a revisão já feita.
   */
  async importQuestionnaires(actor: UserPrincipal, input: ImportQuestionnairesInput): Promise<ImportQuestionnairesResult> {
    const analyses: QuestionnaireAnalysis[] = [];
    const failures: { field: string; message: string; index: number }[] = [];
    input.responses.forEach((response, index) => {
      try {
        analyses.push(analyzeQuestionnaire(this.catalog, response));
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        failures.push({ field: `body.responses.${index}`, message: error.message, index });
      }
    });
    const first = failures[0];
    if (first) {
      throw Errors.validation(`Arquivo ${first.index + 1}: ${first.message}`, { fields: failures.map(({ field, message }) => ({ field, message })) });
    }

    const now = this.clock();
    const importedAt = now.toISOString();
    const ids = analyses.map((a) => questionnaireId(a));
    // Arquivo repetido no mesmo lote vale uma vez (o primeiro); os demais contam como existentes.
    const unique = new Map<string, NewRecruitmentItem>();
    analyses.forEach((a, i) => {
      const id = ids[i] as string;
      if (!unique.has(id)) unique.set(id, { kind: 'assessment', id, payload: { ...a, importedAt, actor: actor.name, reviewedBy: null, reviewedAt: null } });
    });

    return this.uow.run(async ({ repo, audit }) => {
      const inserted = await repo.insertIfAbsent(actor.organizationId, [...unique.values()], now);
      const result = { added: inserted.length, existing: ids.length - inserted.length, total: ids.length, ids };
      await audit(actor, {
        action: 'recruitment.questionnaires_imported',
        entityType: 'recruitment_assessment',
        after: { added: result.added, existing: result.existing, total: result.total, ids: inserted.map((r) => r.id) },
      });
      return result;
    });
  }

  /** RF-60: revisão da avaliação. "Revisado" exige as evidências em `notes` (RN-52). */
  async reviewAssessment(actor: UserPrincipal, id: string, input: ReviewAssessmentInput): Promise<AssessmentDto> {
    const org = actor.organizationId;
    const now = this.clock();
    return this.uow.run(async ({ repo, audit }) => {
      const row = await repo.find(org, 'assessment', id);
      if (!row) throw Errors.notFound(RecruitmentMessages.assessmentNotFound);
      if (row.revision !== input.revision) throw Errors.revision();
      if (input.reviewStatus === 'Revisado' && !input.notes) {
        throw Errors.validation(RecruitmentMessages.reviewNotes, { fields: [{ field: 'body.notes', message: RecruitmentMessages.reviewNotes }] });
      }
      const current = this.readPayload('assessment', row);
      if (current.reviewStatus === input.reviewStatus && current.notes === input.notes) return { kind: 'assessment' as const, id, ...current, ...itemMeta(row) };

      const payload: AssessmentPayload = { ...current, reviewStatus: input.reviewStatus, notes: input.notes, reviewedBy: actor.name, reviewedAt: now.toISOString() };
      const saved = await repo.update(org, 'assessment', id, input.revision, payload, now);
      if (!saved) throw Errors.revision();
      await audit(actor, {
        action: 'recruitment.assessment_reviewed',
        entityType: 'recruitment_assessment',
        entityId: id,
        before: { revision: row.revision, reviewStatus: current.reviewStatus },
        after: { revision: saved.revision, reviewStatus: payload.reviewStatus, ...(current.notes !== payload.notes ? { notesChanged: true } : {}) },
      });
      return { kind: 'assessment' as const, id, ...payload, ...itemMeta(saved) };
    });
  }

  /** Endereços das bases da vaga. Antes do primeiro `PUT`, vêm vazios e com `revision = null`. */
  async getSettings(actor: UserPrincipal): Promise<SettingsDto> {
    const row = await this.uow.repo.find(actor.organizationId, 'settings', SETTINGS_ID);
    if (!row) return { Olinda: '', Paiva: '', radiusKm: RADIUS_KM, revision: null, updatedAt: null };
    return this.toSettingsDto(row, this.readPayload('settings', row));
  }

  /** Sem `revision` cria (já existe → 409); com `revision` atualiza só se for a atual (RN-51). */
  async saveSettings(actor: UserPrincipal, input: SaveSettingsInput): Promise<SettingsDto> {
    const org = actor.organizationId;
    const now = this.clock();
    const payload: SettingsPayload = { Olinda: input.Olinda, Paiva: input.Paiva };
    return this.uow.run(async ({ repo, audit }) => {
      const row = await repo.find(org, 'settings', SETTINGS_ID);
      if (input.revision === undefined) {
        if (row) throw Errors.revision();
        const [inserted] = await repo.insertIfAbsent(org, [{ kind: 'settings', id: SETTINGS_ID, payload }], now);
        if (!inserted) throw Errors.revision();
        await audit(actor, { action: 'recruitment.settings_updated', entityType: 'recruitment_settings', entityId: SETTINGS_ID, before: null, after: { ...payload, revision: inserted.revision } });
        return this.toSettingsDto(inserted, payload);
      }
      if (!row || row.revision !== input.revision) throw Errors.revision();
      const current = this.readPayload('settings', row);
      if (current.Olinda === payload.Olinda && current.Paiva === payload.Paiva) return this.toSettingsDto(row, current);
      const saved = await repo.update(org, 'settings', SETTINGS_ID, input.revision, payload, now);
      if (!saved) throw Errors.revision();
      // Endereços das unidades da empresa: não são dados pessoais.
      await audit(actor, {
        action: 'recruitment.settings_updated',
        entityType: 'recruitment_settings',
        entityId: SETTINGS_ID,
        before: { ...current, revision: row.revision },
        after: { ...payload, revision: saved.revision },
      });
      return this.toSettingsDto(saved, payload);
    });
  }

  /**
   * RF-61: importação pelo robô (conta de serviço com `recruitment:import`). O lote é validado inteiro antes de gravar.
   * Idempotente por (seleção, id externo): candidato já importado fica como está, com a revisão humana (RN-53).
   */
  async importCandidates(actor: ServicePrincipal, input: ImportCandidatesInput): Promise<ImportCandidatesResult> {
    const duplicates = findDuplicateExternalIds(input.candidates);
    if (duplicates.length) {
      throw Errors.validation(RecruitmentMessages.duplicates, { duplicates: duplicates.slice(0, MAX_REPORTED_DUPLICATES), duplicateCount: duplicates.length });
    }

    const org = actor.organizationId;
    const now = this.clock();
    const at = now.toISOString();
    const selection = input.selection;
    const selectionPayload: SelectionPayload = {
      title: selection.title,
      since: selection.since,
      periodLabel: selection.periodLabel ?? '',
      messageCount: selection.messageCount ?? null,
      notes: selection.notes ?? '',
    };
    const candidates: NewRecruitmentItem[] = input.candidates.map((c) => {
      const payload: CandidatePayload = {
        origin: 'import',
        externalId: c.id,
        selection: selection.id,
        name: c.name,
        email: c.email ?? '',
        location: c.location ?? '',
        summary: c.summary,
        stability: c.stability,
        operations: c.operations,
        education: c.education,
        sources: c.sources,
        text: c.text ?? '',
        preference: c.preference ?? '',
        reviewStatus: 'A revisar',
        notes: '',
        distance: { Olinda: null, Paiva: null },
        distanceEvidence: { Olinda: '', Paiva: '' },
        history: [{ at, actor: actor.name, action: 'Análise importada' }],
      };
      return { kind: 'candidate', id: importedCandidateId(org, selection.id, c.id), payload };
    });
    const source = input.source || DEFAULT_IMPORT_SOURCE;

    return this.uow.run(async ({ repo, audit }) => {
      // A seleção guarda os dados da primeira importação (como na versão Sites).
      const [selectionRow] = await repo.insertIfAbsent(org, [{ kind: 'selection', id: selection.id, payload: selectionPayload }], now);
      const inserted = await repo.insertIfAbsent(org, candidates, now);
      const added = inserted.length;
      const existing = candidates.length - added;
      const runId = randomUUID();
      const run: RunPayload = { selection: selection.id, added, existing, actor: actor.name, at, source };
      await repo.insertIfAbsent(org, [{ kind: 'run', id: runId, payload: run }], now);
      await audit(actor, {
        action: 'recruitment.candidates_imported',
        entityType: 'recruitment_selection',
        entityId: selection.id,
        after: { selectionCreated: Boolean(selectionRow), added, existing, total: candidates.length, runId, source },
      });
      return { selection: selection.id, selectionCreated: Boolean(selectionRow), added, existing, total: candidates.length, runId };
    });
  }

  // ───────────────────────────── leitura dos payloads ─────────────────────────────

  private toItemDto(row: RecruitmentItemRecord): RecruitmentItemDto {
    const meta = itemMeta(row);
    switch (row.kind) {
      case 'candidate':
        return { kind: 'candidate', id: row.id, ...this.readPayload('candidate', row), ...meta };
      case 'assessment':
        return { kind: 'assessment', id: row.id, ...this.readPayload('assessment', row), ...meta };
      case 'selection':
        return { kind: 'selection', id: row.id, ...this.readPayload('selection', row), ...meta };
      case 'run':
        return { kind: 'run', id: row.id, ...this.readPayload('run', row), ...meta };
      default:
        // `settings` não é listado (o filtro do repositório não o inclui).
        this.log.error({ kind: row.kind, id: row.id }, 'recruitment_unexpected_kind');
        throw Errors.internal();
    }
  }

  private toTriageDto(row: TriageRecord): TriageCandidateDto {
    return { kind: 'candidate', id: row.id, ...this.readPayload('candidate', row), ...itemMeta(row), score: row.score, distanceGroup: row.distanceGroup };
  }

  /** Cursor por posição: `["p", "<offset>"]`. Adulterado → 400, como os outros cursores. */
  private decodePosition(cursor: string | undefined): number {
    if (!cursor) return 0;
    const [tag, value] = decodeCursor(cursor, 2) as [string, string];
    const offset = /^\d{1,7}$/.test(value) ? Number(value) : NaN;
    if (tag !== 'p' || !Number.isInteger(offset) || offset < 1 || offset > MAX_POSITION) {
      throw Errors.validation(INVALID_CURSOR, { fields: [{ field: 'querystring.cursor', message: 'Cursor inválido.' }] });
    }
    return offset;
  }

  private positionPage<R, T>(rows: R[], limit: number, offset: number, map: (row: R) => T): Page<T> {
    const items = rows.slice(0, limit).map(map);
    return { items, nextCursor: rows.length > limit ? encodeCursor(['p', String(offset + limit)]) : null };
  }

  private toSettingsDto(row: Pick<RecruitmentItemRecord, 'revision' | 'updatedAt'>, payload: SettingsPayload): SettingsDto {
    return { Olinda: payload.Olinda, Paiva: payload.Paiva, radiusKm: RADIUS_KM, revision: row.revision, updatedAt: row.updatedAt.toISOString() };
  }

  /** Payload ilegível é defeito de dados (migração, edição manual): 500 com log, sem o conteúdo. */
  private readPayload<K extends RecruitmentKind>(kind: K, row: Pick<RecruitmentItemRecord, 'id' | 'payload'>): PayloadOf<K> {
    const parsed = payloadSchemas[kind].safeParse(row.payload);
    if (parsed.success) return parsed.data as PayloadOf<K>;
    this.log.error({ kind, id: row.id, issues: parsed.error.issues.slice(0, 5).map((i) => ({ path: i.path.join('.'), code: i.code })) }, 'recruitment_payload_unreadable');
    throw Errors.internal();
  }
}
