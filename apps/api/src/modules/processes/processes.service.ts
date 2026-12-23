import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { InvalidObjectKeyError, type ObjectStorage } from '../../infra/storage/object-storage.js';
import { AppError, Errors } from '../../shared/errors.js';
import { decodeCursor, toPage, type Page } from '../../shared/pagination.js';
import type { UserPrincipal } from '../access/principal.js';
import { diff } from '../audit/audit.service.js';
import type { ProcessCatalog } from './process-catalog.js';
import { detectFileMime, MAX_FILE_BYTES, MAX_FILES_PER_STEP, processFileKey, sanitizeFileName } from './process-files.js';
import type { ProcessesUnitOfWork, ProcessFileRecord, ProcessRunRecord } from './processes.repository.js';
import {
  ASSIGNEES_LIMIT,
  storedRunPayloadSchema,
  type AssigneeDto,
  type CreateProcessInput,
  type HistoryEntry,
  type ListProcessesQuery,
  type ProcessCatalogDto,
  type ProcessDetailDto,
  type ProcessesSummaryDto,
  type ProcessFileDto,
  type ProcessStep,
  type ProcessSummaryDto,
  type RunPayload,
  type UpdateStepInput,
} from './processes.schemas.js';
import { applyStepChange, isPeopleSector, newStep, PEOPLE_SECTOR, snapshot } from './step.rules.js';

export const ProcessMessages = {
  notFound: 'Processo não encontrado.',
  stepNotFound: 'Etapa não encontrada.',
  fileNotFound: 'Documento não encontrado.',
  fileUnavailable: 'Documento não disponível.',
  templateNotFound: 'Modelo não encontrado.',
  peopleForbidden: 'Você não tem permissão para alterar Processos de DP.',
  assignee: 'Selecione um usuário ativo ou deixe em aberto.',
  fileSize: 'Envie um arquivo de até 10 MB.',
  fileType: 'Formato não aceito. Use PDF, JPG, PNG ou WebP.',
  fileLimit: 'Limite de 30 anexos por etapa.',
  lastFileOfCompleted: 'A etapa está concluída e precisa de ao menos um anexo. Reabra a etapa antes de remover o último documento.',
  storageUnavailable: 'Armazenamento de documentos indisponível. Tente novamente.',
  created: 'Processo criado com responsáveis em aberto.',
} as const;

/** O histórico fica no payload do processo: guarda as últimas 500 alterações (a auditoria guarda todas). */
export const HISTORY_LIMIT = 500;

/** `updated_at` com microssegundos, como o repositório gera para o cursor. */
const CURSOR_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const uuidSchema = z.uuid();

type Mode = 'view' | 'edit';
type LoggerLike = { warn: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void };

export interface UploadedFile {
  /** Nome informado pelo navegador; só vira rótulo (sanitizado). */
  filename: string | undefined;
  bytes: Uint8Array;
}

export interface FileDownload {
  body: Readable;
  /** Sempre o de `process_files.mime`: o driver local não guarda o tipo (ADR-015). */
  mime: string;
  name: string;
  /** Tamanho do objeto lido, quando o driver informa. */
  size: number | undefined;
}

const fieldError = (field: string, message: string) => Errors.validation(message, { fields: [{ field, message }] });

/** Campos da etapa que entram no before/after da auditoria. Notas e justificativas não entram (RNF-11). */
const audited = (s: ProcessStep) => ({ status: s.status, due: s.due, assignee: s.assignee, hours: s.hours });

function toFileDto(file: ProcessFileRecord): ProcessFileDto {
  return {
    id: file.id,
    stepId: file.stepId,
    name: file.name,
    mime: file.mime as ProcessFileDto['mime'],
    sizeBytes: file.sizeBytes,
    uploadedBy: file.uploadedBy,
    uploadedByName: file.uploadedByName,
    createdAt: file.createdAt.toISOString(),
  };
}

/**
 * RF-50 a RF-52: processos a partir do catálogo, etapas e anexos.
 * O armazenamento chega pela porta `ObjectStorage`: o service não sabe se o arquivo está no disco ou no S3 (ADR-015).
 */
