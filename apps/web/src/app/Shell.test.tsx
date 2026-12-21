// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../api/client.ts';
import { LEGACY_MISSING_MESSAGE, type LegacyMount } from '../legacy/LegacyHost.tsx';
import { installLegacySessionBridge } from '../legacy/session-bridge.ts';
import { apiError, fakeMe, json, noContent, pathOf, stubApi } from '../test/api-stub.ts';
import { renderAt, setBrowserPath } from '../test/render.tsx';
import { AppRoutes } from './App.tsx';
import { UserMenu } from './UserMenu.tsx';

beforeAll(() => installLegacySessionBridge(window));

/** Função de montagem do legado simulada: guarda o contêiner, o `onPage` e o que a ponte tinha na hora da montagem. */
function stubLegacyMount() {
  const unmount = vi.fn();
  const calls: { container: HTMLElement; onPage: (page: string) => void; scopes: readonly string[] | undefined }[] = [];
  const mount = vi.fn<LegacyMount>((container, options) => {
    calls.push({ container, onPage: options.onPage, scopes: window.ZarticSession?.current()?.scopes });
    container.innerHTML = '<p>Tela legada</p>';
    return unmount;
  });
  Object.defineProperty(window, 'ZarticLegacyMount', { value: mount, configurable: true, writable: true });
  return { mount, unmount, calls };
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
  Reflect.deleteProperty(window, 'ZarticLegacyMount');
});
afterAll(() => setBrowserPath('/'));

