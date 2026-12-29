// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../api/client.ts';
import { apiError, fakeMe, json, noContent, pathOf, stubApi } from '../test/api-stub.ts';
import { renderAt, setBrowserPath } from '../test/render.tsx';
import { AppRoutes } from './App.tsx';
import { UserMenu } from './UserMenu.tsx';

const OVERVIEW = {
  generatedAt: '2026-12-21T12:00:00.000Z',
  customers: { active: 3 },
  operations: { period: '2026-12', tasks: 5, tickets: 2 },
  sync: { failed: 0 },
  processes: null,
};

/** API do shell: o `/me` com os escopos, a visão geral, os artigos e, para o resto, uma lista vazia. */
function stubShell(scopes: string[]) {
  return stubApi((request) => {
    const path = pathOf(request);
    if (path === '/api/auth/me') return json(200, fakeMe(scopes));
    if (path === '/api/overview') return json(200, OVERVIEW);
    if (path === '/api/articles') return json(200, { items: [] });
    return json(200, { items: [], nextCursor: null });
  });
}

let ended: ReturnType<typeof vi.fn<(event: unknown) => void>>;
let stopListening: () => void;
beforeEach(() => {
  setBrowserPath('/login');
  ended = vi.fn<(event: unknown) => void>();
  stopListening = onSessionEnded(ended);
});
afterEach(() => {
  cleanup();
  stopListening();
  vi.unstubAllGlobals();
});
afterAll(() => setBrowserPath('/'));