export class ProcessesService {
  constructor(
    private readonly uow: ProcessesUnitOfWork,
    private readonly storage: ObjectStorage,
    private readonly catalog: ProcessCatalog,
    private readonly log: LoggerLike,
    private readonly clock: () => Date,
  ) {}

  // ───────────────────────────── catálogo e responsáveis ─────────────────────────────

  getCatalog(): ProcessCatalogDto {
    return { templates: [...this.catalog.templates], indicators: [...this.catalog.indicators] };
  }

  /**
   * RN-48: quem pode ser responsável por uma etapa. Até `ASSIGNEES_LIMIT` (§8.1), com o proprietário sempre primeiro.
   * Busca um a mais para saber se cortou: o corte vai para o log (sem nomes), e a atribuição continua valendo para
   * qualquer usuário elegível, porque o `PATCH` confere o responsável individualmente.
   */
  async assignees(principal: UserPrincipal): Promise<{ items: AssigneeDto[] }> {
    const rows = await this.uow.processes.listAssignees(principal.organizationId, ASSIGNEES_LIMIT + 1);
    if (rows.length > ASSIGNEES_LIMIT) {
      this.log.warn({ organizationId: principal.organizationId, limit: ASSIGNEES_LIMIT }, 'process_assignees_truncated');
    }
    return { items: rows.slice(0, ASSIGNEES_LIMIT).map((r) => ({ id: r.id, name: r.name, role: r.role })) };
  }

  // ───────────────────────────── processos ─────────────────────────────

  /**
   * RF-53: contadores e pontualidade de todos os processos que a pessoa vê, calculados no banco (a tela não baixa a
   * base para contar). RN-47: sem `peopleProcesses:view`, os processos de DP ficam fora das contas.
   */
  async summary(principal: UserPrincipal): Promise<ProcessesSummaryDto> {
    this.requireScope(principal, 'view');
    const row = await this.uow.processes.summary(
      principal.organizationId,
      { excludeSector: this.canSeePeople(principal) ? undefined : PEOPLE_SECTOR },
      this.clock(),
    );
    return {
      runs: row.runs,
      steps: {
        open: row.openSteps,
        unassigned: row.unassignedSteps,
        late: row.lateSteps,
        completed: row.completedSteps,
        completedWithOriginalDue: row.completedWithOriginalDue,
        completedOnTime: row.completedOnTime,
      },
      hours: row.hours,
    };
  }

  async list(principal: UserPrincipal, query: ListProcessesQuery): Promise<Page<ProcessSummaryDto>> {
    this.requireScope(principal, 'view');
    let before: { at: string; id: string } | undefined;
    if (query.cursor) {
      const [at, id] = decodeCursor(query.cursor, 2) as [string, string];
      if (!CURSOR_AT.test(at) || !uuidSchema.safeParse(id).success) throw Errors.validation('Cursor de paginação inválido. Recomece a listagem.');
      before = { at, id };
    }
    const rows = await this.uow.processes.listRuns(principal.organizationId, {
      q: query.q || undefined,
      situation: query.situation && { is: query.situation, now: this.clock() },
      sector: query.sector,
      // RN-47: sem acesso a Processos de DP, esses processos não aparecem.
      excludeSector: this.canSeePeople(principal) ? undefined : PEOPLE_SECTOR,
      take: query.limit + 1,
      before,
    });
    const page = toPage(rows, query.limit, (r) => [r.cursorAt, r.id]);
    return { items: page.items.map((r) => this.toSummary(r, this.readPayload(r))), nextCursor: page.nextCursor };
  }

  async get(principal: UserPrincipal, id: string): Promise<ProcessDetailDto> {
    const org = principal.organizationId;
    const run = await this.uow.processes.findRun(org, id);
    if (!run) throw Errors.notFound(ProcessMessages.notFound);
    this.assertAccess(principal, run.sector, 'view', ProcessMessages.notFound);
    return this.toDetail(run, await this.uow.processes.listFiles(org, id));
  }