describe('bootstrap e shell', () => {
  it('menu por escopo: só os módulos com <módulo>:view; a sessão vai para a ponte antes da montagem do legado', async () => {
    stubApi(() => json(200, fakeMe(['articles:edit', 'articles:view', 'home:view'])));
    const legacy = stubLegacyMount();
    renderAt('/', <AppRoutes />);

    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect([...nav.querySelectorAll('a')].map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
      ['Visão geral', '/#/home'],
      ['Artigos 360', '/#/articles'],
    ]);
    expect(screen.queryByText('Administração')).toBeNull();

    expect(legacy.mount).toHaveBeenCalledTimes(1);
    expect(legacy.calls[0]?.scopes).toEqual(['articles:edit', 'articles:view', 'home:view']);
    expect(legacy.calls[0]?.container.textContent).toBe('Tela legada');
    expect(legacy.calls[0]?.container.closest('main')?.id).toBe('main');
  });

  it('a página atual vem do legado: item ativo e trilha', async () => {
    stubApi(() => json(200, fakeMe(['articles:view', 'home:view'])));
    const legacy = stubLegacyMount();
    renderAt('/', <AppRoutes />);
    await screen.findByRole('navigation', { name: 'Principal' });

    act(() => legacy.calls[0]?.onPage('articles'));

    expect(screen.getByRole('link', { name: 'Artigos 360' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Visão geral' }).getAttribute('aria-current')).toBeNull();
    expect(document.querySelector('.crumb strong')?.textContent).toBe('Artigos 360');
  });

  it('sair do shell desmonta o legado', async () => {
    stubApi(() => json(200, fakeMe(['home:view'])));
    const legacy = stubLegacyMount();
    const view = renderAt('/', <AppRoutes />);
    await screen.findByRole('navigation', { name: 'Principal' });

    view.unmount();

    expect(legacy.unmount).toHaveBeenCalledTimes(1);
  });

  it('sem a função de montagem (script legado não carregou): aviso em PT-BR', async () => {
    stubApi(() => json(200, fakeMe(['home:view'])));
    renderAt('/', <AppRoutes />);

    expect(await screen.findByText(LEGACY_MISSING_MESSAGE)).toBeTruthy();
  });

  it('401: "Sua sessão terminou", sem desenhar o shell; quem navega é o listener do cliente', async () => {
    stubApi(() => apiError(401, 'UNAUTHENTICATED', 'Sessão não encontrada.'));
    const legacy = stubLegacyMount();
    renderAt('/', <AppRoutes />);

    expect(await screen.findByText('Sua sessão terminou.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Entrar novamente' })).toBeTruthy();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(legacy.mount).not.toHaveBeenCalled();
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
    stubLegacyMount();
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
    expect(button.textContent).toBe('PF');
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
  const emptyList = () => json(200, { items: [], nextCursor: null });

  it.each([
    ['/articles', '/#/articles'],
    ['/qualquer', '/'],
  ])('%s → %s (módulo ainda não migrado: a tela é a legada)', async (path, target) => {
    stubApi(() => json(200, fakeMe(['home:view'])));
    stubLegacyMount();
    renderAt(path, <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(target));
  });

  it.each([
    // Com Visão geral liberada, o início seria o legado: só o redirecionamento do fragmento leva a /admin.
    ['/#/admin', '/admin', ['admin:view', 'home:view']],
    ['/#/admin/usuarios', '/admin', ['admin:view', 'home:view']],
    ['/admin/usuarios', '/admin', ['admin:view', 'home:view']],
    // Com só a Administração liberada, o início é ela.
    ['/', '/admin', ['admin:view']],
  ])('%s → %s (Administração migrada; escopos %j)', async (path, target, scopes) => {
    stubApi((request) => (pathOf(request) === '/api/auth/me' ? json(200, fakeMe(scopes)) : emptyList()));
    const legacy = stubLegacyMount();
    renderAt(path, <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(target));
    expect(await screen.findByRole('heading', { name: 'Usuários e permissões' })).toBeTruthy();
    expect(legacy.mount).not.toHaveBeenCalled();
  });

  it('menu: módulo migrado aponta para /<módulo> e marca o item e a trilha; legado aponta para /#/<módulo>', async () => {
    stubApi((request) => (pathOf(request) === '/api/auth/me' ? json(200, fakeMe(['admin:view', 'home:view'])) : emptyList()));
    stubLegacyMount();
    renderAt('/admin', <AppRoutes />);

    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect([...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/#/home', '/admin']);
    expect(screen.getByRole('link', { name: 'Administração' }).getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('.crumb strong')?.textContent).toBe('Administração');
  });

  it('/#/admin sem admin:view: vai para /admin e mostra "Área sem permissão", sem chamar a Administração', async () => {
    const sent = stubApi(() => json(200, fakeMe(['customers:view', 'home:view'])));
    const legacy = stubLegacyMount();
    renderAt('/#/admin', <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/admin');
    expect(legacy.mount).not.toHaveBeenCalled();
    expect(sent.map(pathOf)).toEqual(['/api/auth/me']);
  });

  it('/#/articles continua no legado, mesmo com os módulos migrados liberados', async () => {
    stubApi(() =>
      json(
        200,
        fakeMe(['admin:view', 'articles:view', 'customers:view', 'integrations:view', 'processes:view', 'records:view', 'recruitment:view', 'reports:view']),
      ),
    );
    const legacy = stubLegacyMount();
    renderAt('/#/articles', <AppRoutes />);

    await waitFor(() => expect(legacy.mount).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('location').textContent).toBe('/#/articles');
  });

  it('/#/recruitment (Recrutamento migrado): vai para /recruitment, sem montar o legado', async () => {
    stubApi((request) =>
      pathOf(request) === '/api/auth/me'
        ? json(200, fakeMe(['home:view', 'recruitment:view']))
        : pathOf(request) === '/api/recruitment/candidates/summary'
          ? json(200, { total: 0, stable: 0, directOperations: 0, distancePending: 0 })
          : pathOf(request) === '/api/recruitment/settings'
            ? json(200, { Olinda: '', Paiva: '', radiusKm: 10, revision: null, updatedAt: null })
            : pathOf(request) === '/api/recruitment/questionnaires'
              ? json(200, { items: [] })
              : emptyList(),
    );
    const legacy = stubLegacyMount();
    renderAt('/#/recruitment', <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/recruitment'));
    expect(await screen.findByRole('heading', { name: 'Encontre quem combina com a operação.' })).toBeTruthy();
    expect(legacy.mount).not.toHaveBeenCalled();
  });

  it('/#/processes (Processos migrado): vai para /processes, sem montar o legado', async () => {
    stubApi((request) =>
      pathOf(request) === '/api/auth/me'
        ? json(200, fakeMe(['home:view', 'processes:view']))
        : pathOf(request) === '/api/processes/catalog'
          ? json(200, { templates: [], indicators: [] })
          : pathOf(request) === '/api/processes/summary'
            ? json(200, { runs: 0, steps: { open: 0, unassigned: 0, late: 0, completed: 0, completedWithOriginalDue: 0, completedOnTime: 0 }, hours: 0 })
            : emptyList(),
    );
    const legacy = stubLegacyMount();
    renderAt('/#/processes', <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/processes'));
    expect(await screen.findByRole('heading', { name: 'Processos e prazos' })).toBeTruthy();
    expect(legacy.mount).not.toHaveBeenCalled();
  });

  it('/#/reports (Relatórios migrado): vai para /reports, sem montar o legado', async () => {
    stubApi(() => json(200, fakeMe(['home:view', 'reports:view'])));
    const legacy = stubLegacyMount();
    renderAt('/#/reports', <AppRoutes />);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/reports'));
    expect(await screen.findByRole('heading', { name: 'Relatórios técnicos' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Relatórios mensais' }).getAttribute('href')).toBe('/reports');
    expect(legacy.mount).not.toHaveBeenCalled();
  });
});
