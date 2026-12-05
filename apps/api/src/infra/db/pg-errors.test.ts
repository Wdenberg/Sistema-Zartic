import { describe, expect, it, vi } from 'vitest';
import { findPgError, mapPgError, withSerializationRetry } from './pg-errors.js';

const pgError = (code: string, extra: Record<string, unknown> = {}) => Object.assign(new Error('pg'), { code, ...extra });

describe('mapPgError', () => {
  it.each([
    ['23505', 409, 'CONFLICT'],
    ['23503', 409, 'CONFLICT'],
    ['23502', 400, 'VALIDATION_ERROR'],
    ['23514', 400, 'VALIDATION_ERROR'],
    ['22P02', 400, 'VALIDATION_ERROR'],
    ['22001', 400, 'VALIDATION_ERROR'],
    ['22007', 400, 'VALIDATION_ERROR'],
    ['22008', 400, 'VALIDATION_ERROR'],
    ['40001', 503, 'SERVICE_UNAVAILABLE'],
    ['40P01', 503, 'SERVICE_UNAVAILABLE'],
    ['57014', 503, 'SERVICE_UNAVAILABLE'],
    ['53300', 503, 'SERVICE_UNAVAILABLE'],
    ['57P01', 503, 'SERVICE_UNAVAILABLE'],
    ['08006', 503, 'SERVICE_UNAVAILABLE'],
    ['08001', 503, 'SERVICE_UNAVAILABLE'],
  ])('SQLSTATE %s → %i %s', (code, status, appCode) => {
    const mapped = mapPgError(pgError(code));
    expect(mapped?.statusCode).toBe(status);
    expect(mapped?.code).toBe(appCode);
  });

  it('usa a mensagem de negócio da constraint e expõe só o nome dela', () => {
    const mapped = mapPgError(pgError('23505', { constraint: 'uq_users__email', detail: 'Key (email)=(ana@x.invalid) already exists.' }));
    expect(mapped?.message).toBe('Este e-mail já está cadastrado. Edite o usuário existente.');
    expect(mapped?.details).toEqual({ constraint: 'uq_users__email' });
    expect(JSON.stringify(mapped?.details)).not.toContain('ana@x.invalid');
  });

  it('encontra o erro do driver dentro de `cause` (Drizzle)', () => {
    const wrapped = new Error('Failed query', { cause: pgError('23514', { constraint: 'ck_report_notes__period' }) });
    expect(findPgError(wrapped)?.code).toBe('23514');
    expect(mapPgError(wrapped)?.message).toBe('A data inicial deve ser anterior ou igual à final.');
  });

  it('retorna null para erros que não são do banco ou SQLSTATE desconhecido', () => {
    expect(mapPgError(new Error('boom'))).toBeNull();
    expect(mapPgError(pgError('XX000'))).toBeNull();
    expect(mapPgError(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toBeNull();
    expect(mapPgError(null)).toBeNull();
  });
});

describe('withSerializationRetry', () => {
  it('repete em 40001/40P01 e devolve o resultado', async () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn<() => Promise<string>>().mockRejectedValueOnce(pgError('40001')).mockRejectedValueOnce(pgError('40P01')).mockResolvedValue('ok');
      const promise = withSerializationRetry(fn);
      await vi.runAllTimersAsync();
      await expect(promise).resolves.toBe('ok');
      expect(fn).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('desiste após as tentativas e não repete outros erros', async () => {
    vi.useFakeTimers();
    try {
      const always = vi.fn<() => Promise<never>>().mockRejectedValue(pgError('40001'));
      const promise = withSerializationRetry(always, 2);
      const assertion = expect(promise).rejects.toMatchObject({ code: '40001' });
      await vi.runAllTimersAsync();
      await assertion;
      expect(always).toHaveBeenCalledTimes(2);

      const other = vi.fn<() => Promise<never>>().mockRejectedValue(pgError('23505'));
      await expect(withSerializationRetry(other)).rejects.toMatchObject({ code: '23505' });
      expect(other).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
