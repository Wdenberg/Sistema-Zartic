import { wallTimeToUtc, zonedWallTime } from './time-zone.js';

/** Expediente e prazo do primeiro atendimento (RN-35). Usado pelo relatório e pela sincronização dos chamados. */

const HOUR = 3_600_000;
const FIXED_HOLIDAYS = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);
const pad = (n: number) => String(n).padStart(2, '0');

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), como na versão Sites. */
function easter(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return { month: Math.floor((h + l - 7 * m + 114) / 31), day: ((h + l - 7 * m + 114) % 31) + 1 };
}

/** Feriado nacional fixo ou Sexta-feira Santa, no dia local. */
export function isHoliday(year: number, month: number, day: number): boolean {
  if (FIXED_HOLIDAYS.has(`${pad(month)}-${pad(day)}`)) return true;
  const e = easter(year);
  const goodFriday = new Date(Date.UTC(year, e.month - 1, e.day - 2));
  return goodFriday.getUTCMonth() + 1 === month && goodFriday.getUTCDate() === day;
}

/** Hora local `hour` do dia (com transbordo de dia/mês) no fuso. */
function localDate(year: number, month: number, day: number, hour: number, timeZone: string): number {
  const d = new Date(Date.UTC(year, month - 1, day));
  return wallTimeToUtc({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour }, timeZone).getTime();
}

/**
 * Prazo em horas de expediente: seg–sex 8h–18h, sábado 9h–17h, domingo e feriado 10h–16h (versão Sites).
 */
export function businessDeadline(startMs: number, hours: number, timeZone: string): number {
  let cursor = startMs;
  let remaining = hours * HOUR;
  for (let n = 0; n < 400 && remaining > 0; n++) {
    const p = zonedWallTime(cursor, timeZone);
    const special = isHoliday(p.year, p.month, p.day) || p.weekday === 0;
    const open = special ? 10 : p.weekday === 6 ? 9 : 8;
    const close = special ? 16 : p.weekday === 6 ? 17 : 18;
    const start = localDate(p.year, p.month, p.day, open, timeZone);
    const end = localDate(p.year, p.month, p.day, close, timeZone);
    if (cursor < start) cursor = start;
    if (cursor >= end) {
      cursor = localDate(p.year, p.month, p.day + 1, 0, timeZone);
      continue;
    }
    const available = end - cursor;
    if (remaining <= available) return cursor + remaining;
    remaining -= available;
    cursor = localDate(p.year, p.month, p.day + 1, 0, timeZone);
  }
  throw new Error('business_deadline_not_found');
}

/** Prazo do primeiro atendimento: emergencial = 4 horas de expediente; normal = 48 horas corridas. */
export function firstDeadline(demandMs: number, emergency: boolean, timeZone: string): number {
  return emergency ? businessDeadline(demandMs, 4, timeZone) : demandMs + 48 * HOUR;
}
