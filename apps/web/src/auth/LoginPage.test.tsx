// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NETWORK_MESSAGE } from '../api/errors.ts';
import { apiError, deferred, fakeMe, json, noContent, pathOf, stubApi } from '../test/api-stub.ts';
import { renderAt, setBrowserPath } from '../test/render.tsx';
import { LOGOUT_FAILED_MESSAGE, LoginPage } from './LoginPage.tsx';
import { TOO_MANY_ATTEMPTS_MESSAGE } from './session.ts';

const loginBody = { user: fakeMe([]).user, csrfToken: 'csrf-do-login', accessExpiresAt: '2026-12-13T12:15:00.000Z' };
const noSession = () => apiError(401, 'UNAUTHENTICATED', 'Sessão não encontrada.');

beforeEach(() => setBrowserPath('/login'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderLogin(path: string) {
  const navigate = vi.fn<(url: string) => void>();
  renderAt(path, <LoginPage navigate={navigate} />);
  return navigate;
}

async function submit(email = 'pessoa@empresa.invalid', password = 'uma senha de teste') {
  fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

describe('/login', () => {
  it('sem sessão: formulário com rótulos e autocomplete do navegador, sem aviso', async () => {
    stubApi(() => noSession());
    renderLogin('/login');

    const email = await screen.findByLabelText('E-mail');
    const password = screen.getByLabelText('Senha');
    expect(email.getAttribute('autocomplete')).toBe('username');
    expect(email.getAttribute('type')).toBe('email');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    expect(password.getAttribute('type')).toBe('password');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('erro de credencial: botão desabilitado durante o envio e depois a mensagem da API com o requestId', async () => {
    const answer = deferred<Response>();
    const sent = stubApi((request) => (pathOf(request) === '/api/auth/login' ? answer.promise : noSession()));
    const navigate = renderLogin('/login');

    await submit();
    const button = (await screen.findByRole('button', { name: 'Entrando…' })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    answer.resolve(apiError(401, 'UNAUTHENTICATED', 'E-mail ou senha inválidos.', 'req-login'));

    expect(await screen.findByText('E-mail ou senha inválidos.')).toBeTruthy();
    expect(screen.getByRole('alert').querySelector('details code')?.textContent).toBe('req-login');
    expect((screen.getByRole('button', { name: 'Entrar' }) as HTMLButtonElement).disabled).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    const login = sent.find((r) => pathOf(r) === '/api/auth/login');
    await expect(login?.json()).resolves.toEqual({ email: 'pessoa@empresa.invalid', password: 'uma senha de teste' });
  });

  it('429: mensagem própria, com o requestId em "detalhes"', async () => {
    stubApi((request) =>
      pathOf(request) === '/api/auth/login' ? apiError(429, 'RATE_LIMITED', 'Muitas requisições.', 'req-429') : noSession(),
    );
    renderLogin('/login');

    await submit();

    expect(await screen.findByText(TOO_MANY_ATTEMPTS_MESSAGE)).toBeTruthy();
    expect(screen.queryByText('Muitas requisições.')).toBeNull();
    expect(screen.getByRole('alert').querySelector('details code')?.textContent).toBe('req-429');
  });

  it('falha de rede: a mensagem de conexão com o id que o cliente mandou', async () => {
    const sent = stubApi((request) => (pathOf(request) === '/api/auth/login' ? Promise.reject(new TypeError('Failed to fetch')) : noSession()));
    renderLogin('/login');

    await submit();

    expect(await screen.findByText(NETWORK_MESSAGE)).toBeTruthy();
    const sentId = sent.find((r) => pathOf(r) === '/api/auth/login')?.headers.get('X-Request-Id');
    expect(screen.getByRole('alert').querySelector('details code')?.textContent).toBe(sentId);
  });

  it.each([
    ['/login?next=%2F%23%2Fcustomers', '/#/customers'],
    ['/login?next=%2Fquestionarios%2Fresponder%3Fvaga%3D1', '/questionarios/responder?vaga=1'],
    ['/login?next=https%3A%2F%2Foutro.invalid%2F', '/'],
    ['/login?next=%2F%2Foutro.invalid', '/'],
    ['/login', '/'],
  ])('login ok em %s: navegação completa para %s', async (path, target) => {
    stubApi((request) => (pathOf(request) === '/api/auth/login' ? json(200, loginBody) : noSession()));
    const navigate = renderLogin(path);

    await submit();

    await waitFor(() => expect(navigate).toHaveBeenCalledWith(target));
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('com sessão válida, segue para o next sem pedir senha (volta do forward_auth)', async () => {
    const sent = stubApi(() => json(200, fakeMe(['home:view'])));
    const navigate = renderLogin('/login?next=%2Fquestionarios%2Fresponder');

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/questionarios/responder'));
    expect(screen.queryByLabelText('Senha')).toBeNull();
    expect(sent.map(pathOf)).toEqual(['/api/auth/me']);
  });

  it('o /me falhou por outro motivo: o formulário e o aviso com o código', async () => {
    stubApi(() => apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-me'));
    renderLogin('/login');

    expect(await screen.findByLabelText('E-mail')).toBeTruthy();
    expect(screen.getByText('Erro interno. Tente novamente.')).toBeTruthy();
    expect(screen.getByRole('alert').querySelector('details code')?.textContent).toBe('req-me');
  });

  it('saída não confirmada: não segue sozinho para o app, mostra o aviso e deixa sair de novo', async () => {
    const sent = stubApi((request) => (pathOf(request) === '/api/auth/logout' ? noContent() : json(200, fakeMe(['home:view']))));
    const navigate = renderLogin('/login?saida=erro&id=req-saida-123');

    expect(await screen.findByText(LOGOUT_FAILED_MESSAGE)).toBeTruthy();
    expect(screen.getByRole('alert').querySelector('details code')?.textContent).toBe('req-saida-123');
    expect(sent).toEqual([]);
    expect(navigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Tentar sair novamente' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
    expect(sent.map(pathOf)).toEqual(['/api/auth/logout']);
  });

  it('saída não confirmada com id fora do formato: o aviso sem "detalhes"', async () => {
    stubApi(() => noSession());
    renderLogin('/login?saida=erro&id=%3Cscript%3E');

    expect(await screen.findByText(LOGOUT_FAILED_MESSAGE)).toBeTruthy();
    expect(screen.getByRole('alert').querySelector('details')).toBeNull();
  });
});
