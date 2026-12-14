// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, deferred, fakeMe, json, stubApi } from '../test/api-stub.ts';
import { renderAt, setBrowserPath } from '../test/render.tsx';
import { InvitePage, MISSING_TOKEN_MESSAGE, PASSWORD_POLICY } from './InvitePage.tsx';
import { TOO_MANY_ATTEMPTS_MESSAGE } from './session.ts';

const TOKEN = 'token-ficticio-de-convite-0123456789';
const INVALID_INVITE = 'Convite inválido ou expirado. Peça um novo convite ao administrador.';

beforeEach(() => setBrowserPath('/convite'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderInvite(token: string | null = TOKEN) {
  const navigate = vi.fn<(url: string) => void>();
  renderAt('/convite', <InvitePage navigate={navigate} token={token} />);
  return navigate;
}

function fill(password: string, confirmation = password) {
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirme a nova senha'), { target: { value: confirmation } });
  fireEvent.click(screen.getByRole('button', { name: 'Definir senha e entrar' }));
}

describe('/convite', () => {
  it('a política de senha (RNF-02) aparece antes do envio e descreve o campo', () => {
    renderInvite();

    const policy = screen.getByText(PASSWORD_POLICY);
    const password = screen.getByLabelText('Nova senha');
    expect(password.getAttribute('aria-describedby')).toBe(policy.id);
    expect(password.getAttribute('autocomplete')).toBe('new-password');
    expect(screen.getByLabelText('Confirme a nova senha').getAttribute('autocomplete')).toBe('new-password');
  });

  it('sem token no link: orienta a abrir o link completo ou pedir outro convite, sem formulário', () => {
    renderInvite(null);

    expect(screen.getByText(MISSING_TOKEN_MESSAGE)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir para o login' }).getAttribute('href')).toBe('/login');
    expect(screen.queryByLabelText('Nova senha')).toBeNull();
  });

  it.each([
    ['curta', 'curta', 'A senha precisa ter de 10 a 128 caracteres.'],
    ['uma frase de teste', 'outra frase de teste', 'As senhas não conferem. Digite a mesma senha nos dois campos.'],
  ])('confere tamanho e confirmação antes de enviar (%s)', (password, confirmation, message) => {
    const sent = stubApi(() => json(200, {}));
    renderInvite();

    fill(password, confirmation);

    expect(screen.getByRole('alert').textContent).toBe(message);
    expect(sent).toEqual([]);
  });

  it('convite expirado: a orientação da API para pedir um novo convite, com o código em "detalhes"', async () => {
    stubApi(() => apiError(400, 'VALIDATION_ERROR', INVALID_INVITE, 'req-convite'));
    const navigate = renderInvite();

    fill('uma frase de teste longa');

    expect(await screen.findByText(INVALID_INVITE)).toBeTruthy();
    expect(screen.getByRole('alert').querySelector('details code')?.textContent).toBe('req-convite');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('429: mensagem própria', async () => {
    stubApi(() => apiError(429, 'RATE_LIMITED', 'Muitas requisições.', 'req-429'));
    renderInvite();

    fill('uma frase de teste longa');

    expect(await screen.findByText(TOO_MANY_ATTEMPTS_MESSAGE)).toBeTruthy();
  });

  it('aceite: envia token e senha, desabilita o botão e entra no sistema', async () => {
    const answer = deferred<Response>();
    const sent = stubApi(() => answer.promise);
    const navigate = renderInvite();

    fill('uma frase de teste longa');
    expect(((await screen.findByRole('button', { name: 'Salvando…' })) as HTMLButtonElement).disabled).toBe(true);
    answer.resolve(json(200, { user: fakeMe([]).user, csrfToken: 'csrf-do-aceite', accessExpiresAt: '2026-12-13T12:15:00.000Z' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/'));
    await expect(sent[0]?.json()).resolves.toEqual({ token: TOKEN, password: 'uma frase de teste longa' });
    expect(new URL(sent[0]!.url).pathname).toBe('/api/auth/invitations/accept');
  });
});
