// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, deferred, json, noContent } from '../../../test/api-stub.ts';
import { installDialogPolyfill, stubClipboard } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { User } from '../api.ts';
import { presetMatrix, setLevel } from '../permissions.ts';
import { ADMIN_EDIT, ADMIN_VIEW, calls, fakeUser, ME_ID, stubAdminApi } from '../test-utils.ts';

/**
 * Tela de usuários (F04, ADR-013 §2.8): estados de carga, vazio e erro; filtro e paginação na API; ações por escopo;
 * convite com link para copiar; 400 virando erro de campo; 409 com recarregar sem perder o texto; 403 sem sair.
 */

beforeAll(installDialogPolyfill);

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

const owner = fakeUser({ name: 'Dona Proprietária', role: 'owner', permissions: presetMatrix('admin') });
const self = fakeUser({ id: ME_ID, name: 'Pessoa Fictícia', permissions: presetMatrix('admin') });
const analyst = fakeUser({ name: 'Ana Analista', permissions: presetMatrix('analyst'), lastLoginAt: '2026-12-02T20:46:00.000Z' });
const invited = fakeUser({ name: 'Bruno Convidado', status: 'invited' });
const suspended = fakeUser({ name: 'Carla Suspensa', status: 'suspended' });
const everyone = [analyst, invited, suspended, owner, self];

const page = (items: User[], nextCursor: string | null = null) => json(200, { items, nextCursor });
const isList = (request: Request, url: URL) => request.method === 'GET' && url.pathname === '/api/admin/users';
const card = (name: string) => screen.findByRole('article', { name });
const dialog = (name: string) => screen.findByRole('dialog', { name });

describe('lista', () => {
  it('carregando, depois os cartões com situação, perfil, áreas e último acesso', async () => {
    const response = deferred<Response>();
    stubAdminApi(ADMIN_EDIT, (request, url) => (isList(request, url) ? response.promise : undefined));
    renderAt('/admin', <AppRoutes />);

    expect(await screen.findByText('Carregando usuários…')).toBeTruthy();
    response.resolve(page(everyone));

    const ana = await card('Ana Analista');
    expect(within(ana).getByText('Ativo')).toBeTruthy();
    expect(within(ana).getByText('Analista de relatórios')).toBeTruthy();
    expect(within(ana).getByText('5 áreas visíveis · 2 com edição')).toBeTruthy();
    expect(within(ana).getByText('Último acesso em 02/12/2026, 17:46')).toBeTruthy();
    expect(within(await card('Bruno Convidado')).getByText('Aguardando o aceite do convite')).toBeTruthy();
    expect(within(await card('Carla Suspensa')).getByText('Suspenso')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Administração' }).getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('.crumb strong')?.textContent).toBe('Administração');
  });

  it('a situação vai para a API (e para a URL); vazio com filtro orienta a trocar o filtro', async () => {
    const sent = stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (!isList(request, url)) return undefined;
      return page(url.searchParams.get('status') === 'invited' ? [invited] : []);
    });
    renderAt('/admin?status=suspended', <AppRoutes />);

    expect(await screen.findByText('Nenhum usuário nesta situação.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'invited' } });

    expect(await card('Bruno Convidado')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/admin?status=invited');
    expect(calls(sent)).toEqual(['GET /api/admin/users?status=suspended', 'GET /api/admin/users?status=invited']);
  });

  it('erro ao carregar: a mensagem com o código em "Detalhes" e nova tentativa', async () => {
    let fail = true;
    stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (!isList(request, url)) return undefined;
      return fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-500') : page([analyst]);
    });
    renderAt('/admin', <AppRoutes />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Erro interno. Tente novamente.');
    expect(alert.querySelector('details code')?.textContent).toBe('req-500');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));

    expect(await card('Ana Analista')).toBeTruthy();
  });

  it('"Carregar mais" pede a página seguinte pelo cursor e some na última', async () => {
    const sent = stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (!isList(request, url)) return undefined;
      return url.searchParams.get('cursor') === 'pagina-2' ? page([suspended]) : page([analyst], 'pagina-2');
    });
    renderAt('/admin', <AppRoutes />);
    await card('Ana Analista');

    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));

    expect(await card('Carla Suspensa')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
    expect(calls(sent)).toEqual(['GET /api/admin/users', 'GET /api/admin/users?cursor=pagina-2']);
  });
});

