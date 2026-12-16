// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { useSearchParam, type SetSearchParam } from './use-search-param.ts';

afterEach(cleanup);

/** A função do último desenho, como a que um evento da tela usaria. */
const latest: { set: SetSearchParam } = { set: () => undefined };
const setParam = (key: string, value: string) => latest.set(key, value);
const setParams = (changes: Record<string, string>) => latest.set(changes);

function Probe() {
  const [params, set] = useSearchParam();
  useEffect(() => {
    latest.set = set;
  }, [set]);
  const location = useLocation();
  return (
    <>
      <output data-testid="search">{location.search}</output>
      <output data-testid="kind">{params.get('kind') ?? ''}</output>
      <Link to="/records?kind=task">outra navegação</Link>
    </>
  );
}

const search = () => screen.getByTestId('search').textContent;

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Probe />
    </MemoryRouter>,
  );
}

describe('useSearchParam', () => {
  it('muda e tira um parâmetro, mantendo os outros', () => {
    renderAt('/records?kind=ticket&to=2026-11-30');
    act(() => setParam('from', '2026-11-01'));
    expect(search()).toBe('?kind=ticket&to=2026-11-30&from=2026-11-01');
    act(() => setParam('kind', ''));
    expect(search()).toBe('?to=2026-11-30&from=2026-11-01');
  });

  it('mudanças seguidas antes de o router redesenhar: nenhuma desfaz a outra', () => {
    renderAt('/records?kind=ticket');
    // Num mesmo `act`, as três partem do mesmo desenho, como cliques rápidos antes da transição terminar.
    act(() => {
      setParam('kind', '');
      setParam('from', '2026-11-25');
      setParam('to', '2026-11-26');
    });
    expect(search()).toBe('?from=2026-11-25&to=2026-11-26');
    act(() => setParam('from', ''));
    expect(search()).toBe('?to=2026-11-26');
  });

  it('várias chaves numa só mudança, depois de outra ainda não desenhada', () => {
    renderAt('/reports?customerId=c1&from=2026-10-01&to=2026-11-30');
    act(() => {
      setParam('customerId', 'c2');
      setParams({ month: '2026-11', from: '', to: '' });
    });
    expect(search()).toBe('?customerId=c2&month=2026-11');
  });

  it('outra navegação recomeça do endereço novo', () => {
    renderAt('/records?from=2026-11-25');
    act(() => setParam('to', '2026-11-26'));
    act(() => screen.getByRole('link').click());
    expect(search()).toBe('?kind=task');
    act(() => setParam('from', '2026-10-01'));
    expect(search()).toBe('?kind=task&from=2026-10-01');
  });
});