  /** RF-50: cria o processo a partir de um modelo do catálogo, com todas as etapas em aberto. */
  async create(principal: UserPrincipal, body: CreateProcessInput): Promise<ProcessDetailDto> {
    this.requireScope(principal, 'edit');
    const template = this.catalog.template(body.templateId);
    if (!template) throw fieldError('body.templateId', ProcessMessages.templateNotFound);
    // RN-47: o catálogo é público para quem vê Processos; criar um processo de DP exige o escopo de DP.
    if (isPeopleSector(template.sector) && !principal.scopes.has('peopleProcesses:edit')) throw Errors.forbidden(ProcessMessages.peopleForbidden);

    const now = this.clock();
    const payload: RunPayload = {
      templateName: template.name,
      reference: body.reference || null,
      steps: template.steps.map(newStep),
      history: [this.historyEntry(principal, now, { action: ProcessMessages.created })],
    };
    const run = await this.uow.run(async ({ processes, audit }) => {
      const created = await processes.insertRun({
        organizationId: principal.organizationId,
        sector: template.sector,
        templateId: template.id,
        title: body.title,
        payload,
        at: now,
      });
      await audit(principal, {
        action: 'process.created',
        entityType: 'process',
        entityId: created.id,
        after: { templateId: template.id, sector: template.sector, title: body.title },
      });
      return created;
    });
    return this.toDetail(run, []);
  }

  /** RF-51: altera a etapa com as regras RN-40 a RN-45 e RN-48, controlando a `revision` do processo. */
  async updateStep(principal: UserPrincipal, id: string, stepId: string, body: UpdateStepInput): Promise<ProcessDetailDto> {
    const org = principal.organizationId;
    const now = this.clock();
    const { run, files } = await this.uow.run(async ({ processes, audit }) => {
      const run = await processes.findRun(org, id, { forUpdate: true });
      if (!run) throw Errors.notFound(ProcessMessages.notFound);
      this.assertAccess(principal, run.sector, 'edit', ProcessMessages.notFound);
      const payload = this.readPayload(run);
      const index = payload.steps.findIndex((s) => s.id === stepId);
      const step = payload.steps[index];
      if (!step) throw Errors.notFound(ProcessMessages.stepNotFound);
      if (body.revision !== run.revision) throw Errors.revision();

      let assignee: { id: string; name: string } | null | undefined;
      if (body.assignee === null) assignee = null;
      else if (body.assignee !== undefined) {
        // RN-48: conferido sempre que vem no corpo, mesmo igual ao atual (o usuário pode ter sido suspenso).
        const found = await processes.findAssignee(org, body.assignee);
        if (!found) throw fieldError('body.assignee', ProcessMessages.assignee);
        assignee = { id: found.id, name: found.name };
      }

      const fileCount = await processes.countStepFiles(org, id, stepId);
      const { step: next, changed } = applyStepChange(
        step,
        { status: body.status, notes: body.notes, reason: body.reason, due: body.due, hours: body.hours, assignee },
        { fileCount, now },
      );
      if (!changed) return { run, files: await processes.listFiles(org, id) };

      const entry = this.historyEntry(principal, now, {
        action: step.title,
        stepId,
        before: snapshot(step),
        after: snapshot(next),
        reason: body.reason || null,
      });
      const steps = payload.steps.map((s, i) => (i === index ? next : s));
      const history = [...payload.history, entry].slice(-HISTORY_LIMIT);
      const updated = await processes.updateRun(org, id, run.revision, { ...payload, steps, history } satisfies RunPayload, now);
      if (!updated) throw Errors.revision();

      const changes = diff(audited(step), audited(next));
      await audit(principal, {
        action: 'process.step_updated',
        entityType: 'process',
        entityId: id,
        before: { stepId, ...changes.before },
        after: {
          stepId,
          ...changes.after,
          ...(step.notes === next.notes ? {} : { notesChanged: true }),
          ...(step.reason === next.reason ? {} : { reasonChanged: true }),
        },
      });
      return { run: updated, files: await processes.listFiles(org, id) };
    });
    return this.toDetail(run, files);
  }

  // ───────────────────────────── anexos ─────────────────────────────

