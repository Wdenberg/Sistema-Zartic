import { describe, expect, it } from 'vitest';
import { changedFirstAttendances, type AttendanceTask, type AttendanceTicket } from './first-attendance.js';

const at = (hour: string) => new Date(`2026-10-05T${hour}:00Z`);
const ticket = (extra: Partial<AttendanceTicket> = {}): AttendanceTicket => ({ id: 't', sourceId: '77', openedAt: at('12:00'), firstAt: null, linkedTaskIds: [], ...extra });
const task = (sourceId: string, hour: string | null, ticketId: string | null = null): AttendanceTask => ({ sourceId, ticketId, checkInAt: hour ? at(hour) : null });

describe('primeiro atendimento do chamado (RN-27, D3)', () => {
  it('o check-in mais cedo entre as OS da lista do chamado e as que apontam para ele', () => {
    const tasks = [task('1', '15:00'), task('2', '14:00', '77'), task('3', '13:00', '88'), task('4', '13:00')];
    expect(changedFirstAttendances([ticket({ linkedTaskIds: ['1', '9'] })], tasks)).toEqual([{ id: 't', firstAt: at('14:00') }]);
  });

  it('check-in antes da abertura não conta; na mesma hora conta; sem abertura, nada', () => {
    const tasks = [task('1', '11:59'), task('2', '12:00'), task('3', null)];
    expect(changedFirstAttendances([ticket({ linkedTaskIds: ['1', '3'] })], tasks)).toEqual([]);
    expect(changedFirstAttendances([ticket({ linkedTaskIds: ['1', '2'] })], tasks)).toEqual([{ id: 't', firstAt: at('12:00') }]);
    expect(changedFirstAttendances([ticket({ linkedTaskIds: ['2'], openedAt: null })], tasks)).toEqual([]);
  });

  it('só o que mudou: igual fica de fora, e o que perdeu a OS volta a ficar sem atendimento', () => {
    const same = ticket({ id: 'same', linkedTaskIds: ['1'], firstAt: at('15:00') });
    const lost = ticket({ id: 'lost', sourceId: '78', firstAt: at('15:00') });
    expect(changedFirstAttendances([same, lost], [task('1', '15:00')])).toEqual([{ id: 'lost', firstAt: null }]);
  });
});