describe('ações por escopo', () => {
  it('só admin:view: sem convidar nem editar; "Ver permissões" abre a matriz só para leitura', async () => {
    stubAdminApi(ADMIN_VIEW, (request, url) => (isList(request, url) ? page(everyone) : undefined));
    renderAt('/admin', <AppRoutes />);
    const ana = await card('Ana Analista');

    expect(screen.queryByRole('button', { name: /Convidar usuário/ })).toBeNull();
    for (const name of ['Editar', 'Suspender', 'Reativar', 'Novo link', 'Cancelar convite']) expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.click(within(ana).getByRole('button', { name: 'Ver permissões' }));

    const view = await dialog('Permissões do usuário');
    expect(within(view).getByText('Seu acesso à Administração é só de consulta.')).toBeTruthy();
    expect((within(view).getByLabelText('Editar Relatórios mensais') as HTMLInputElement).checked).toBe(true);
    expect((within(view).getByLabelText('Editar Relatórios mensais') as HTMLInputElement).disabled).toBe(true);
    expect(within(view).queryByRole('button', { name: 'Salvar alterações' })).toBeNull();
  });

  it('fechar a janela (botão, Esc) devolve o foco ao botão que a abriu', async () => {
    stubAdminApi(ADMIN_VIEW, (request, url) => (isList(request, url) ? page(everyone) : undefined));
    renderAt('/admin', <AppRoutes />);
    const opener = within(await card('Ana Analista')).getByRole('button', { name: 'Ver permissões' });

    for (const close of ['botão', 'Esc'] as const) {
      opener.focus();
      fireEvent.click(opener);
      const view = await dialog('Permissões do usuário');
      expect(view.contains(document.activeElement)).toBe(true);
      if (close === 'botão') fireEvent.click(within(view).getByRole('button', { name: 'Fechar' }));
      else fireEvent(view, new Event('cancel', { cancelable: true }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.activeElement).toBe(opener);
    }
  });

  it('com admin:edit: o proprietário (RN-03) e o próprio usuário (RN-04) ficam sem ações', async () => {
    stubAdminApi(ADMIN_EDIT, (request, url) => (isList(request, url) ? page(everyone) : undefined));
    renderAt('/admin', <AppRoutes />);

    const dona = await card('Dona Proprietária');
    expect(within(dona).getByText('Proprietário')).toBeTruthy();
    expect(within(dona).queryByRole('button', { name: 'Editar' })).toBeNull();
    const me = await card('Pessoa Fictícia');
    expect(within(me).getByText('(você)')).toBeTruthy();
    expect(within(me).queryByRole('button', { name: 'Suspender' })).toBeNull();
    fireEvent.click(within(me).getByRole('button', { name: 'Ver permissões' }));
    expect(within(await dialog('Permissões do usuário')).getByText(/Você não altera o próprio acesso/)).toBeTruthy();

    expect(within(await card('Ana Analista')).getByRole('button', { name: 'Suspender' })).toBeTruthy();
    expect(within(await card('Bruno Convidado')).getByRole('button', { name: 'Cancelar convite' })).toBeTruthy();
    expect(within(await card('Carla Suspensa')).getByRole('button', { name: 'Reativar' })).toBeTruthy();

    // O nome repete em todo cartão; a descrição diz de quem é o botão (leitor de tela).
    expect(screen.getByRole('button', { name: 'Suspender', description: 'Ana Analista' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancelar convite', description: 'Bruno Convidado' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Histórico', description: 'Carla Suspensa' })).toBeTruthy();
  });

  it('sem admin:view: área sem permissão e nenhuma chamada da Administração', async () => {
    const sent = stubAdminApi(['customers:view', 'home:view'], () => page(everyone));
    renderAt('/admin', <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir para uma área autorizada' }).getAttribute('href')).toBe('/');
    expect(calls(sent)).toEqual([]);
  });

  it('403 numa ação que a tela ofereceu: a mensagem da API, sem encerrar a sessão', async () => {
    stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([analyst]);
      if (request.method === 'PATCH') return apiError(403, 'FORBIDDEN', 'Você não tem permissão para esta operação.', 'req-403');
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Suspender' }));
    fireEvent.click(within(await dialog('Suspender usuário')).getByRole('button', { name: 'Confirmar suspensão' }));

    const alert = await within(await dialog('Suspender usuário')).findByRole('alert');
    expect(alert.textContent).toContain('Você não tem permissão para esta operação.');
    expect(alert.querySelector('details code')?.textContent).toBe('req-403');
    expect(ended).not.toHaveBeenCalled();
  });
});

describe('convite', () => {
  it('envia nome, e-mail e matriz; mostra o link para copiar e atualiza a lista', async () => {
    const clipboard = stubClipboard();
    const created = fakeUser({ name: 'Diana Nova', email: 'diana@empresa.invalid', status: 'invited' });
    const url = 'http://localhost:3000/convite#token=token-ficticio';
    const sent = stubAdminApi(ADMIN_EDIT, (request, requestUrl) => {
      if (isList(request, requestUrl)) return page([analyst]);
      if (request.method === 'POST' && requestUrl.pathname === '/api/admin/users/invitations') {
        return json(201, { user: created, invitation: { url, expiresAt: '2026-12-05T20:46:00.000Z' } });
      }
      return undefined;
    });
    const { client } = renderAt('/admin', <AppRoutes />);
    await card('Ana Analista');

    fireEvent.click(screen.getByRole('button', { name: /Convidar usuário/ }));
    const form = await dialog('Convidar usuário');
    fireEvent.change(within(form).getByLabelText('Nome completo'), { target: { value: 'Diana Nova' } });
    fireEvent.change(within(form).getByLabelText('E-mail'), { target: { value: 'diana@empresa.invalid' } });
    fireEvent.change(within(form).getByLabelText('Perfil de permissões'), { target: { value: 'viewer' } });
    fireEvent.click(within(form).getByLabelText('Editar Clientes'));
    expect((within(form).getByLabelText('Perfil de permissões') as HTMLSelectElement).value).toBe('custom');
    fireEvent.click(within(form).getByRole('button', { name: 'Convidar e gerar link' }));

    const link = await dialog('Convite criado');
    expect((within(link).getByLabelText('Link de convite') as HTMLInputElement).value).toBe(url);
    expect(within(link).getByText(/até 05\/12\/2026, 17:46/)).toBeTruthy();
    fireEvent.click(within(link).getByRole('button', { name: 'Copiar link' }));
    expect(await within(link).findByText('Copiado.')).toBeTruthy();
    expect(clipboard).toHaveBeenCalledWith(url);

    const invite = sent.find((request) => request.method === 'POST');
    expect(await invite?.json()).toEqual({
      name: 'Diana Nova',
      email: 'diana@empresa.invalid',
      permissions: { ...presetMatrix('viewer'), customers: 'edit' },
    });
    fireEvent.click(within(link).getByRole('button', { name: 'Concluir' }));
    expect(await screen.findByText('Convite criado para Diana Nova.')).toBeTruthy();
    await waitFor(() => expect(calls(sent).filter((call) => call === 'GET /api/admin/users')).toHaveLength(2));
    // O link de uso único não fica no cache depois que a janela fecha (gcTime: 0).
    await waitFor(() => expect(JSON.stringify(client.getMutationCache().getAll().map((mutation) => mutation.state))).not.toContain('token-ficticio'));
  });

  it('400: as mensagens da API em cada campo, com o formulário aberto', async () => {
    stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([analyst]);
      if (request.method === 'POST') {
        return json(400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Dados inválidos. Revise os campos destacados.',
            details: {
              fields: [
                { field: 'body.name', message: 'Informe o nome.' },
                { field: 'body.email', message: 'Informe um e-mail válido.' },
                { field: 'body.permissions.home', message: 'Visão geral é somente leitura.' },
              ],
            },
            requestId: 'req-400',
          },
        });
      }
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    await card('Ana Analista');
    fireEvent.click(screen.getByRole('button', { name: /Convidar usuário/ }));
    const form = await dialog('Convidar usuário');
    fireEvent.click(within(form).getByRole('button', { name: 'Convidar e gerar link' }));

    expect(await within(form).findByText('Informe o nome.')).toBeTruthy();
    const name = within(form).getByLabelText('Nome completo');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(name);
    expect(document.getElementById(name.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Informe o nome.');
    expect(within(form).getByLabelText('E-mail').getAttribute('aria-invalid')).toBe('true');
    expect(within(form).getByText('Visão geral é somente leitura.')).toBeTruthy();
    expect(within(form).getByRole('alert').textContent).toContain('Dados inválidos. Revise os campos destacados.');
  });
});

describe('edição e concorrência', () => {
  it('409: mantém o texto digitado, recarrega a versão atual e salva com a revision nova', async () => {
    const otherSession = { ...analyst, name: 'Ana da Outra Sessão', revision: 2 };
    let patches = 0;
    const sent = stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([url.searchParams.get('limit') === '100' ? otherSession : analyst]);
      if (request.method === 'PATCH') {
        patches += 1;
        if (patches === 1) return apiError(409, 'REVISION_CONFLICT', 'O registro foi alterado por outra pessoa.', 'req-409');
        return json(200, { ...otherSession, name: 'Ana Souza', revision: 3 });
      }
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Editar' }));
    const form = await dialog('Editar usuário e permissões');
    fireEvent.change(within(form).getByLabelText('Nome completo'), { target: { value: 'Ana Souza' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));

    const alert = await within(form).findByRole('alert');
    expect(alert.textContent).toContain('Este registro mudou em outra sessão.');
    expect((within(form).getByLabelText('Nome completo') as HTMLInputElement).value).toBe('Ana Souza');
    fireEvent.click(within(alert).getByRole('button', { name: 'Recarregar' }));

    expect(await within(form).findByText(/Versão atual carregada/)).toBeTruthy();
    expect((within(form).getByLabelText('Nome completo') as HTMLInputElement).value).toBe('Ana Souza');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));

    expect(await screen.findByText('Alterações de Ana Souza salvas.')).toBeTruthy();
    const bodies = await Promise.all(sent.filter((request) => request.method === 'PATCH').map((request) => request.json()));
    expect(bodies.map((body: { revision: number; name: string }) => [body.revision, body.name])).toEqual([
      [1, 'Ana Souza'],
      [2, 'Ana Souza'],
    ]);
    expect(calls(sent)).toContain('GET /api/admin/users?limit=100');
  });

  it('409 e "Descartar minhas alterações": volta para a versão da outra sessão', async () => {
    const otherSession = { ...analyst, name: 'Ana da Outra Sessão', revision: 2 };
    stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([url.searchParams.get('limit') === '100' ? otherSession : analyst]);
      if (request.method === 'PATCH') return apiError(409, 'REVISION_CONFLICT', 'O registro foi alterado por outra pessoa.');
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Editar' }));
    const form = await dialog('Editar usuário e permissões');
    fireEvent.change(within(form).getByLabelText('Nome completo'), { target: { value: 'Rascunho' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Recarregar' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Descartar minhas alterações' }));

    expect((within(form).getByLabelText('Nome completo') as HTMLInputElement).value).toBe('Ana da Outra Sessão');
  });

  it('409 com permissões retiradas na outra sessão: "Recarregar" não as devolve, e o aviso diz o que mudou', async () => {
    const theirs = { ...analyst, revision: 2, permissions: setLevel(setLevel(presetMatrix('analyst'), 'records', 'view'), 'reports', 'view') };
    let patches = 0;
    const sent = stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([url.searchParams.get('limit') === '100' ? theirs : analyst]);
      if (request.method === 'PATCH') {
        patches += 1;
        if (patches === 1) return apiError(409, 'REVISION_CONFLICT', 'O registro foi alterado por outra pessoa.');
        return json(200, { ...theirs, name: 'Ana Souza', revision: 3 });
      }
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Editar' }));
    const form = await dialog('Editar usuário e permissões');
    fireEvent.change(within(form).getByLabelText('Nome completo'), { target: { value: 'Ana Souza' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Recarregar' }));

    const notice = await within(form).findByText(/Versão atual carregada/);
    expect(notice.textContent).toBe(
      'Versão atual carregada. Mudaram na outra sessão: Atendimentos e Relatórios mensais. O que você não alterou mostra a versão atual. Revise e salve, ou descarte as suas alterações.',
    );
    expect((within(form).getByLabelText('Editar Atendimentos') as HTMLInputElement).checked).toBe(false);
    expect((within(form).getByLabelText('Nome completo') as HTMLInputElement).value).toBe('Ana Souza');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));

    expect(await screen.findByText('Alterações de Ana Souza salvas.')).toBeTruthy();
    const bodies: unknown[] = await Promise.all(sent.filter((request) => request.method === 'PATCH').map((request) => request.json()));
    expect(bodies).toEqual([
      { revision: 1, name: 'Ana Souza' },
      { revision: 2, name: 'Ana Souza' },
    ]);
  });

  it('sem mudança, salvar fica desabilitado; o PATCH leva só o que mudou', async () => {
    const changed = setLevel(presetMatrix('analyst'), 'customers', 'edit');
    const sent = stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([analyst]);
      if (request.method === 'PATCH') return json(200, { ...analyst, revision: 2, permissions: changed });
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Editar' }));
    const form = await dialog('Editar usuário e permissões');
    const save = within(form).getByRole('button', { name: 'Salvar alterações' }) as HTMLButtonElement;

    expect(save.disabled).toBe(true);
    fireEvent.click(within(form).getByLabelText('Editar Clientes'));
    expect(save.disabled).toBe(false);
    fireEvent.click(save);

    expect(await screen.findByText('Alterações de Ana Analista salvas.')).toBeTruthy();
    expect(await sent.find((request) => request.method === 'PATCH')?.json()).toEqual({ revision: 1, permissions: changed });
  });

  it('o que a pessoa digita enquanto "Recarregar" corre não se perde', async () => {
    const reloaded = deferred<Response>();
    let lists = 0;
    stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) {
        lists += 1;
        return url.searchParams.get('limit') === '100' ? reloaded.promise : page([analyst]);
      }
      if (request.method === 'PATCH') return apiError(409, 'REVISION_CONFLICT', 'O registro foi alterado por outra pessoa.');
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Editar' }));
    const form = await dialog('Editar usuário e permissões');
    fireEvent.change(within(form).getByLabelText('Nome completo'), { target: { value: 'Ana Souza' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Recarregar' }));
    await waitFor(() => expect(lists).toBeGreaterThan(1));

    fireEvent.change(within(form).getByLabelText('Nome completo'), { target: { value: 'Ana Souza Lima' } });
    fireEvent.click(within(form).getByLabelText('Editar Clientes'));
    reloaded.resolve(page([{ ...analyst, revision: 2 }]));

    await within(form).findByText(/Versão atual carregada/);
    expect((within(form).getByLabelText('Nome completo') as HTMLInputElement).value).toBe('Ana Souza Lima');
    expect((within(form).getByLabelText('Editar Clientes') as HTMLInputElement).checked).toBe(true);
  });

  it('409 quando a outra sessão fez a mesma mudança: o aviso diz que não há o que salvar', async () => {
    stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([url.searchParams.get('limit') === '100' ? { ...analyst, name: 'Ana Souza', revision: 2 } : analyst]);
      if (request.method === 'PATCH') return apiError(409, 'REVISION_CONFLICT', 'O registro foi alterado por outra pessoa.');
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Editar' }));
    const form = await dialog('Editar usuário e permissões');
    fireEvent.change(within(form).getByLabelText('Nome completo'), { target: { value: 'Ana Souza' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Recarregar' }));

    const notice = await within(form).findByText(/Versão atual carregada/);
    expect(notice.textContent).toBe(
      'Versão atual carregada. Mudou na outra sessão: Nome. O que você não alterou mostra a versão atual. Ela já tem as suas alterações; não há o que salvar.',
    );
    expect(within(form).queryByRole('button', { name: 'Descartar minhas alterações' })).toBeNull();
    expect((within(form).getByRole('button', { name: 'Salvar alterações' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('409 e o usuário não existe mais: avisa e não deixa salvar', async () => {
    stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page(url.searchParams.get('limit') === '100' ? [] : [invited]);
      if (request.method === 'PATCH') return apiError(409, 'REVISION_CONFLICT', 'O registro foi alterado por outra pessoa.');
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Bruno Convidado')).getByRole('button', { name: 'Editar' }));
    const form = await dialog('Editar usuário e permissões');
    fireEvent.change(within(form).getByLabelText('Nome completo'), { target: { value: 'Bruno Renomeado' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Recarregar' }));

    expect(await within(form).findByText(/Este usuário não existe mais/)).toBeTruthy();
    expect((within(form).getByRole('button', { name: 'Salvar alterações' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('situação e convite pendente', () => {
  it('suspender envia a revision e o status; reativar volta para active', async () => {
    const sent = stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([analyst, suspended]);
      if (request.method === 'PATCH' && url.pathname.endsWith(analyst.id)) return json(200, { ...analyst, status: 'suspended', revision: 2 });
      if (request.method === 'PATCH') return json(200, { ...suspended, status: 'active', revision: 2 });
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Suspender' }));
    fireEvent.click(within(await dialog('Suspender usuário')).getByRole('button', { name: 'Confirmar suspensão' }));
    expect(await screen.findByText('Ana Analista foi suspenso.')).toBeTruthy();

    fireEvent.click(within(await card('Carla Suspensa')).getByRole('button', { name: 'Reativar' }));
    fireEvent.click(within(await dialog('Reativar usuário')).getByRole('button', { name: 'Confirmar reativação' }));
    expect(await screen.findByText('Carla Suspensa foi reativado.')).toBeTruthy();

    const patches = sent.filter((request) => request.method === 'PATCH');
    expect(await Promise.all(patches.map((request) => request.json()))).toEqual([
      { revision: 1, status: 'suspended' },
      { revision: 1, status: 'active' },
    ]);
  });

  it('409 na suspensão: recarrega e, se já estiver suspenso, só deixa fechar', async () => {
    stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([url.searchParams.get('limit') === '100' ? { ...analyst, status: 'suspended', revision: 2 } : analyst]);
      if (request.method === 'PATCH') return apiError(409, 'REVISION_CONFLICT', 'O registro foi alterado por outra pessoa.');
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Suspender' }));
    const confirm = await dialog('Suspender usuário');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirmar suspensão' }));
    fireEvent.click(await within(confirm).findByRole('button', { name: 'Recarregar' }));

    expect(await within(confirm).findByText(/a situação já é a que você pediu/)).toBeTruthy();
    expect(within(confirm).queryByRole('button', { name: 'Confirmar suspensão' })).toBeNull();
  });

  it('409 na suspensão com a pessoa ainda ativa: recarrega e confirma com a revision nova', async () => {
    let patches = 0;
    const sent = stubAdminApi(ADMIN_EDIT, (request, url) => {
      if (isList(request, url)) return page([url.searchParams.get('limit') === '100' ? { ...analyst, revision: 2 } : analyst]);
      if (request.method === 'PATCH') {
        patches += 1;
        if (patches === 1) return apiError(409, 'REVISION_CONFLICT', 'O registro foi alterado por outra pessoa.');
        return json(200, { ...analyst, status: 'suspended', revision: 3 });
      }
      return undefined;
    });
    renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Ana Analista')).getByRole('button', { name: 'Suspender' }));
    const confirm = await dialog('Suspender usuário');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirmar suspensão' }));
    fireEvent.click(await within(confirm).findByRole('button', { name: 'Recarregar' }));
    expect(await within(confirm).findByText('Versão atual carregada. Confira e confirme de novo.')).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirmar suspensão' }));

    expect(await screen.findByText('Ana Analista foi suspenso.')).toBeTruthy();
    const bodies: unknown[] = await Promise.all(sent.filter((request) => request.method === 'PATCH').map((request) => request.json()));
    expect(bodies).toEqual([
      { revision: 1, status: 'suspended' },
      { revision: 2, status: 'suspended' },
    ]);
  });

  it('novo link: POST sem corpo e a janela com o link; cancelar convite: DELETE', async () => {
    const url = 'http://localhost:3000/convite#token=outro-token-ficticio';
    const sent = stubAdminApi(ADMIN_EDIT, (request, requestUrl) => {
      if (isList(request, requestUrl)) return page([invited]);
      if (request.method === 'POST') return json(201, { invitation: { url, expiresAt: '2026-12-05T20:46:00.000Z' } });
      if (request.method === 'DELETE') return noContent();
      return undefined;
    });
    const { client } = renderAt('/admin', <AppRoutes />);
    fireEvent.click(within(await card('Bruno Convidado')).getByRole('button', { name: 'Novo link' }));
    fireEvent.click(within(await dialog('Gerar novo link de convite')).getByRole('button', { name: 'Gerar novo link' }));
    const link = await dialog('Novo link de convite');
    expect((within(link).getByLabelText('Link de convite') as HTMLInputElement).value).toBe(url);
    fireEvent.click(within(link).getByRole('button', { name: 'Concluir' }));
    await waitFor(() => expect(JSON.stringify(client.getMutationCache().getAll().map((mutation) => mutation.state))).not.toContain('outro-token-ficticio'));

    fireEvent.click(within(await card('Bruno Convidado')).getByRole('button', { name: 'Cancelar convite' }));
    const cancel = await dialog('Cancelar convite');
    fireEvent.click(within(cancel).getByRole('button', { name: 'Cancelar convite' }));
    expect(await screen.findByText('Convite de Bruno Convidado cancelado.')).toBeTruthy();
    // O cartão sai da lista; o foco vai para o aviso, e não para o <body>.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText('Convite de Bruno Convidado cancelado.').closest('[role="status"]')));

    const writes = sent.filter((request) => request.method !== 'GET');
    expect(writes.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
      `POST /api/admin/users/${invited.id}/invitations`,
      `DELETE /api/admin/users/${invited.id}`,
    ]);
    expect(await writes[0]?.text()).toBe('');
  });
});