  /**
   * RF-52, RN-46. Ordem: confere acesso, tamanho, tipo e limite; grava o objeto; grava `process_files` e a auditoria
   * numa transação. Se a transação falhar, o objeto é apagado (falhando a limpeza, sobra um órfão, registrado no log).
   */
  async uploadFile(principal: UserPrincipal, runId: string, stepId: string, file: UploadedFile): Promise<ProcessFileDto> {
    const org = principal.organizationId;
    const run = await this.uow.processes.findRun(org, runId);
    if (!run) throw Errors.notFound(ProcessMessages.notFound);
    this.assertAccess(principal, run.sector, 'edit', ProcessMessages.notFound);
    if (!this.readPayload(run).steps.some((s) => s.id === stepId)) throw Errors.notFound(ProcessMessages.stepNotFound);

    if (file.bytes.length === 0) throw fieldError('body.file', ProcessMessages.fileSize);
    if (file.bytes.length > MAX_FILE_BYTES) throw Errors.payloadTooLarge(ProcessMessages.fileSize);
    const mime = detectFileMime(file.bytes);
    if (!mime) throw Errors.unsupportedMediaType(ProcessMessages.fileType);
    if ((await this.uow.processes.countStepFiles(org, runId, stepId)) >= MAX_FILES_PER_STEP) throw Errors.unprocessable(ProcessMessages.fileLimit);

    const fileId = randomUUID();
    const key = processFileKey(org, runId, fileId);
    const name = sanitizeFileName(file.filename);
    const now = this.clock();
    await this.storageCall('put', { runId, fileId }, () => this.storage.put(key, file.bytes, mime));

    try {
      const saved = await this.uow.run(async ({ processes, audit }) => {
        // Trava o processo e reconta: dois envios simultâneos não passam de 30 anexos.
        if (!(await processes.findRun(org, runId, { forUpdate: true }))) throw Errors.notFound(ProcessMessages.notFound);
        if ((await processes.countStepFiles(org, runId, stepId)) >= MAX_FILES_PER_STEP) throw Errors.unprocessable(ProcessMessages.fileLimit);
        const inserted = await processes.insertFile({
          id: fileId,
          organizationId: org,
          runId,
          stepId,
          objectKey: key,
          name,
          mime,
          sizeBytes: file.bytes.length,
          uploadedBy: principal.userId,
          at: now,
        });
        await audit(principal, {
          action: 'process.file_uploaded',
          entityType: 'process_file',
          entityId: fileId,
          after: { runId, stepId, name, mime, sizeBytes: file.bytes.length },
        });
        return inserted;
      });
      return toFileDto(saved);
    } catch (error) {
      await this.storage.delete(key).catch((err: unknown) => this.log.error({ err, runId, fileId }, 'process_file_orphan_cleanup_failed'));
      throw error;
    }
  }

  /** Download pela API (ADR-010 §2): organização e escopo conferidos antes de abrir o objeto. */
  async openFile(principal: UserPrincipal, fileId: string): Promise<FileDownload> {
    const org = principal.organizationId;
    const file = await this.uow.processes.findFile(org, fileId);
    if (!file) throw Errors.notFound(ProcessMessages.fileNotFound);
    const run = await this.uow.processes.findRun(org, file.runId);
    if (!run) throw Errors.notFound(ProcessMessages.fileNotFound);
    this.assertAccess(principal, run.sector, 'view', ProcessMessages.fileNotFound);

    const object = await this.storageCall('get', { runId: file.runId, fileId }, () => this.storage.get(file.objectKey));
    if (!object) {
      this.log.warn({ runId: file.runId, fileId }, 'process_file_object_missing');
      throw Errors.notFound(ProcessMessages.fileUnavailable);
    }
    return { body: object.body, mime: file.mime, name: file.name, size: object.size };
  }

