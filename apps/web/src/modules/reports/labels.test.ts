import { describe, expect, it } from 'vitest';
import {
  NO_LEDGER_FILTERS,
  autoConclusion,
  dayLabel,
  formatHours,
  ledgerRows,
  operationStatus,
  pendingOperationCount,
  reportDateTime,
  searchable,
  type LedgerFilters,
} from './labels.ts';
import { CORRECTIVE_ID, PREVENTIVE_ID, fakeReport } from './test-report.ts';

describe('textos do relatório', () => {
  it('horas: minutos abaixo de uma hora; sem amostra, "Não calculável"', () => {
    expect(formatHours(null)).toBe('Não calculável');
    expect(formatHours(0.5)).toBe('30 min');
    expect(formatHours(2 + 5 / 60)).toBe('2h 5min');
    expect(formatHours(1)).toBe('1h 0min');
  });

  it('datas: sem data fica "Não documentado"; dia no formato brasileiro', () => {
    expect(reportDateTime(null)).toBe('Não documentado');
    expect(reportDateTime('2026-11-20T13:05:00.000Z')).toMatch(/20\/11\/2026.*10:05/);
    expect(dayLabel('2026-11-01')).toBe('01/11/2026');
    expect(dayLabel('')).toBe('Não informado');
  });

  it('situação da OS no corte da análise', () => {
    const cutoff = '2026-12-01T03:00:00.000Z';
    expect(operationStatus({ finished: true, scheduledAt: null }, cutoff)).toEqual({ label: 'Finalizada no Auvo', color: 'green' });
    expect(operationStatus({ finished: false, scheduledAt: '2026-12-02T12:00:00.000Z' }, cutoff)).toEqual({ label: 'Programada', color: 'blue' });
    expect(operationStatus({ finished: false, scheduledAt: '2026-11-20T12:00:00.000Z' }, cutoff)).toEqual({ label: 'Aberta no Auvo', color: 'yellow' });
    expect(operationStatus({ finished: false, scheduledAt: null }, cutoff)).toEqual({ label: 'Aberta no Auvo', color: 'yellow' });
    expect(operationStatus({ finished: null, scheduledAt: null }, cutoff)).toEqual({ label: 'Situação a conferir', color: 'blue' });
  });

  it('conclusão automática com os números da análise da API (o texto da versão Sites)', () => {
    expect(autoConclusion(fakeReport().analysis)).toBe(
      'O período reúne 2 OS / tarefas. Distribuição por tipo: 1 preventiva, 1 corretiva e 0 de outros tipos ou a confirmar. ' +
        'Situação na extração do Auvo: 1 OS finalizada. Condição técnica documentada: 1 OS com todos os itens normalizados; ' +
        '0 com normalização parcial; 1 com item pendente; 0 sem condição final comprovada. Ações de continuidade em aberto: 2. ' +
        'Os sistemas com maior presença no histórico são Câmeras / CFTV, Portão.',
    );
  });

  it('conclusão automática sem sistemas: sem a frase de concentração', () => {
    const { analysis } = fakeReport();
    analysis.systems = [{ system: 'Outros / a classificar', count: 2, finished: 1, open: 1, overdue: 0, items: 2, suggested: 2, pending: 0 }];
    expect(autoConclusion(analysis)).not.toMatch(/maior presença/);
  });

  it('OS com pendência: resultado pendente ou parcial, ou com ação (contada uma vez)', () => {
    expect(pendingOperationCount(fakeReport().analysis)).toBe(2);
  });

  it('busca sem acento e sem diferença de maiúsculas', () => {
    expect(searchable('Portão ÁGUA')).toBe('portao agua');
  });
});

describe('registro consolidado (filtros dentro do relatório carregado)', () => {
  const report = fakeReport();
  const operations = new Map(report.operations.map((operation) => [operation.id, operation]));
  const rows = (filters: Partial<LedgerFilters>) => ledgerRows(report, operations, { ...NO_LEDGER_FILTERS, ...filters }).map((task) => task.operationId);

  it('sem filtro, todas as OS do período', () => {
    expect(rows({})).toEqual([PREVENTIVE_ID, CORRECTIVE_ID]);
  });

  it('por sistema, situação e ponto de atenção', () => {
    expect(rows({ system: 'Portão' })).toEqual([CORRECTIVE_ID]);
    expect(rows({ status: 'open' })).toEqual([CORRECTIVE_ID]);
    expect(rows({ status: 'finished' })).toEqual([PREVENTIVE_ID]);
    expect(rows({ status: 'attention' })).toEqual([CORRECTIVE_ID]);
    expect(rows({ system: 'Portão', status: 'finished' })).toEqual([]);
  });

  it('busca no número, na demanda, no responsável e nas ocorrências, sem acento', () => {
    expect(rows({ query: '9001' })).toEqual([PREVENTIVE_ID]);
    expect(rows({ query: 'portao' })).toEqual([CORRECTIVE_ID]);
    expect(rows({ query: '  GUARITA ' })).toEqual([PREVENTIVE_ID]);
    expect(rows({ query: 'técnica fictícia' })).toEqual([CORRECTIVE_ID]);
    expect(rows({ query: 'nada parecido' })).toEqual([]);
  });
});
