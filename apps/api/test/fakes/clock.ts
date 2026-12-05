/** Relógio controlável para testes determinísticos (sem horário real, sem sleep). */
export interface FakeClock {
  (): Date;
  set(date: Date | string): void;
  advance(ms: number): void;
  advanceSeconds(seconds: number): void;
}

export function fakeClock(start: Date | string = '2026-12-02T12:00:00.000Z'): FakeClock {
  let now = new Date(start);
  const clock = (() => new Date(now)) as FakeClock;
  clock.set = (date) => {
    now = new Date(date);
  };
  clock.advance = (ms) => {
    now = new Date(now.getTime() + ms);
  };
  clock.advanceSeconds = (seconds) => clock.advance(seconds * 1000);
  return clock;
}
