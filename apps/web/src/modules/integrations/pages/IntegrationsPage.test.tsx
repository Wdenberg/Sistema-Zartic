// @vitest-environment jsdom
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, deferred, json, stubModuleApi, validationError } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import { operationsKeys } from '../../operations/api.ts';
import type { SyncState } from '../api.ts';

/**
 * Integrações (F04, ADR-013 §2.8): estado da conexão com carga, erro e escopo; credenciais com 400 no campo, teste
 * recusado e campos sempre limpos (nada fica no cache); sincronização por etapa, com a falha de uma sem bloquear a
 * outra; conferência por competência; e o atalho para a importação de Clientes. A credencial não tem `revision` (a
 * última gravação vence, `docs/spec/auvo-atendimentos.md`), então não há 409 de concorrência; o 409 da sincronização é
 * "outra execução em andamento" e aparece na etapa.
 */

beforeAll(installDialogPolyfill);

let stopListening: () => void;
beforeEach(() => {
  setBrowserPath('/login');
  stopListening = onSessionEnded(vi.fn());
});
afterEach(() => {
  cleanup();
  stopListening();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
afterAll(() => setBrowserPath('/'));

const VIEW = ['home:view', 'integrations:view'];
const EDIT = ['home:view', 'integrations:edit', 'integrations:view'];

const STATUS = '/api/integrations/auvo';
const STATE = '/api/integrations/auvo/sync-state';

const notConfigured = { configured: false, testedAt: null };
const configured = { configured: true, testedAt: '2026-11-20T15:00:00.000Z' };

const syncState = (overrides: Partial<SyncState>): SyncState => ({
  resource: 'tasks',
  period: '2026-11',
  status: 'succeeded',
  count: 3,
  upstreamStatus: 200,
  errorMessage: null,
  startedAt: '2026-11-20T15:00:00.000Z',
  finishedAt: '2026-11-20T15:00:04.000Z',
  updatedAt: '2026-11-20T15:00:04.000Z',
  ...overrides,
});

/** Tudo o que o React Query guarda: estado das mutações (com `variables`) e dados das consultas. */
const cacheText = (client: QueryClient) =>
  JSON.stringify([client.getMutationCache().getAll().map((mutation) => mutation.state), client.getQueryCache().getAll().map((query) => query.state.data)]);

const is = (request: Request, url: URL, method: string, path: string) => request.method === method && url.pathname === path;
const dialog = (name: string) => screen.findByRole('dialog', { name });
const bodyOf = async (request: Request) => (await request.clone().json()) as unknown;

/** API de Integrações com o estado da conexão e a conferência; `extra` responde as escritas do teste. */
function stubIntegrations(
  scopes: string[],
  options: { status?: unknown; states?: () => SyncState[]; extra?: (request: Request, url: URL) => Response | undefined | Promise<Response | undefined> } = {},
) {
  return stubModuleApi(scopes, (request, url) => {
    if (is(request, url, 'GET', STATUS)) return json(200, options.status ?? notConfigured);
    if (is(request, url, 'GET', STATE)) return json(200, { items: options.states?.() ?? [] });
    return options.extra?.(request, url);
  });
}

describe('conexão com o Auvo', () => {
  it('carregando, depois "Aguardando configuração", com as ações de quem edita; menu marcado', async () => {
    const status = deferred<Response>();
    stubModuleApi(EDIT, (request, url) => {
      if (is(request, url, 'GET', STATUS)) return status.promise;
      if (is(request, url, 'GET', STATE)) return json(200, { items: [] });
      return undefined;
    });
    renderAt('/integrations', <AppRoutes />);

    expect(await screen.findByText('Conferindo a conexão…')).toBeTruthy();
    status.resolve(json(200, notConfigured));
    expect(await screen.findByText('Aguardando configuração')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Configurar Auvo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sincronizar atendimentos' })).toBeTruthy();
    expect(screen.getByText(/use "Configurar Auvo"/)).toBeTruthy();
    // Importar é de quem edita Clientes.
    expect(screen.queryByRole('link', { name: 'Importar clientes' })).toBeNull();
    const link = screen.getByRole('link', { name: 'Integrações' });
    expect(link.getAttribute('href')).toBe('/integrations');
    expect(link.getAttribute('aria-current')).toBe('page');
  });

  it('conexão testada: a data no fuso da empresa e "Atualizar conexão"', async () => {
    stubIntegrations(EDIT, { status: configured });
    renderAt('/integrations', <AppRoutes />);

    expect(await screen.findByText('Conexão testada')).toBeTruthy();
    expect(screen.getByText(/Conexão com o Auvo testada em 20\/11\/2026, 12:00\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Atualizar conexão' })).toBeTruthy();
  });

  it('só consulta (integrations:view): nenhuma ação, nenhuma instrução de configurar', async () => {
    stubIntegrations(VIEW);
    renderAt('/integrations', <AppRoutes />);

    expect(await screen.findByText('A conexão com o Auvo ainda não foi configurada.', { exact: false })).toBeTruthy();
    for (const name of ['Configurar Auvo', 'Atualizar conexão', 'Sincronizar atendimentos']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Importar clientes' })).toBeNull();
    expect(screen.getByText('Os meses aparecem aqui depois da primeira sincronização.')).toBeTruthy();
  });

  it('erro ao ler a conexão: a mensagem com o código e "Tentar novamente", que lê de novo', async () => {
    let fail = true;
    stubModuleApi(VIEW, (request, url) => {
      if (is(request, url, 'GET', STATUS)) return fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-500') : json(200, configured);
      if (is(request, url, 'GET', STATE)) return json(200, { items: [] });
      return undefined;
    });
    renderAt('/integrations', <AppRoutes />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Erro interno. Tente novamente.');
    expect(alert.querySelector('details code')?.textContent).toBe('req-500');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Conexão testada')).toBeTruthy();
  });

  it('erro ao ler a conexão, para quem edita: "Configurar Auvo" segue disponível e avisa que pode substituir uma conexão', async () => {
    stubModuleApi(EDIT, (request, url) => {
      if (is(request, url, 'GET', STATUS)) return apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.');
      if (is(request, url, 'GET', STATE)) return json(200, { items: [] });
      return undefined;
    });
    renderAt('/integrations', <AppRoutes />);

    await screen.findByRole('button', { name: 'Tentar novamente' });
    fireEvent.click(screen.getByRole('button', { name: 'Configurar Auvo' }));
    const box = await dialog('Conectar sua conta Auvo');
    expect(within(box).getByText(/A conexão nova substitui a atual só se passar no teste\./)).toBeTruthy();
  });

  it('/#/integrations vai para a tela nova; sem integrations:view, "Área sem permissão" sem chamar a API', async () => {
    stubIntegrations(VIEW);
    renderAt('/#/integrations', <AppRoutes />);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/integrations'));
    expect(await screen.findByRole('heading', { name: 'Integrações', level: 1 })).toBeTruthy();
    cleanup();

    const sent = stubIntegrations(['home:view', 'records:view']);
    renderAt('/integrations', <AppRoutes />);
    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(callsOf(sent)).toEqual([]);
  });
});

describe('credenciais', () => {
  const isPut = (request: Request, url: URL) => is(request, url, 'PUT', '/api/integrations/auvo/credentials');

  async function openForm() {
    // O botão espera o estado da conexão: só então se sabe se é configurar ou atualizar.
    await screen.findByText('Aguardando configuração');
    fireEvent.click(screen.getByRole('button', { name: 'Configurar Auvo' }));
    return dialog('Conectar sua conta Auvo');
  }

  function fill(box: HTMLElement, apiKey: string, apiToken: string) {
    fireEvent.change(within(box).getByLabelText('API Key / APP KEY'), { target: { value: apiKey } });
    fireEvent.change(within(box).getByLabelText('API Token'), { target: { value: apiToken } });
    fireEvent.click(within(box).getByRole('button', { name: 'Testar e salvar conexão' }));
  }

  it('a janela abre vazia, com campos de senha; 400 vira erro no campo, com foco, e os campos ficam limpos', async () => {
    const sent = stubIntegrations(EDIT, {
      extra: (request, url) => (isPut(request, url) ? validationError([{ field: 'body.apiKey', message: 'Preencha a API Key e o API Token.' }]) : undefined),
    });
    const { client } = renderAt('/integrations', <AppRoutes />);
    const box = await openForm();
    const key = within(box).getByLabelText('API Key / APP KEY') as HTMLInputElement;
    const token = within(box).getByLabelText('API Token') as HTMLInputElement;
    expect([key.value, token.value, key.type, token.type, key.autocomplete]).toEqual(['', '', 'password', 'password', 'new-password']);
    expect([key.getAttribute('aria-required'), token.getAttribute('aria-required')]).toEqual(['true', 'true']);

    fill(box, '   ', 'token-ficticio');

    expect(await within(box).findByText('Preencha a API Key e o API Token.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(key));
    expect(key.getAttribute('aria-invalid')).toBe('true');
    expect([key.value, token.value]).toEqual(['', '']);
    const put = sent.find((request) => request.method === 'PUT');
    expect(put && (await bodyOf(put))).toEqual({ apiKey: '   ', apiToken: 'token-ficticio' });
    // Com a janela ainda aberta, o que foi digitado não está em nenhum cache.
    expect(screen.getByRole('dialog', { name: 'Conectar sua conta Auvo' })).toBeTruthy();
    expect(cacheText(client)).not.toContain('token-ficticio');
  });

  it('teste recusado pelo Auvo (502): a mensagem na janela, e a conexão continua como estava', async () => {
    stubIntegrations(EDIT, {
      extra: (request, url) => (isPut(request, url) ? apiError(502, 'UPSTREAM_ERROR', 'O Auvo recusou a API Key ou o API Token.', 'req-502') : undefined),
    });
    const { client } = renderAt('/integrations', <AppRoutes />);
    const box = await openForm();

    fill(box, 'chave-ficticia', 'token-ficticio');

    const alert = await within(box).findByRole('alert');
    expect(alert.textContent).toContain('O Auvo recusou a API Key ou o API Token.');
    expect(alert.querySelector('details code')?.textContent).toBe('req-502');
    expect(screen.getByText('Aguardando configuração')).toBeTruthy();
    // A janela segue aberta para nova tentativa, sem guardar o que foi enviado.
    expect(cacheText(client)).not.toContain('chave-ficticia');
    expect(cacheText(client)).not.toContain('token-ficticio');
    fireEvent.click(within(box).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Fechada a janela, a mutação sai do cache (`gcTime: 0`).
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
  });

  it('sem rede: o envio não fica pausado com a credencial; sai na hora e a janela pode ser fechada', async () => {
    const sent = stubIntegrations(EDIT, {
      extra: (request, url) => (isPut(request, url) ? apiError(502, 'UPSTREAM_ERROR', 'O Auvo recusou a API Key ou o API Token.') : undefined),
    });
    renderAt('/integrations', <AppRoutes />);
    const box = await openForm();
    onlineManager.setOnline(false);
    try {
      fill(box, 'chave-ficticia', 'token-ficticio');

      expect(await within(box).findByRole('alert')).toBeTruthy();
      expect(sent.filter((request) => request.method === 'PUT')).toHaveLength(1);
      expect((within(box).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('salvas: a janela fecha, a tela avisa e mostra "Conexão testada"; o digitado não fica no cache', async () => {
    const saved = deferred<Response>();
    stubIntegrations(EDIT, { extra: (request, url) => (isPut(request, url) ? saved.promise : undefined) });
    const { client } = renderAt('/integrations', <AppRoutes />);
    const box = await openForm();

    fill(box, 'chave-ficticia', 'token-ficticio');

    // Enquanto testa, os campos e os botões ficam travados, e a janela não fecha.
    expect(await within(box).findByText('Testando a conexão com o Auvo. Pode levar alguns segundos.')).toBeTruthy();
    expect((within(box).getByRole('button', { name: 'Testando a conexão…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(box).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    expect(cacheText(client)).not.toContain('chave-ficticia');
    fireEvent.click(within(box).getByRole('button', { name: 'Fechar janela' }));
    expect(screen.getByRole('dialog', { name: 'Conectar sua conta Auvo' })).toBeTruthy();

    saved.resolve(json(200, configured));
    expect(await screen.findByText('Conexão testada e salva. Agora importe os clientes e sincronize os atendimentos.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Conexão testada')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Atualizar conexão' })).toBeTruthy();
    await waitFor(() => expect(JSON.stringify(client.getMutationCache().getAll().map((mutation) => mutation.state))).not.toContain('chave-ficticia'));
    expect(JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data))).not.toContain('token-ficticio');
  });
});

describe('sincronização', () => {
  const isSync = (request: Request, url: URL) => is(request, url, 'POST', '/api/integrations/auvo/sync');

  /** Relógio falso só para a data: o mês sugerido é o corrente no fuso da empresa. */
  function at(iso: string) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
  }

  async function start(scope?: string) {
    fireEvent.click(await screen.findByRole('button', { name: 'Sincronizar atendimentos' }));
    const box = await dialog('Sincronizar atendimentos');
    if (scope) fireEvent.change(within(box).getByLabelText('Dados a consultar'), { target: { value: scope } });
    fireEvent.click(within(box).getByRole('button', { name: 'Iniciar sincronização' }));
    return box;
  }

  it('chamados e depois visitas da competência sugerida; a falha de uma não bloqueia a outra; a conferência é relida', async () => {
    at('2026-12-01T02:00:00Z'); // 23h de 30/11 em Recife: ainda novembro.
    let synced = false;
    const sent = stubIntegrations(EDIT, {
      states: () => (synced ? [syncState({ resource: 'tasks', count: 3 }), syncState({ resource: 'tickets', status: 'failed', count: null, upstreamStatus: 401, errorMessage: 'O Auvo recusou a consulta.' })] : []),
      extra: async (request, url) => {
        if (!isSync(request, url)) return undefined;
        const { resource } = (await bodyOf(request)) as { resource: string };
        synced = true;
        return resource === 'tickets'
          ? json(502, { error: { code: 'UPSTREAM_ERROR', message: 'O Auvo recusou a consulta.', details: { resource: 'tickets', upstreamStatus: 401 }, requestId: 'req-502' } })
          : json(200, syncState({ resource: 'tasks', count: 3 }));
      },
    });
    renderAt('/integrations', <AppRoutes />);
    expect(await screen.findByText('Nenhuma competência sincronizada.')).toBeTruthy();

    const box = await start();

    expect(await within(box).findByText('Sincronização parcial · novembro de 2026')).toBeTruthy();
    const syncs = sent.filter((request) => request.method === 'POST');
    expect(await Promise.all(syncs.map(bodyOf))).toEqual([
      { resource: 'tickets', period: '2026-11' },
      { resource: 'tasks', period: '2026-11' },
    ]);
    const tickets = within(box).getByText('Chamados AuvoDesk').closest('.sync-result') as HTMLElement;
    expect(within(tickets).getByText('O Auvo recusou a consulta.')).toBeTruthy();
    expect(within(tickets).getByText('HTTP 401')).toBeTruthy();
    const tasks = within(box).getByText('Visitas / tarefas Auvo').closest('.sync-result') as HTMLElement;
    expect(within(tasks).getByText('3 registros recebidos')).toBeTruthy();
    expect(within(tasks).getByText('Recebido')).toBeTruthy();
    expect(within(box).getByText(/não é tratada como zero registros/)).toBeTruthy();

    // A conferência da página é relida e mostra a competência, com a falha de um recurso e o sucesso do outro.
    fireEvent.click(within(box).getByRole('button', { name: 'Fechar' }));
    const row = (await screen.findByRole('rowheader', { name: 'novembro de 2026' })).closest('tr') as HTMLElement;
    expect(within(row).getByText('HTTP 401')).toBeTruthy();
    expect(within(row).getByText('O Auvo recusou a consulta.')).toBeTruthy();
    expect(within(row).getByText('3 recebidos')).toBeTruthy();
  });

  it('em andamento: a janela não fecha nem cancela; ao terminar, a lista de Atendimentos em cache é relida', async () => {
    at('2026-11-20T15:00:00Z');
    const run = deferred<Response>();
    stubIntegrations(EDIT, { extra: (request, url) => (isSync(request, url) ? run.promise : undefined) });
    const { client } = renderAt('/integrations', <AppRoutes />);
    const listKey = operationsKeys.list({ kind: null, from: '', to: '', customerId: null, situation: null, q: '' });
    client.setQueryData(listKey, { pages: [{ items: [], nextCursor: null, total: 0 }], pageParams: [null] });

    const box = await start('tasks');

    expect(await within(box).findByText('Consultando visitas e tarefas Auvo…')).toBeTruthy();
    expect((within(box).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(box).getByRole('button', { name: /Sincronizando/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(box).getByRole('button', { name: 'Fechar janela' }));
    expect(screen.getByRole('dialog', { name: 'Sincronizar atendimentos' })).toBeTruthy();
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);

    run.resolve(json(200, syncState({ resource: 'tasks', count: 2 })));
    expect(await within(box).findByText('Consultas concluídas para conferência · novembro de 2026')).toBeTruthy();
    // O botão que iniciou some com o resultado: o foco vai para o título dele.
    expect(document.activeElement).toBe(within(box).getByText('Consultas concluídas para conferência · novembro de 2026'));
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  });

  it('só um recurso, quando escolhido; sem credencial (422) e com outra execução (409), cada etapa mostra a mensagem', async () => {
    at('2026-11-20T15:00:00Z');
    const sent = stubIntegrations(EDIT, {
      extra: (request, url) => (isSync(request, url) ? apiError(422, 'UNPROCESSABLE', 'Configure a API Key e o API Token para conectar o Auvo.') : undefined),
    });
    renderAt('/integrations', <AppRoutes />);

    let box = await start('tasks');
    expect(await within(box).findByText('A sincronização precisa de conferência · novembro de 2026')).toBeTruthy();
    expect(within(box).getByText('Configure a API Key e o API Token para conectar o Auvo.')).toBeTruthy();
    expect(within(box).getByText('Não concluído')).toBeTruthy();
    expect(within(box).queryByText('Chamados AuvoDesk')).toBeNull();
    expect(await Promise.all(sent.filter((request) => request.method === 'POST').map(bodyOf))).toEqual([{ resource: 'tasks', period: '2026-11' }]);

    // "Sincronizar outra competência" volta ao formulário.
    cleanup();
    stubIntegrations(EDIT, {
      extra: (request, url) => (isSync(request, url) ? apiError(409, 'CONFLICT', 'Já existe uma sincronização em andamento para esta competência.') : undefined),
    });
    renderAt('/integrations', <AppRoutes />);
    box = await start('tickets');
    expect(await within(box).findByText('Já existe uma sincronização em andamento para esta competência.')).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: 'Sincronizar outra competência' }));
    expect(await within(box).findByLabelText('Competência')).toBeTruthy();
    expect(document.activeElement).toBe(within(box).getByLabelText('Competência'));
  });

  it('competência recusada (400): para na primeira etapa e mostra o erro no campo', async () => {
    at('2026-11-20T15:00:00Z');
    const sent = stubIntegrations(EDIT, {
      extra: (request, url) => (isSync(request, url) ? validationError([{ field: 'body.period', message: 'Selecione uma competência válida.' }]) : undefined),
    });
    renderAt('/integrations', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sincronizar atendimentos' }));
    const box = await dialog('Sincronizar atendimentos');
    const period = within(box).getByLabelText('Competência') as HTMLInputElement;
    expect([period.value, period.max, period.min]).toEqual(['2026-11', '2026-11', '2020-01']);
    fireEvent.change(period, { target: { value: '' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Iniciar sincronização' }));

    expect(await within(box).findByText('Selecione uma competência válida.')).toBeTruthy();
    expect(period.getAttribute('aria-invalid')).toBe('true');
    expect(sent.filter((request) => request.method === 'POST')).toHaveLength(1);
  });
});

describe('conferência por competência', () => {
  it('uma linha por mês, chamados e visitas lado a lado; recurso nunca sincronizado; erro gravado; a carteira fica de fora', async () => {
    stubIntegrations(VIEW, {
      states: () => [
        syncState({ period: '2026-11', resource: 'tasks', status: 'running', count: null }),
        syncState({ period: '2026-11', resource: 'tickets', status: 'failed', count: null, upstreamStatus: null, errorMessage: null }),
        syncState({ period: '2026-10', resource: 'tasks', count: 1 }),
        syncState({ period: '2026-09', resource: 'customers', count: 40 }),
      ],
    });
    renderAt('/integrations', <AppRoutes />);

    const november = (await screen.findByRole('rowheader', { name: 'novembro de 2026' })).closest('tr') as HTMLElement;
    expect(within(november).getByText('Em andamento')).toBeTruthy();
    expect(within(november).getByText('Falha na consulta')).toBeTruthy();
    expect(within(november).getByText('Consulta não concluída.')).toBeTruthy();
    const october = screen.getByRole('rowheader', { name: 'outubro de 2026' }).closest('tr') as HTMLElement;
    expect(within(october).getByText('1 recebido')).toBeTruthy();
    expect(within(october).getByText('Não sincronizado')).toBeTruthy();
    expect(screen.queryByRole('rowheader', { name: 'setembro de 2026' })).toBeNull();
  });
});

describe('atalho para a importação de clientes', () => {
  it('com customers:edit (sem integrations:edit), "Importar clientes" abre a janela de importação na tela de Clientes', async () => {
    stubIntegrations([...VIEW, 'customers:edit', 'customers:view'], {
      extra: (request, url) => (is(request, url, 'GET', '/api/customers') ? json(200, { items: [], nextCursor: null }) : undefined),
    });
    renderAt('/integrations', <AppRoutes />);

    // Sem integrations:edit, só o atalho: configurar e sincronizar continuam escondidos.
    await screen.findByText('Aguardando configuração');
    for (const name of ['Configurar Auvo', 'Sincronizar atendimentos']) expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.click(await screen.findByRole('link', { name: 'Importar clientes' }));

    expect(await dialog('Importar clientes')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/customers');
    // O pedido sai do histórico ao chegar: recarregar ou voltar a esta entrada não reabre a janela.
    await waitFor(() => expect(screen.getByTestId('location').dataset.state).toBe('null'));
    // Fechar não reabre: o pedido sai do histórico ao chegar.
    fireEvent.click(screen.getByRole('button', { name: 'Fechar janela' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('heading', { name: 'Clientes', level: 1 })).toBeTruthy();
  });
});
