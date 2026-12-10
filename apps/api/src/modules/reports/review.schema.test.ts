import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { notesBodySchema, reportQuerySchema } from './reports.schemas.js';
import { futureTimingField, lastAllowedDay, monthsBetween, reviewInputSchema } from './review.schema.js';

const messages = (result: z.ZodSafeParseResult<unknown>) => (result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
const base = { reviewedBy: 'Analista fictícia' };

describe('reviewInputSchema (porte de lib/report-review.ts)', () => {
  it('padrões da versão Sites para campos ausentes', () => {
    expect(reviewInputSchema.parse(base)).toEqual({
      reviewedBy: 'Analista fictícia',
      type: 'unknown',
      priority: 'unknown',
      demandAt: null,
      firstServiceAt: null,
      startedAt: null,
      endedAt: null,
      timingVerified: false,
      occurrences: [],
      checklist: [],
      materials: [],
      evidence: [],
      action: { description: '', reason: '', owner: '', dueAt: null, status: 'open', priority: 'normal' },
    });
  });

  it('apara textos, converte datas para UTC e descarta linhas vazias', () => {
    const r = reviewInputSchema.parse({
      ...base,
      reviewedBy: '  Analista  ',
      demandAt: '2026-10-03T09:00:00-03:00',
      timingVerified: true,
      occurrences: [{ system: 'Portão', problem: ' Falha ' }],
      checklist: [{ item: 'Alimentação' }, { item: 'Cabeamento', result: 'Ok' }, { condition: 'sem item' }],
      materials: [{ description: '' }, { description: 'Conector', quantity: '1' }],
      evidence: [{ label: 'Sem link' }, { label: 'Antes', stage: 'before', url: 'https://exemplo.invalid/foto.jpg' }],
    });
    expect(r.reviewedBy).toBe('Analista');
    expect(r.demandAt).toBe('2026-10-03T12:00:00.000Z');
    expect(r.occurrences).toEqual([{ system: 'Portão', location: '', equipment: '', problem: 'Falha', diagnosis: '', service: '', tests: '', result: 'unknown' }]);
    expect(r.checklist).toEqual([{ item: 'Cabeamento', condition: '', action: '', result: 'Ok' }]);
    expect(r.materials).toEqual([{ description: 'Conector', quantity: '1', unit: '', equipment: '', note: '' }]);
    expect(r.evidence).toEqual([{ label: 'Antes', stage: 'before', url: 'https://exemplo.invalid/foto.jpg' }]);
  });

  it('mensagens da versão Sites', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ reviewedBy: '' }, 'reviewedBy: Informe quem conferiu a ficha.'],
      [{ ...base, demandAt: '2026-02-30T10:00:00Z' }, 'demandAt: Informe uma data e horário válidos.'],
      [{ ...base, startedAt: '2026-10-03 10:00' }, 'startedAt: Informe uma data e horário válidos.'],
      [{ ...base, demandAt: '2026-10-03T10:00:00Z', firstServiceAt: '2026-10-03T09:00:00Z' }, 'firstServiceAt: O horário final não pode anteceder o inicial.'],
      [{ ...base, startedAt: '2026-10-03T10:00:00Z', endedAt: '2026-10-03T09:59:00Z' }, 'endedAt: O horário final não pode anteceder o inicial.'],
      [{ ...base, action: { description: 'Trocar sensor', owner: 'Equipe' } }, 'action: Toda ação precisa de responsável e prazo.'],
      [{ ...base, evidence: [{ url: 'http://exemplo.invalid/a.jpg' }] }, 'evidence.0.url: A referência fotográfica deve usar um link HTTPS.'],
      [{ ...base, occurrences: Array.from({ length: 21 }, () => ({})) }, 'occurrences: Quantidade de itens acima do limite de 20.'],
    ];
    for (const [input, expected] of cases) expect(messages(reviewInputSchema.safeParse(input)), JSON.stringify(input)).toContain(expected);
  });

  it('RN-33: limites por campo e opções fechadas', () => {
    expect(reviewInputSchema.safeParse({ ...base, occurrences: Array.from({ length: 20 }, () => ({})) }).success).toBe(true);
    expect(messages(reviewInputSchema.safeParse({ ...base, occurrences: [{ problem: 'x'.repeat(1501) }] }))).toEqual(['occurrences.0.problem: Use no máximo 1500 caracteres.']);
    expect(reviewInputSchema.safeParse({ ...base, occurrences: [{ problem: 'x'.repeat(1500) }] }).success).toBe(true);
    expect(reviewInputSchema.safeParse({ ...base, reviewedBy: 'x'.repeat(151) }).success).toBe(false);
    expect(reviewInputSchema.safeParse({ ...base, type: 'emergencial' }).success).toBe(false);
    expect(reviewInputSchema.safeParse({ ...base, occurrences: [{ system: 'Elevador' }] }).success).toBe(false);
    expect(reviewInputSchema.safeParse({ ...base, timingVerified: 'sim' }).success).toBe(false);
  });

  it('horário conferido no futuro depende do relógio', () => {
    const r = reviewInputSchema.parse({ ...base, timingVerified: true, startedAt: '2026-10-26T10:00:00Z', endedAt: '2026-10-26T12:00:00Z' });
    expect(futureTimingField(r, new Date('2026-10-26T11:00:00Z'))).toBe('endedAt');
    expect(futureTimingField(r, new Date('2026-10-26T12:00:00Z'))).toBeNull();
    expect(futureTimingField({ ...r, timingVerified: false }, new Date('2026-10-01T00:00:00Z'))).toBeNull();
  });
});

describe('período do relatório e das notas', () => {
  const notes = (startDate: string, endDate: string) => messages(notesBodySchema.safeParse({ startDate, endDate, notes: {} }));

  it('datas válidas, início ≤ fim e no máximo 12 meses', () => {
    expect(notes('2026-10-01', '2026-10-31')).toEqual([]);
    expect(notes('2026-10-01', '2026-10-01')).toEqual([]);
    expect(notes('2026-02-31', '2026-03-01')).toEqual(['startDate: Período inválido.']);
    expect(notes('1999-01-01', '2026-03-01')).toEqual(['startDate: Período inválido.']);
    expect(notes('2026-10-31', '2026-10-01')).toEqual(['endDate: O fim do período deve ser posterior ao início.']);
    expect(notes('2026-01-01', '2026-12-31')).toEqual([]);
    expect(notes('2026-01-01', '2027-01-01')).toEqual(['endDate: O período pode ter no máximo 12 meses.']);
    expect(messages(reportQuerySchema.safeParse({ from: '2026-01-15', to: '2027-01-15' }))).toEqual(['to: O período pode ter no máximo 12 meses.']);
    expect(notesBodySchema.safeParse({ startDate: '2026-10-01', endDate: '2026-10-31', notes: { summary: 'x'.repeat(3001) } }).success).toBe(false);
  });

  it('último dia permitido e competências cobertas', () => {
    expect(lastAllowedDay('2026-01-01')).toBe('2026-12-31');
    expect(lastAllowedDay('2026-01-31')).toBe('2027-01-30');
    expect(lastAllowedDay('2024-02-29')).toBe('2025-02-28');
    expect(monthsBetween('2026-11-15', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthsBetween('2026-10-01', '2026-10-31')).toEqual(['2026-10']);
  });
});
