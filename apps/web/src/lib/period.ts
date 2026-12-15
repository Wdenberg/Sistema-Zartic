import { APP_TIME_ZONE } from './format.ts';

/**
 * Competências (`YYYY-MM`, `docs/spec/auvo-atendimentos.md`): o mês da sincronização e dos relatórios. A API aceita de
 * `2000-01` a `2099-12` (`20YY-MM`); o mês corrente é o do fuso da empresa, como nas telas legadas.
 */
export const PERIOD_PATTERN = /^20\d{2}-(0[1-9]|1[0-2])$/;

/** Menor competência oferecida na tela, a mesma do legado. */
export const FIRST_PERIOD = '2020-01';

export function isPeriod(value: string): boolean {
  return PERIOD_PATTERN.test(value);
}

/** A competência de um instante no fuso dado: 23h de 31/12 em Recife ainda é dezembro. */
export function periodOf(instant: Date, timeZone = APP_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(instant);
  const part = (type: 'year' | 'month') => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}`;
}

const LABEL = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'long', year: 'numeric' });

/** `2026-11` → `novembro de 2026`. Valor fora do formato volta como veio. */
export function periodLabel(period: string): string {
  if (!isPeriod(period)) return period;
  const [year, month] = period.split('-').map(Number) as [number, number];
  return LABEL.format(new Date(Date.UTC(year, month - 1, 15)));
}