  /**
   * Remove o registro e a auditoria numa transação e, depois do commit, o objeto. Falha ao apagar o objeto não
   * desfaz a remoção: sobra um órfão, registrado no log. A última evidência de uma etapa concluída fica (RN-41).
   */
  async deleteFile(principal: UserPrincipal, fileId: string): Promise<void> {
    const org = principal.organizationId;
    const removed = await this.uow.run(async ({ processes, audit }) => {
      const file = await processes.findFile(org, fileId);
      if (!file) throw Errors.notFound(ProcessMessages.fileNotFound);
      const run = await processes.findRun(org, file.runId, { forUpdate: true });
      if (!run) throw Errors.notFound(ProcessMessages.fileNotFound);
      this.assertAccess(principal, run.sector, 'edit', ProcessMessages.fileNotFound);
      const step = this.readPayload(run).steps.find((s) => s.id === file.stepId);
      if (step?.status === 'Concluída' && (await processes.countStepFiles(org, run.id, file.stepId)) <= 1) {
        throw Errors.unprocessable(ProcessMessages.lastFileOfCompleted);
      }
      if (!(await processes.deleteFile(org, fileId))) throw Errors.notFound(ProcessMessages.fileNotFound);
      await audit(principal, {
        action: 'process.file_deleted',
        entityType: 'process_file',
        entityId: fileId,
        before: { runId: file.runId, stepId: file.stepId, name: file.name, mime: file.mime, sizeBytes: file.sizeBytes },
      });
      return file;
    });
    try {
      await this.storage.delete(removed.objectKey);
    } catch (err) {
      this.log.error({ err, runId: removed.runId, fileId }, 'process_file_object_delete_failed');
    }
  }

  // ───────────────────────────── apoio ─────────────────────────────

  private requireScope(principal: UserPrincipal, mode: Mode) {
    if (!principal.scopes.has(mode === 'edit' ? 'processes:edit' : 'processes:view')) throw Errors.forbidden();
  }

  private canSeePeople(principal: UserPrincipal) {
    return principal.scopes.has('peopleProcesses:view');
  }

  /**
   * O guard já exigiu `processes:<mode>`; aqui entra a regra que depende do registro (RN-47).
   * Sem `peopleProcesses:view`, o processo de DP não existe para o usuário (404). Vê mas não edita → 403.
   */
  private assertAccess(principal: UserPrincipal, sector: string, mode: Mode, notFoundMessage: string) {
    this.requireScope(principal, mode);
    if (!isPeopleSector(sector)) return;
    if (!this.canSeePeople(principal)) throw Errors.notFound(notFoundMessage);
    if (mode === 'edit' && !principal.scopes.has('peopleProcesses:edit')) throw Errors.forbidden(ProcessMessages.peopleForbidden);
  }

  /** Falha do armazenamento (disco, S3) → 503. Chave inválida é erro de programação e continua 500. */
  private async storageCall<T>(op: 'put' | 'get', context: Record<string, string>, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof InvalidObjectKeyError || err instanceof AppError) throw err;
      this.log.error({ err, op, ...context }, 'process_storage_failed');
      throw Errors.unavailable(ProcessMessages.storageUnavailable);
    }
  }

  private historyEntry(principal: UserPrincipal, at: Date, fields: Partial<HistoryEntry> & { action: string }): HistoryEntry {
    return {
      at: at.toISOString(),
      actorId: principal.userId,
      actorName: principal.name,
      stepId: null,
      before: null,
      after: null,
      reason: null,
      ...fields,
    };
  }

  /** Payload ilegível é defeito de dados (migração, edição manual): 500 com log, sem o conteúdo. */
  private readPayload(run: ProcessRunRecord): RunPayload {
    const parsed = storedRunPayloadSchema.safeParse(run.payload);
    if (parsed.success) return parsed.data;
    this.log.error({ runId: run.id, issues: parsed.error.issues.slice(0, 5).map((i) => ({ path: i.path.join('.'), code: i.code })) }, 'process_payload_unreadable');
    throw Errors.internal();
  }

  private toSummary(run: ProcessRunRecord, payload: RunPayload): ProcessSummaryDto {
    return {
      id: run.id,
      templateId: run.templateId,
      templateName: payload.templateName,
      sector: run.sector,
      title: run.title,
      reference: payload.reference,
      revision: run.revision,
      steps: payload.steps,
      createdAt: run.createdAt.toISOString(),
      updatedAt: run.updatedAt.toISOString(),
    };
  }

  private toDetail(run: ProcessRunRecord, files: ProcessFileRecord[]): ProcessDetailDto {
    const payload = this.readPayload(run);
    return { ...this.toSummary(run, payload), history: payload.history, files: files.map(toFileDto) };
  }
}
