// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../app/App.tsx';
import { json } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { AuditEntry } from '../api.ts';
import { ADMIN_VIEW, fakeAudit, fakeUser, ME_ID, stubAdminApi } from '../test-utils.ts';

/** Histórico de alterações (RF-13): lista paginada, filtros na API, 400 no campo do período e estado vazio. */

beforeAll(installDialogPolyfill);
beforeEach(() => setBrowserPath('/login'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
afterAll(() => setBrowserPath('/'));

const isAudit = (request: Request, url: URL) => request.method === 'GET' && url.pathname === '/api/admin/audit';
const auditPage = (items: AuditEntry[], nextCursor: string | null = null) => json(200, { items, nextCursor });
const auditQueries = (sent: Request[]) =>
  sent.filter((request) => new URL(request.url).pathname === '/api/admin/audit').map((request) => Object.fromEntries(new URL(request.url).searchParams));

describe('histórico de alterações', () => {
  it('lista as alterações com ação, registro, quem fez, quando e o que mudou', async () => {
    stubAdminApi(ADMIN_VIEW, (request, url) =>
      isAudit(request, url)
        ? auditPage([
            fakeAudit({
              action: 'user.updated',
              before: { name: 'Ana', permissions: { customers: 'view' } },
              after: { name: 'Ana Souza', permissions: { customers: 'edit' } },
            }),
            fakeAudit({ action: 'service_account.created', entityType: 'service_account', actorType: 'system', actorId: null, actorName: null, after: { name: 'Importador' } }),
          ])
        : undefined,
    );
    renderAt('/admin/auditoria', <AppRoutes />);

    const list = await screen.findByRole('region', { name: 'Histórico de alterações' });
    const [first, second] = within(list).getAllByRole('group');
    expect(first?.querySelector('summary')?.textContent).toBe('Usuário alterado · Ana SouzaPessoa Fictícia · 02/12/2026, 17:46');
    expect(within(first!).getByText('Ana → Ana Souza')).toBeTruthy();
    expect(within(first!).getByText('Visualizar → Visualizar e editar')).toBeTruthy();
    expect(within(first!).getByText('req-auditoria')).toBeTruthy();
    expect(second?.querySelector('summary')?.textContent).toContain('Conta de serviço criada · Importador');
    expect(second?.querySelector('summary')?.textContent).toContain('Sistema');
    expect(within(second!).queryByRole('link', { name: /^Ver só o que/ })).toBeNull();
    // O filtro por quem fez: link no detalhe da alteração.
    fireEvent.click(within(first!).getByRole('link', { name: 'Ver só o que Pessoa Fictícia fez' }));
    expect(await screen.findByText('Mostrando só o que uma pessoa fez.')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(`/admin/auditoria?actorId=${ME_ID}`);
    expect(screen.getByRole('link', { name: 'Histórico de alterações' }).getAttribute('aria-current')).toBe('page');
  });

  it('filtros vão para a API: ação e período em dias inteiros (from inclusivo, to exclusivo) no fuso da empresa', async () => {
    const sent = stubAdminApi(ADMIN_VIEW, (request, url) => (isAudit(request, url) ? auditPage([]) : undefined));
    renderAt('/admin/auditoria', <AppRoutes />);
    expect(await screen.findByText('Nenhuma alteração encontrada.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Ação'), { target: { value: 'user.suspended' } });
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));

    expect(await screen.findByText('Ajuste ou limpe os filtros.')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/admin/auditoria?action=user.suspended&from=2026-12-01&until=2026-12-31');
    expect(auditQueries(sent)).toEqual([
      {},
      { action: 'user.suspended', from: '2026-12-01T03:00:00.000Z', to: '2027-01-01T03:00:00.000Z' },
    ]);
  });

  it('400 no período: a mensagem da API no campo "De"', async () => {
    stubAdminApi(ADMIN_VIEW, (request, url) => {
      if (!isAudit(request, url)) return undefined;
      return json(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dados inválidos. Revise os campos destacados.',
          details: { fields: [{ field: 'querystring.from', message: 'O início do período precisa ser anterior ao fim.' }] },
          requestId: 'req-400',
        },
      });
    });
    renderAt('/admin/auditoria?from=2026-12-31&until=2026-12-01', <AppRoutes />);

    const message = await screen.findByText('O início do período precisa ser anterior ao fim.');
    const from = screen.getByLabelText('De');
    expect(from.getAttribute('aria-invalid')).toBe('true');
    expect(from.getAttribute('aria-describedby')).toBe(message.id);
    expect(screen.getByRole('alert').textContent).toContain('Dados inválidos. Revise os campos destacados.');
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
  });

  it('"Histórico" do cartão abre a trilha só daquele usuário; "Mostrar tudo" tira o filtro', async () => {
    const user = fakeUser({ name: 'Ana Analista' });
    const sent = stubAdminApi(ADMIN_VIEW, (request, url) => {
      if (request.method === 'GET' && url.pathname === '/api/admin/users') return json(200, { items: [user], nextCursor: null });
      if (isAudit(request, url)) return auditPage([fakeAudit({ entityId: user.id, after: { name: 'Ana Analista' } })]);
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await screen.findByRole('article', { name: 'Ana Analista' })).getByRole('link', { name: 'Histórico' }));

    expect(await screen.findByText('Mostrando só o histórico de um registro.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar tudo' }));
    await screen.findByRole('button', { name: 'Filtrar' });

    await vi.waitFor(() => expect(auditQueries(sent)).toEqual([{ entityType: 'user', entityId: user.id }, {}]));
    expect(screen.queryByText('Mostrando só o histórico de um registro.')).toBeNull();
  });

  it('"Carregar mais" segue o cursor', async () => {
    const sent = stubAdminApi(ADMIN_VIEW, (request, url) => {
      if (!isAudit(request, url)) return undefined;
      return url.searchParams.get('cursor') ? auditPage([fakeAudit({ action: 'user.invited' })]) : auditPage([fakeAudit()], 'proxima');
    });
    renderAt('/admin/auditoria', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Usuário convidado')).toBeTruthy();
    expect(auditQueries(sent)).toEqual([{}, { cursor: 'proxima' }]);
  });
});
