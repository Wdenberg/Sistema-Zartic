// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, unwrap } from '../api/client.ts';
import { GENERIC_MESSAGE, NETWORK_MESSAGE, toApiError } from '../api/errors.ts';
import { setBrowserPath } from '../test/render.tsx';
import { stubApi } from '../test/api-stub.ts';
import { ErrorNotice, Notice } from './ErrorNotice.tsx';

beforeEach(() => setBrowserPath('/login'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const detailsCode = (container: HTMLElement) => container.querySelector('details code')?.textContent ?? null;

describe('aviso de erro (ADR-013 §2.4)', () => {
  it('mostra a message da API e, em "detalhes", o requestId; nunca o código interno nem o corpo da resposta', () => {
    const error = toApiError(
      409,
      { error: { code: 'REVISION_CONFLICT', message: 'Este registro mudou em outra sessão.', details: { field: 'revision' }, requestId: 'req-do-envelope' } },
      'srv-id',
    );

    const { container } = render(<ErrorNotice error={error} />);

    expect(screen.getByRole('alert').querySelector('p')?.textContent).toBe('Este registro mudou em outra sessão.');
    expect(container.querySelector('summary')?.textContent).toBe('Detalhes');
    expect(detailsCode(container)).toBe('req-do-envelope');
    for (const hidden of ['REVISION_CONFLICT', 'revision', 'srv-id', '409']) expect(container.textContent).not.toContain(hidden);
  });

  it('NETWORK_ERROR: mostra o id que o cliente mandou no X-Request-Id', async () => {
    const sent = stubApi(() => Promise.reject(new TypeError('Failed to fetch')));

    const error = await unwrap(api.GET('/api/auth/me')).catch((e: unknown) => e);
    const { container } = render(<ErrorNotice error={error} />);

    const sentId = sent[0]?.headers.get('X-Request-Id');
    expect(sentId).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
    expect(screen.getByText(NETWORK_MESSAGE)).toBeTruthy();
    expect(detailsCode(container)).toBe(sentId);
    expect(container.textContent).not.toContain('Failed to fetch');
  });

  it('403: a mensagem fixa da API, com o código para o suporte', async () => {
    stubApi(() =>
      new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Você não tem permissão para esta operação.', details: null, requestId: 'req-403' } }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const error = await unwrap(api.GET('/api/admin/users')).catch((e: unknown) => e);
    const { container } = render(<ErrorNotice error={error} />);

    expect(screen.getByText('Você não tem permissão para esta operação.')).toBeTruthy();
    expect(detailsCode(container)).toBe('req-403');
    expect(container.textContent).not.toContain('FORBIDDEN');
  });

  it('erro de programa: a mensagem genérica, sem "detalhes", sem stack nem texto técnico', () => {
    const { container } = render(<ErrorNotice error={new TypeError("Cannot read properties of undefined (reading 'x')")} />);

    expect(screen.getByText(GENERIC_MESSAGE)).toBeTruthy();
    expect(container.querySelector('details')).toBeNull();
    expect(container.textContent).not.toMatch(/TypeError|Cannot read|at /);
  });

  it('a tela pode trocar a mensagem (429 no login) e o requestId continua em "detalhes"', () => {
    const error = toApiError(429, { error: { code: 'RATE_LIMITED', message: 'Texto da API.', details: null, requestId: 'req-429' } }, null);

    const { container } = render(<ErrorNotice error={error} message="Mensagem própria." />);

    expect(screen.getByText('Mensagem própria.')).toBeTruthy();
    expect(container.textContent).not.toContain('Texto da API.');
    expect(detailsCode(container)).toBe('req-429');
  });

  it('Notice sem requestId não mostra "detalhes"', () => {
    const { container } = render(<Notice message="Aviso." requestId={null} />);
    expect(container.querySelector('details')).toBeNull();
  });
});
