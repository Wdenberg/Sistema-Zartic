import { isPeriod, periodOf } from '../../lib/period.ts';
import type { ReportPeriod } from './api.ts';

/**
 * Período do relatório na tela (RF-40): um mês (competência) ou um intervalo de dias, os dois inclusivos. As regras são
 * as da API (`docs/spec/relatorios.md`, "Período"), conferidas antes de consultar: período que a API recusaria não
 * vira requisição, e a tela mostra a mesma mensagem que ela daria.
 */

export type PeriodMode = 'month' | 'range';

export const PeriodMessages = {
  invalid: 'Período inválido.',
  order: 'O fim do período deve ser posterior ao início.',
  length: 'O período pode ter no máximo 12 meses.',
} as const;

const DAY = /^20\d{2}-\d{2}-\d{2}$/;

/** Dia `20AA-MM-DD` que existe no calendário, como a API aceita. */
export function isReportDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** `2026-02` → `{ from: '2026-02-01', to: '2026-02-28' }`. */
export function monthRange(month: string): ReportPeriod {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** O último dia permitido para um período que começa em `start`: 12 meses menos um dia (a regra da API). */
export function lastAllowedDay(start: string): string {
  const [y, m, d] = start.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1 + 12, d) - 86_400_000).toISOString().slice(0, 10);
}

/** O problema do intervalo, com a mensagem da API, ou `null` se ela o aceitaria. */
export function periodProblem({ from, to }: ReportPeriod): string | null {
  if (!isReportDay(from) || !isReportDay(to)) return PeriodMessages.invalid;
  if (to < from) return PeriodMessages.order;
  if (to > lastAllowedDay(from)) return PeriodMessages.length;
  return null;
}

/** O intervalo é exatamente um mês inteiro? Então a tela o mostra como competência. */
export function wholeMonth({ from, to }: ReportPeriod): string | null {
  const month = from.slice(0, 7);
  if (!isPeriod(month)) return null;
  const range = monthRange(month);
  return range.from === from && range.to === to ? month : null;
}

export type PeriodSelection = { mode: PeriodMode; period: ReportPeriod };

/**
 * O período da URL (ADR-013 §2.5: só datas, que não identificam ninguém): `?month=AAAA-MM`, ou `?from&to` para o
 * intervalo. Sem nada aproveitável, o mês corrente no fuso da empresa. Um intervalo inválido continua na tela, para a
 * pessoa ver a mensagem e corrigir; ele só não vira consulta.
 */
export function selectionOf(params: URLSearchParams, now: Date): PeriodSelection {
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  if (from || to) return { mode: 'range', period: { from, to } };
  const month = params.get('month') ?? '';
  return { mode: 'month', period: monthRange(isPeriod(month) ? month : periodOf(now)) };
}
