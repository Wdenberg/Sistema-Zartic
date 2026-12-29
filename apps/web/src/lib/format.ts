/**
 * Datas nas telas (ADR-013 §2.2, `lib/`). A API devolve datas em UTC (ISO-8601, `SPEC.md` §8.1). As telas mostram no
 * fuso da empresa, o mesmo das telas legadas: todo mundo vê a mesma hora, qualquer que seja o fuso do computador.
 */
export const APP_TIME_ZONE = 'America/Recife';

const DATE_TIME = new Intl.DateTimeFormat('pt-BR', { timeZone: APP_TIME_ZONE, dateStyle: 'short', timeStyle: 'short' });

/** `2026-12-02T20:46:00.000Z` → `02/12/2026, 17:46`. Vazio ou inválido → `—`. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : DATE_TIME.format(date);
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` → milissegundos da meia-noite UTC daquele dia; `null` se a data não existir (`2026-02-30`). */
function utcDay(day: string): number | null {
  const match = DAY.exec(day);
  if (!match) return null;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(year, month - 1, date);
  const check = new Date(ms);
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === date ? ms : null;
}

/** Diferença entre o relógio de `timeZone` e o UTC naquele instante (Recife: −3 h). */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const wallClock = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return wallClock - Math.floor(instant / 1000) * 1000;
}

/** Meia-noite do dia `YYYY-MM-DD` no fuso dado, em ISO-8601 UTC. `null` se a data for inválida. */
export function dayStartIso(day: string, timeZone = APP_TIME_ZONE): string | null {
  const midnight = utcDay(day);
  if (midnight === null) return null;
  // Duas passadas: o deslocamento é o do instante procurado, que pode estar do outro lado de uma troca de horário.
  let instant = midnight - zoneOffsetMs(midnight, timeZone);
  instant = midnight - zoneOffsetMs(instant, timeZone);
  return new Date(instant).toISOString();
}

/**
 * Período de dias inteiros (`YYYY-MM-DD`, os dois inclusivos, como a pessoa escolhe na tela) → `from` inclusivo e `to`
 * exclusivo em ISO-8601, o formato dos filtros de período da API. Dia vazio ou inválido fica de fora; a API confere a
 * ordem e responde 400 no campo `from`.
 */
export function dayRangeIso(fromDay: string, untilDay: string, timeZone = APP_TIME_ZONE): { from?: string; to?: string } {
  const range: { from?: string; to?: string } = {};
  const from = fromDay ? dayStartIso(fromDay, timeZone) : null;
  if (from) range.from = from;
  const until = untilDay ? utcDay(untilDay) : null;
  if (until !== null) {
    const next = new Date(until + 86_400_000).toISOString().slice(0, 10);
    const to = dayStartIso(next, timeZone);
    if (to) range.to = to;
  }
  return range;
}

const INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

/** Relógio de parede de um instante no fuso dado, em partes numéricas. */
function wallClock(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return { year: part('year'), month: part('month'), day: part('day'), hour: part('hour'), minute: part('minute') };
}

/**
 * Instante da API (ISO-8601) → valor de um `<input type="datetime-local">` no fuso da empresa (`2026-12-02T17:46`),
 * para a pessoa ver e corrigir a hora de Recife, qualquer que seja o fuso do computador. Vazio ou inválido → `''`.
 */
export function toZonedInput(iso: string | null | undefined, timeZone = APP_TIME_ZONE): string {
  if (!iso) return '';
  const instant = Date.parse(iso);
  if (!Number.isFinite(instant)) return '';
  const { year, month, day, hour, minute } = wallClock(instant, timeZone);
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

/**
 * Valor de um `<input type="datetime-local">`, lido como hora do fuso da empresa → instante em ISO-8601 UTC, como a
 * API grava. Vazio → `null`; data ou hora que não existe (`2026-02-30T10:00`) → `undefined`, para quem chama avisar.
 */
export function fromZonedInput(value: string, timeZone = APP_TIME_ZONE): string | null | undefined {
  const text = value.trim();
  if (!text) return null;
  const match = INPUT.exec(text);
  if (!match) return undefined;
  const [year, month, day, hour, minute] = match.slice(1, 6).map(Number) as [number, number, number, number, number];
  if (hour > 23 || minute > 59 || utcDay(text.slice(0, 10)) === null) return undefined;
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Duas passadas, como em `dayStartIso`: o deslocamento é o do instante procurado.
  let instant = wall - zoneOffsetMs(wall, timeZone);
  instant = wall - zoneOffsetMs(instant, timeZone);
  return new Date(instant).toISOString();
}
