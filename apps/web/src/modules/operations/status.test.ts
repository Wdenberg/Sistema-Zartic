import { describe, expect, it } from 'vitest';
import { operationCustomer, operationNumber, operationStatus, referenceDate } from './status.ts';

const NOW = Date.parse('2026-11-20T15:00:00Z');
const ticket = { kind: 'ticket' as const, finished: null, needsMapping: false, stage: null, closedAt: null, firstAt: null, slaDue: null };
const task = { ...ticket, kind: 'task' as const };

describe('selo de situação (a regra do legado)', () => {
  it('tarefa: finalizada, aberta ou a conferir', () => {
    expect(operationStatus({ ...task, finished: true }, NOW)).toEqual({ color: 'green', label: 'Tarefa finalizada' });
    expect(operationStatus({ ...task, finished: false }, NOW)).toEqual({ color: 'yellow', label: 'Tarefa aberta' });
    expect(operationStatus(task, NOW)).toEqual({ color: 'blue', label: 'A conferir' });
    // O mapeamento do chamado (RN-27) não vale para a tarefa.
    expect(operationStatus({ ...task, finished: true, needsMapping: true }, NOW).label).toBe('Tarefa finalizada');
  });

  it('chamado com mapeamento a conferir: nada é deduzido, nem conclusão nem atraso', () => {
    const late = { ...ticket, needsMapping: true, closedAt: '2026-11-01T10:00:00Z', slaDue: '2026-11-02T10:00:00Z' };
    expect(operationStatus(late, NOW)).toEqual({ color: 'blue', label: 'A conferir' });
  });

  it('chamado: concluído só com a conclusão já passada', () => {
    expect(operationStatus({ ...ticket, closedAt: '2026-11-20T14:59:59Z' }, NOW).label).toBe('Concluído');
    expect(operationStatus({ ...ticket, closedAt: '2026-11-20T15:00:01Z' }, NOW).label).toBe('Aguardando atendimento');
  });

  it('chamado: atrasado com o prazo do 1º atendimento vencido e sem atendimento até agora', () => {
    expect(operationStatus({ ...ticket, slaDue: '2026-11-20T14:00:00Z' }, NOW)).toEqual({ color: 'red', label: 'Atendimento atrasado' });
    expect(operationStatus({ ...ticket, slaDue: '2026-11-20T14:00:00Z', firstAt: '2026-11-20T16:00:00Z' }, NOW).label).toBe('Atendimento atrasado');
    expect(operationStatus({ ...ticket, slaDue: '2026-11-20T14:00:00Z', firstAt: '2026-11-20T13:00:00Z' }, NOW)).toEqual({
      color: 'yellow',
      label: 'Em andamento',
    });
    expect(operationStatus({ ...ticket, slaDue: '2026-11-20T16:00:00Z' }, NOW).label).toBe('Aguardando atendimento');
  });

  it('chamado cancelado: sem prazo nem atraso, mesmo com datas', () => {
    expect(operationStatus({ ...ticket, stage: 'cancelled', slaDue: '2026-11-02T10:00:00Z' }, NOW)).toEqual({ color: 'blue', label: 'Cancelado' });
  });

  it('data inválida conta como ausente', () => {
    expect(operationStatus({ ...ticket, closedAt: 'ontem', slaDue: 'amanhã' }, NOW).label).toBe('Aguardando atendimento');
  });
});

describe('textos da linha', () => {
  it('número do Auvo, cliente e data de referência', () => {
    expect(operationNumber({ kind: 'task', sourceId: '501' })).toBe('OS 501');
    expect(operationNumber({ kind: 'ticket', sourceId: '77' })).toBe('Chamado 77');
    expect(operationCustomer({ customerName: 'Condomínio Fictício', customerSourceId: '10' })).toBe('Condomínio Fictício');
    expect(operationCustomer({ customerName: null, customerSourceId: '10' })).toBe('Cliente 10 do Auvo, não importado');
    expect(operationCustomer({ customerName: null, customerSourceId: null })).toBe('Sem cliente vinculado');
    const dates = { scheduledAt: '2026-11-03T11:00:00Z', openedAt: '2026-11-01T11:00:00Z' };
    expect(referenceDate({ kind: 'task', ...dates })).toBe(dates.scheduledAt);
    expect(referenceDate({ kind: 'ticket', ...dates })).toBe(dates.openedAt);
  });
});
