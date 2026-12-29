import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/errors.ts';
import type { SyncState } from './api.ts';
import { coverageByPeriod, outcomeChip, syncStateChip } from './sync-state.ts';

const state = (overrides: Partial<SyncState>): SyncState => ({
  resource: 'tasks',
  period: '2026-11',
  status: 'succeeded',
  count: 3,
  upstreamStatus: 200,
  errorMessage: null,
  startedAt: '2026-11-20T12:00:00.000Z',
  finishedAt: '2026-11-20T12:00:05.000Z',
  updatedAt: '2026-11-20T12:00:05.000Z',
  ...overrides,
});

describe('conferência da sincronização', () => {
  it('selo do estado: a contagem só no sucesso; falha nunca vira zero (RN-25)', () => {
    expect(syncStateChip(state({ count: 1 }))).toEqual({ color: 'green', label: '1 recebido' });
    expect(syncStateChip(state({ count: 1250 }))).toEqual({ color: 'green', label: '1.250 recebidos' });
    expect(syncStateChip(state({ status: 'failed', count: null, upstreamStatus: 502 }))).toEqual({ color: 'red', label: 'HTTP 502' });
    expect(syncStateChip(state({ status: 'failed', count: null, upstreamStatus: null }))).toEqual({ color: 'red', label: 'Falha na consulta' });
    expect(syncStateChip(state({ status: 'running', count: null }))).toEqual({ color: 'yellow', label: 'Em andamento' });
    expect(syncStateChip(state({ status: 'pending', count: null }))).toEqual({ color: 'yellow', label: 'Pendente' });
  });

  it('agrupa por competência, na ordem da API, só tarefas e chamados', () => {
    const items = [
      state({ period: '2026-11', resource: 'tasks' }),
      state({ period: '2026-11', resource: 'tickets', status: 'failed' }),
      state({ period: '2026-10', resource: 'customers' }),
      state({ period: '2026-09', resource: 'tickets' }),
    ];
    const rows = coverageByPeriod(items);
    expect(rows.map((row) => [row.period, row.tasks?.status ?? '-', row.tickets?.status ?? '-'])).toEqual([
      ['2026-11', 'succeeded', 'failed'],
      ['2026-09', '-', 'succeeded'],
    ]);
  });

  it('selo de uma etapa pedida na tela: recebido, o HTTP do Auvo ou não concluído', () => {
    expect(outcomeChip({ resource: 'tasks', ok: true, state: state({}) })).toEqual({ color: 'green', label: 'Recebido' });
    const upstream = new ApiError({ status: 502, code: 'UPSTREAM_ERROR', message: 'Falha.', details: { resource: 'tickets', upstreamStatus: 401 }, requestId: 'r' });
    expect(outcomeChip({ resource: 'tickets', ok: false, error: upstream })).toEqual({ color: 'red', label: 'HTTP 401' });
    const missing = new ApiError({ status: 422, code: 'UNPROCESSABLE', message: 'Configure.', requestId: 'r' });
    expect(outcomeChip({ resource: 'tickets', ok: false, error: missing })).toEqual({ color: 'red', label: 'Não concluído' });
    expect(outcomeChip({ resource: 'tickets', ok: false, error: new Error('rede') }).label).toBe('Não concluído');
  });
});
