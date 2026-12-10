import { describe, expect, it } from 'vitest';
import { AppError } from '../../shared/errors.js';
import { STEP_STATUSES, updateStepBodySchema, type ProcessStep } from './processes.schemas.js';
import { applyStepChange, newStep, snapshot, StepRuleMessages, type StepChange } from './step.rules.js';

const NOW = new Date('2026-12-02T12:00:00.000Z');
const ONE_FILE = { fileCount: 1, now: NOW };
const NO_FILES = { fileCount: 0, now: NOW };

const base = (): ProcessStep =>
  newStep({ id: 'P01-1', title: 'Definir perfil', suggestedRole: 'Gestor', guidance: '1 dia útil', dependency: 'Gatilho do processo', evidence: 'Requisição aprovada' });
const step = (extra: Partial<ProcessStep> = {}): ProcessStep => ({ ...base(), ...extra });

function errorOf(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('esperava AppError');
}

const apply = (s: ProcessStep, change: StepChange, ctx = ONE_FILE) => applyStepChange(s, change, ctx);

describe('regras da etapa (RN-40 a RN-45)', () => {
  it('newStep: copia o modelo com responsável, prazo e horas em aberto', () => {
    expect(base()).toMatchObject({ id: 'P01-1', title: 'Definir perfil', status: 'Não iniciada', assignee: null, due: null, originalDue: null, hours: 0, blockedMs: 0, notes: '', reason: '' });
  });

  it('RN-40: só os cinco status da versão Sites', () => {
    expect(STEP_STATUSES).toEqual(['Não iniciada', 'Em andamento', 'Bloqueada', 'Em validação', 'Concluída']);
    const parsed = updateStepBodySchema.safeParse({ revision: 1, status: 'Cancelada' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBe('Status inválido.');
  });

  it('marca o início na primeira saída de "Não iniciada" e não o muda depois', () => {
    const started = apply(base(), { status: 'Em andamento' }).step;
    expect(started.startedAt).toBe(NOW.toISOString());
    const later = apply(started, { status: 'Em validação' }, { fileCount: 0, now: new Date('2026-12-05T00:00:00Z') }).step;
    expect(later.startedAt).toBe(NOW.toISOString());
  });

  describe('RN-41: concluir exige anexo', () => {
    it('sem anexo → 422 UNPROCESSABLE', () => {
      const error = errorOf(() => apply(step({ status: 'Em validação' }), { status: 'Concluída' }, NO_FILES));
      expect(error.statusCode).toBe(422);
      expect(error.code).toBe('UNPROCESSABLE');
      expect(error.message).toBe(StepRuleMessages.completeWithoutFile);
    });

    it('com anexo: conclui e grava completedAt, preservado em novas gravações', () => {
      const done = apply(step({ status: 'Em validação' }), { status: 'Concluída' }).step;
      expect(done.completedAt).toBe(NOW.toISOString());
      const again = apply(done, { notes: 'Conferido' }, { fileCount: 1, now: new Date('2026-12-09T00:00:00Z') }).step;
      expect(again.completedAt).toBe(NOW.toISOString());
    });
  });

  describe('RN-42: bloqueio', () => {
    it('entrar em "Bloqueada" sem motivo → 400 em body.reason', () => {
      for (const reason of [undefined, '', '   ']) {
        const error = errorOf(() => apply(step({ status: 'Em andamento' }), { status: 'Bloqueada', reason }));
        expect(error.statusCode).toBe(400);
        expect(error.details).toEqual({ fields: [{ field: 'body.reason', message: StepRuleMessages.blockReason }] });
      }
    });

    it('com motivo: marca blockedAt; ao sair, acumula o tempo bloqueado', () => {
      const blocked = apply(step({ status: 'Em andamento', startedAt: NOW.toISOString() }), { status: 'Bloqueada', reason: 'Aguardando peça' }).step;
      expect(blocked).toMatchObject({ status: 'Bloqueada', blockedAt: NOW.toISOString(), reason: 'Aguardando peça' });

      const twoHours = new Date(NOW.getTime() + 2 * 3600_000);
      const resumed = apply(blocked, { status: 'Em andamento' }, { fileCount: 0, now: twoHours }).step;
      expect(resumed.blockedAt).toBeNull();
      expect(resumed.blockedMs).toBe(2 * 3600_000);

      const blockedAgain = apply(resumed, { status: 'Bloqueada', reason: 'De novo' }, { fileCount: 0, now: twoHours }).step;
      const later = new Date(twoHours.getTime() + 30 * 60_000);
      expect(apply(blockedAgain, { status: 'Em validação' }, { fileCount: 0, now: later }).step.blockedMs).toBe(2.5 * 3600_000);
    });

    it('etapa já bloqueada não pede o motivo de novo para outras alterações', () => {
      const blocked = step({ status: 'Bloqueada', blockedAt: NOW.toISOString(), reason: 'Aguardando peça' });
      const { step: next, changed } = apply(blocked, { status: 'Bloqueada', notes: 'Fornecedor respondeu' });
      expect(changed).toBe(true);
      expect(next).toMatchObject({ status: 'Bloqueada', blockedAt: NOW.toISOString(), reason: 'Aguardando peça', notes: 'Fornecedor respondeu' });
    });

    it('blockedAt ausente (dado legado) não gera NaN ao desbloquear', () => {
      const next = apply(step({ status: 'Bloqueada', blockedAt: null, blockedMs: 1000 }), { status: 'Em andamento' }).step;
      expect(next.blockedMs).toBe(1000);
    });
  });

  describe('RN-43: prazo', () => {
    const due = '2026-12-10T18:00:00.000Z';

    it('definir o primeiro prazo não exige justificativa e vira o prazo original', () => {
      const next = apply(base(), { due: '2026-12-10T15:00:00-03:00' }).step;
      expect(next.due).toBe(due);
      expect(next.originalDue).toBe(due);
    });

    it('alterar ou remover um prazo existente sem justificativa → 400', () => {
      for (const change of [{ due: '2026-12-11T18:00:00Z' }, { due: null }] satisfies StepChange[]) {
        const error = errorOf(() => apply(step({ due, originalDue: due }), change));
        expect(error.statusCode).toBe(400);
        expect(error.message).toBe(StepRuleMessages.dueReason);
      }
    });

    it('mesmo instante em outro fuso não é alteração', () => {
      const { changed } = apply(step({ due, originalDue: due }), { due: '2026-12-10T15:00:00-03:00' });
      expect(changed).toBe(false);
    });

    it('com justificativa: muda o prazo e preserva o original', () => {
      const moved = apply(step({ due, originalDue: due }), { due: '2026-12-15T18:00:00Z', reason: 'Fornecedor atrasou' }).step;
      expect(moved).toMatchObject({ due: '2026-12-15T18:00:00.000Z', originalDue: due, reason: 'Fornecedor atrasou' });
      const cleared = apply(moved, { due: null, reason: 'Sem data' }).step;
      expect(cleared).toMatchObject({ due: null, originalDue: due });
    });
  });

  describe('RN-44: reabrir', () => {
    const done = () => step({ status: 'Concluída', completedAt: NOW.toISOString(), startedAt: NOW.toISOString() });

    it('sair de "Concluída" sem justificativa → 400', () => {
      const error = errorOf(() => apply(done(), { status: 'Em andamento' }));
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe(StepRuleMessages.reopenReason);
    });

    it('com justificativa: reabre e limpa completedAt', () => {
      const reopened = apply(done(), { status: 'Em andamento', reason: 'Documento ilegível' }, NO_FILES).step;
      expect(reopened).toMatchObject({ status: 'Em andamento', completedAt: null, reason: 'Documento ilegível' });
    });
  });

  describe('RN-45: horas realizadas', () => {
    it('schema: número entre 0 e 100000', () => {
      for (const hours of [-1, 100000.01, '10', Number.NaN, null]) {
        const parsed = updateStepBodySchema.safeParse({ revision: 1, hours });
        expect(parsed.success, String(hours)).toBe(false);
        expect(parsed.error?.issues[0]?.message).toBe('Horas realizadas inválidas.');
      }
      expect(updateStepBodySchema.parse({ revision: 1, hours: 100000 }).hours).toBe(100000);
      expect(updateStepBodySchema.parse({ revision: 1, hours: 0 }).hours).toBe(0);
    });

    it('regra pura também recusa (proteção fora do schema)', () => {
      for (const hours of [-1, 100001, Number.POSITIVE_INFINITY]) {
        expect(errorOf(() => apply(base(), { hours })).details).toEqual({ fields: [{ field: 'body.hours', message: StepRuleMessages.hours }] });
      }
      expect(apply(base(), { hours: 12.5 }).step.hours).toBe(12.5);
    });
  });

  it('400 vem antes do 422: corrigir o pedido não basta para concluir sem anexo', () => {
    const due = '2026-12-10T18:00:00.000Z';
    const error = errorOf(() => apply(step({ due, originalDue: due }), { status: 'Concluída', due: '2026-12-11T18:00:00Z' }, NO_FILES));
    expect(error.statusCode).toBe(400);
  });

  it('responsável: atribui, troca e remove; nome guardado para exibição', () => {
    const a = apply(base(), { assignee: { id: '00000000-0000-4000-a000-000000000001', name: 'Ana' } }).step;
    expect(a).toMatchObject({ assignee: '00000000-0000-4000-a000-000000000001', assigneeName: 'Ana' });
    const none = apply(a, { assignee: null }).step;
    expect(none).toMatchObject({ assignee: null, assigneeName: null });
    expect(apply(a, {}).step).toMatchObject({ assignee: a.assignee, assigneeName: 'Ana' });
  });

  it('sem mudança efetiva → changed = false', () => {
    const s = step({ status: 'Em andamento', startedAt: NOW.toISOString(), notes: 'x', hours: 2 });
    expect(apply(s, { status: 'Em andamento', notes: 'x', hours: 2 }).changed).toBe(false);
    expect(apply(s, { notes: 'y' }).changed).toBe(true);
  });

  it('snapshot: os campos do histórico da versão Sites', () => {
    expect(Object.keys(snapshot(base())).sort()).toEqual(['assignee', 'assigneeName', 'due', 'hours', 'status']);
  });

  it('schema da alteração: corpo sem campo da etapa, campo desconhecido, prazo sem fuso e textos longos → inválido', () => {
    const invalid = [
      { revision: 1 },
      { revision: 1, title: 'x' },
      { revision: 1, due: '2026-12-10T10:00:00' },
      { revision: 1, notes: 'x'.repeat(3001) },
      { revision: 1, reason: 'x'.repeat(1001) },
      { revision: 1, assignee: 'owner' },
      { status: 'Em andamento' },
    ];
    for (const body of invalid) expect(updateStepBodySchema.safeParse(body).success, JSON.stringify(body).slice(0, 60)).toBe(false);
    expect(updateStepBodySchema.parse({ revision: 3, reason: '  motivo  ' }).reason).toBe('motivo');
  });
});
