/**
 * Hora "de parede" (sem fuso) ↔ instante UTC num fuso IANA, só com `Intl` (sem dependência).
 * O Auvo devolve datas como `2026-10-03T08:00:00`, na hora local da conta; a API grava `timestamptz`
 * e responde em UTC (AGENTS §4.1). O fuso vem de `AUVO_TIMEZONE`.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** Diferença (ms) entre a hora local do fuso e o UTC no instante dado. */
function offsetAt(epochMs: number, timeZone: string): number {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(epochMs))) parts[part.type] = Number(part.value);
  const localAsUtc = Date.UTC(parts.year ?? 0, (parts.month ?? 1) - 1, parts.day ?? 1, parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0);
  return localAsUtc - (epochMs - (((epochMs % 1000) + 1000) % 1000));
}

export interface WallTime {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  hour?: number;
  minute?: number;
  second?: number;
  millisecond?: number;
}

/** Instante UTC da hora local informada no fuso. */
export function wallTimeToUtc(t: WallTime, timeZone: string): Date {
  const guess = Date.UTC(t.year, t.month - 1, t.day, t.hour ?? 0, t.minute ?? 0, t.second ?? 0, t.millisecond ?? 0);
  const first = offsetAt(guess, timeZone);
  const second = offsetAt(guess - first, timeZone);
  // Perto de uma troca de horário de verão o deslocamento muda: a segunda leitura corrige.
  return new Date(guess - (first === second ? first : second));
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?$/;
const WITH_ZONE = /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:?\d{2})$/i;

/** Data existente no calendário (rejeita 2026-02-30, mês 13...). */
function isRealDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * Data ISO-8601 → instante. Com fuso explícito (`Z`, `-03:00`), respeita o fuso dela; sem fuso, é hora local
 * de `timeZone`. Texto vazio, fora do formato ou data inexistente → `null`.
 */
export function parseZonedDateTime(text: string, timeZone: string): Date | null {
  const value = text.trim();
  const m = LOCAL.exec(value);
  if (m) {
    const [year, month, day, hour, minute, second] = [m[1], m[2], m[3], m[4], m[5], m[6]].map((v) => Number(v ?? 0)) as [number, number, number, number, number, number];
    if (!isRealDate(year, month, day) || hour > 23 || minute > 59 || second > 59) return null;
    const millisecond = Number((m[7] ?? '').padEnd(3, '0').slice(0, 3));
    return wallTimeToUtc({ year, month, day, hour, minute, second, millisecond }, timeZone);
  }
  if (!WITH_ZONE.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

/** `YYYY-MM-DD` → início do dia (00:00) no fuso. A data deve ter sido validada antes. */
export function startOfDay(date: string, timeZone: string): Date {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return wallTimeToUtc({ year, month, day }, timeZone);
}

/** `YYYY-MM-DD` → início do dia seguinte no fuso: limite exclusivo de um intervalo que inclui `date`. */
export function startOfNextDay(date: string, timeZone: string): Date {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return wallTimeToUtc({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() }, timeZone);
}

/** Data e hora locais do instante no fuso, com o dia da semana (0 = domingo). */
export function zonedWallTime(epochMs: number, timeZone: string): Required<Omit<WallTime, 'millisecond'>> & { weekday: number } {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(epochMs))) parts[part.type] = Number(part.value);
  const year = parts.year ?? 0;
  const month = parts.month ?? 1;
  const day = parts.day ?? 1;
  return { year, month, day, hour: parts.hour ?? 0, minute: parts.minute ?? 0, second: parts.second ?? 0, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}
