import { describe, expect, it } from 'vitest';
import { withSavedReview } from './api.ts';
import { fakeReport, fakeReview, PREVENTIVE_ID } from './test-report.ts';

describe('withSavedReview', () => {
  it('põe a revisão salva só na OS dela, sem mudar o resto do relatório', () => {
    const report = fakeReport();
    const saved = { ...fakeReview(), operationId: PREVENTIVE_ID, revision: 3 };
    const next = withSavedReview(report, saved)!;
    expect(next.operations.find((operation) => operation.id === PREVENTIVE_ID)?.review).toEqual(saved);
    expect(next.operations.filter((operation) => operation.id !== PREVENTIVE_ID)).toEqual(report.operations.filter((operation) => operation.id !== PREVENTIVE_ID));
    expect(next.analysis).toBe(report.analysis);
    expect(report.operations.find((operation) => operation.id === PREVENTIVE_ID)?.review).toBeNull();
  });

  it('relatório sem a OS (outro cliente ou período) ou ainda não carregado: fica como está', () => {
    const report = fakeReport();
    const saved = { ...fakeReview(), operationId: '00000000-0000-4000-8000-0000000000ff', revision: 1 };
    expect(withSavedReview(report, saved)).toBe(report);
    expect(withSavedReview(undefined, saved)).toBeUndefined();
  });
});
