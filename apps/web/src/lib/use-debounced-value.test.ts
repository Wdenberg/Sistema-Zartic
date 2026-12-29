// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDebouncedValue } from './use-debounced-value.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('devolve o valor novo só depois de 300 ms sem mudar; cada mudança recomeça a contagem', () => {
  const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value), { initialProps: { value: '' } });

  rerender({ value: 'a' });
  act(() => {
    vi.advanceTimersByTime(299);
  });
  expect(result.current).toBe('');

  rerender({ value: 'ab' });
  act(() => {
    vi.advanceTimersByTime(299);
  });
  expect(result.current).toBe('');

  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(result.current).toBe('ab');
});
