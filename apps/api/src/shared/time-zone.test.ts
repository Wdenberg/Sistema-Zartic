import { describe, expect, it } from 'vitest';
import { isValidTimeZone, parseZonedDateTime, startOfDay, startOfNextDay, wallTimeToUtc } from './time-zone.js';

const SP = 'America/Sao_Paulo';

describe('time-zone', () => {
  it('valida nomes IANA', () => {
    expect(isValidTimeZone(SP)).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('America/Nao_Existe')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });

  it('hora local sem fuso → UTC pelo fuso informado', () => {
    expect(parseZonedDateTime('2026-10-03T08:00:00', SP)?.toISOString()).toBe('2026-10-03T11:00:00.000Z');
    expect(parseZonedDateTime('2026-10-03 22:30', SP)?.toISOString()).toBe('2026-10-04T01:30:00.000Z');
    expect(parseZonedDateTime('2026-10-03T08:00:00.5', SP)?.toISOString()).toBe('2026-10-03T11:00:00.500Z');
    expect(parseZonedDateTime('2026-10-03', SP)?.toISOString()).toBe('2026-10-03T03:00:00.000Z');
    expect(parseZonedDateTime('2026-10-03T08:00:00', 'UTC')?.toISOString()).toBe('2026-10-03T08:00:00.000Z');
  });

  it('respeita fuso explícito', () => {
    expect(parseZonedDateTime('2026-10-03T08:00:00Z', SP)?.toISOString()).toBe('2026-10-03T08:00:00.000Z');
    expect(parseZonedDateTime('2026-10-03T08:00:00-05:00', SP)?.toISOString()).toBe('2026-10-03T13:00:00.000Z');
  });

  it('horário de verão antigo de São Paulo (−02:00 em jan/2018)', () => {
    expect(parseZonedDateTime('2018-01-15T12:00:00', SP)?.toISOString()).toBe('2018-01-15T14:00:00.000Z');
  });

  it('texto inválido, vazio ou data inexistente → null', () => {
    for (const value of ['', '   ', 'ontem', '03/10/2026 08:00', '2026-02-30T08:00:00', '2026-13-01', '2026-10-03T24:00:00', '2026-10-03T08:00:00+99']) {
      expect(parseZonedDateTime(value, SP), value).toBeNull();
    }
  });

  it('início do dia e do dia seguinte no fuso', () => {
    expect(startOfDay('2026-12-31', SP).toISOString()).toBe('2026-12-31T03:00:00.000Z');
    expect(startOfNextDay('2026-12-31', SP).toISOString()).toBe('2027-01-01T03:00:00.000Z');
    expect(startOfNextDay('2028-02-28', SP).toISOString()).toBe('2028-02-29T03:00:00.000Z');
    expect(wallTimeToUtc({ year: 2026, month: 1, day: 1 }, 'UTC').toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });
});