describe('bootstrap e shell', () => {
  it('menu por escopo: só os módulos com <módulo>:view; a visão geral abre na área de conteúdo', async () => {
    stubShell(['articles:edit', 'articles:view', 'home:view']);
    renderAt('/', <AppRoutes />);

    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect([...nav.querySelectorAll('a')].map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
      ['Visão geral', '/'],
      ['Artigos 360', '/articles'],
    ]);
    expect(screen.queryByText('Administração')).toBeNull();
    const heading = await screen.findByRole('heading', { name: 'Uma visão de toda a operação.' });
    expect(heading.closest('main')?.id).toBe('main');
    expect(screen.getByRole('link', { name: 'Visão geral' }).getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('.crumb strong')?.textContent).toBe('Visão geral');
  });

  it('a página atual vem do caminho: item ativo e trilha', async () => {
    stubShell(['articles:view', 'home:view']);
    renderAt('/articles', <AppRoutes />);
    await screen.findByRole('heading', { name: 'Artigos 360' });

    expect(screen.getByRole('link', { name: 'Artigos 360' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Visão geral' }).getAttribute('aria-current')).toBeNull();
    expect(document.querySelector('.crumb strong')?.textContent).toBe('Artigos 360');
  });

  it('401: "Sua sessão terminou", sem desenhar o shell; quem navega é o listener do cliente', async () => {
    stubApi(() => apiError(401, 'UNAUTHENTICATED', 'Sessão não encontrada.'));
    renderAt('/', <AppRoutes />);

    expect(await screen.findByText('Sua sessão terminou.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Entrar novamente' })).toBeTruthy();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('403: "Você não tem permissão para esta operação." com o código, sem encerrar a sessão', async () => {
    const sent = stubApi(() => apiError(403, 'FORBIDDEN', 'Você não tem permissão para esta operação.', 'req-403'));
    renderAt('/', <AppRoutes />);

    expect(await screen.findByText('Você não tem permissão para esta operação.')).toBeTruthy();
    expect(screen.getByRole('alert').querySelector('details code')?.textContent).toBe('req-403');
    expect(ended).not.toHaveBeenCalled();
    expect(sent.map(pathOf)).toEqual(['/api/auth/me']);
  });

  it('erro do servidor no bootstrap: aviso com o código e nova tentativa que abre o shell', async () => {
    let fail = true;
    stubApi(() => (fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-500') : json(200, fakeMe(['home:view']))));
    renderAt('/', <AppRoutes />);

    expect(await screen.findByText('Erro interno. Tente novamente.')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByRole('navigation', { name: 'Principal' })).toBeTruthy();
  });
});

describe('menu do usuário', () => {
  it('mostra nome e e-mail e sai com navegação completa para /login', async () => {
    const sent = stubApi(() => noContent());
    const navigate = vi.fn<(url: string) => void>();
    render(<UserMenu me={fakeMe(['home:view'])} navigate={navigate} />);

    const button = screen.getByRole('button', { name: 'Menu de Pessoa Fictícia' });
    // As iniciais são só visuais; o nome do botão vem do texto para leitor de tela.
    expect(button.querySelector('[aria-hidden="true"]')?.textContent).toBe('PF');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('pessoa@empresa.invalid')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
    expect(sent.map((r) => `${r.method} ${pathOf(r)}`)).toEqual(['POST /api/auth/logout']);
  });

  it('Esc fecha o menu', () => {
    render(<UserMenu me={fakeMe(['home:view'])} navigate={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Menu de Pessoa Fictícia' });
    fireEvent.click(button);

    fireEvent.keyDown(button, { key: 'Escape' });

    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('rotas (ADR-013 §2.6)', () => {
  it.each([
    ['/qualquer', '/'],
    ['/#/home', '/'],
    ['/#/articles', '/articles'],
    ['/#articles/x', '/articles'],
  ])('%s → %s', async (path, target) => {
    stubShell(['articles:view', 'home:view']);
    renderAt(path, <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(target));
  });

  it('fragmento que não é endereço antigo fica em / com a visão geral', async () => {
    stubShell(['home:view']);
    renderAt('/#main', <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Uma visão de toda a operação.' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/#main');
  });

  it.each([
    ['/#/admin', '/admin', ['admin:view', 'home:view']],
    ['/#/admin/usuarios', '/admin', ['admin:view', 'home:view']],
    ['/admin/usuarios', '/admin', ['admin:view', 'home:view']],
    // Sem a Visão geral, o início é a primeira área liberada.
    ['/', '/admin', ['admin:view']],
  ])('%s → %s (escopos %j)', async (path, target, scopes) => {
    stubShell(scopes);
    renderAt(path, <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(target));
    expect(await screen.findByRole('heading', { name: 'Usuários e permissões' })).toBeTruthy();
  });

  it('sem nenhuma área liberada: "Área sem permissão" em /, sem link e sem chamar a API', async () => {
    const sent = stubShell([]);
    renderAt('/', <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Ir para uma área autorizada' })).toBeNull();
    expect(sent.map(pathOf)).toEqual(['/api/auth/me']);
  });

  it('menu: cada item aponta para o caminho do módulo, e a visão geral para /', async () => {
    stubShell(['admin:view', 'home:view']);
    renderAt('/admin', <AppRoutes />);

    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect([...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/', '/admin']);
    expect(screen.getByRole('link', { name: 'Administração' }).getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('.crumb strong')?.textContent).toBe('Administração');
  });

  it('/#/admin sem admin:view: vai para /admin e mostra "Área sem permissão", sem chamar a Administração', async () => {
    const sent = stubShell(['customers:view', 'home:view']);
    renderAt('/#/admin', <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/admin');
    expect(sent.map(pathOf)).toEqual(['/api/auth/me']);
  });

  it('/#/recruitment vai para /recruitment', async () => {
    stubApi((request) =>
      pathOf(request) === '/api/auth/me'
        ? json(200, fakeMe(['home:view', 'recruitment:view']))
        : pathOf(request) === '/api/recruitment/candidates/summary'
          ? json(200, { total: 0, stable: 0, directOperations: 0, distancePending: 0 })
          : pathOf(request) === '/api/recruitment/settings'
            ? json(200, { Olinda: '', Paiva: '', radiusKm: 10, revision: null, updatedAt: null })
            : pathOf(request) === '/api/recruitment/questionnaires'
              ? json(200, { items: [] })
              : json(200, { items: [], nextCursor: null }),
    );
    renderAt('/#/recruitment', <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/recruitment'));
    expect(await screen.findByRole('heading', { name: 'Encontre quem combina com a operação.' })).toBeTruthy();
  });

  it('/#/processes vai para /processes', async () => {
    stubApi((request) =>
      pathOf(request) === '/api/auth/me'
        ? json(200, fakeMe(['home:view', 'processes:view']))
        : pathOf(request) === '/api/processes/catalog'
          ? json(200, { templates: [], indicators: [] })
          : pathOf(request) === '/api/processes/summary'
            ? json(200, { runs: 0, steps: { open: 0, unassigned: 0, late: 0, completed: 0, completedWithOriginalDue: 0, completedOnTime: 0 }, hours: 0 })
            : json(200, { items: [], nextCursor: null }),
    );
    renderAt('/#/processes', <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/processes'));
    expect(await screen.findByRole('heading', { name: 'Processos e prazos' })).toBeTruthy();
  });

  it('/#/reports vai para /reports', async () => {
    stubApi(() => json(200, fakeMe(['home:view', 'reports:view'])));
    renderAt('/#/reports', <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/reports'));
    expect(await screen.findByRole('heading', { name: 'Relatórios técnicos' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Relatórios mensais' }).getAttribute('href')).toBe('/reports');
  });
});
