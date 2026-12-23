// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, deferred, json, stubModuleApi, type Route } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { SyncState } from '../../integrations/api.ts';
import { totalLabel, type Operation } from '../api.ts';

/**
 * Atendimentos (F04, ADR-013 §2.8): lista com carga, vazio e erro; filtros de tipo, período e cliente na API, com
 * só UUID e datas na URL; "Carregar mais" pelo cursor; o atendimento e a ficha técnica, com o botão só para quem
 * edita e os erros da consulta ao Auvo; e o bloqueio sem `records:view`. A lista é só leitura: não há formulário com
 * erro de campo (400) nem `revision` (409); o único erro de escrita, o da ficha, aparece na janela.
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
});
afterAll(() => setBrowserPath('/'));

const VIEW = ['home:view', 'records:view'];
const EDIT = ['home:view', 'records:edit', 'records:view'];

const CUSTOMER = '00000000-0000-4000-8000-0000000000c1';
const OTHER_CUSTOMER = '00000000-0000-4000-8000-0000000000c2';

let seq = 0;
const operation = (overrides: Partial<Operation>): Operation => {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    kind: 'task',
    source: 'auvo',
    sourceId: String(500 + seq),
    sourcePeriod: '2026-11',
    customerId: CUSTOMER,
    customerSourceId: '40',
    customerName: 'Residencial Fictício',
    title: 'Visita preventiva',
    status: 'Finalizada',
    stage: null,
    scheduledAt: '2026-11-20T15:00:00.000Z',
    openedAt: null,
    firstAt: null,
    closedAt: null,
    slaDue: null,
    priority: 'Média',
    owner: 'Técnico Fictício',
    system: 'CFTV',
    finished: true,
    linkedTaskIds: [],
    ticketId: null,
    needsMapping: false,
    technicalDetail: null,
    createdAt: '2026-11-20T15:00:00.000Z',
    updatedAt: '2026-11-20T15:00:00.000Z',
    ...overrides,
  };
};

const page = (items: Operation[], nextCursor: string | null = null, total: number | null = items.length) => json(200, { items, nextCursor, total });
const isList = (request: Request, url: URL) => request.method === 'GET' && url.pathname === '/api/operations';
const isSyncState = (request: Request, url: URL) => request.method === 'GET' && url.pathname === '/api/integrations/auvo/sync-state';

/** API de Atendimentos: as rotas do teste e, se elas não responderem, a conferência vazia. */
function stubRecords(scopes: string[], route: Route) {
  return stubModuleApi(scopes, async (request, url) => (await route(request, url)) ?? (isSyncState(request, url) ? json(200, { items: [] }) : undefined));
}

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

/**
 * Digita no filtro de cliente e passa os 300 ms do debounce num relógio falso, só do `setTimeout` e só nesse trecho
 * (ADR-013 §2.8). O resto (respostas, React Query, `findBy`) volta ao relógio normal.
 */
function typeCustomer(value: string) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    fireEvent.change(screen.getByLabelText('Filtrar por cliente'), { target: { value } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
  } finally {
    vi.useRealTimers();
  }
}

const listCalls = (sent: Request[]) => callsOf(sent).filter((call) => call.startsWith('GET /api/operations'));
const location = () => screen.getByTestId('location').textContent;
const row = async (title: string) => (await screen.findByText(title)).closest('button') as HTMLElement;

describe('lista', () => {
  it('carregando, depois chamados e visitas com número, cliente, data, situação e responsável; menu marcado', async () => {
    const list = deferred<Response>();
    stubRecords(VIEW, (request, url) => (isList(request, url) ? list.promise : undefined));
    renderAt('/records', <AppRoutes />);

    expect(await screen.findByText('Carregando atendimentos…')).toBeTruthy();
    list.resolve(
      page([
        operation({ title: 'Visita preventiva', sourceId: '501' }),
        operation({
          kind: 'ticket',
          title: 'Câmera sem imagem',
          sourceId: '77',
          customerId: null,
          customerSourceId: '99',
          customerName: null,
          status: 'Aberto',
          scheduledAt: null,
          openedAt: '2026-11-19T12:00:00.000Z',
          slaDue: '2000-01-01T00:00:00.000Z',
          finished: null,
        }),
      ]),
    );

    const visit = await row('Visita preventiva');
    expect(within(visit).getByText('OS 501')).toBeTruthy();
    expect(within(visit).getByText('Residencial Fictício')).toBeTruthy();
    expect(within(visit).getByText('20/11/2026, 12:00')).toBeTruthy();
    expect(within(visit).getByText('Tarefa finalizada')).toBeTruthy();
    expect(within(visit).getByText('Técnico Fictício')).toBeTruthy();
    const ticket = await row('Câmera sem imagem');
    expect(within(ticket).getByText('Chamado 77')).toBeTruthy();
    expect(within(ticket).getByText('Cliente 99 do Auvo, não importado')).toBeTruthy();
    expect(within(ticket).getByText('Atendimento atrasado')).toBeTruthy();

    const link = screen.getByRole('link', { name: 'Atendimentos' });
    expect(link.getAttribute('href')).toBe('/records');
    expect(link.getAttribute('aria-current')).toBe('page');
    // Sem integrations:view, nada leva a Integrações; sem customers:view nem reports:view, não há filtro de cliente.
    expect(screen.queryByRole('link', { name: /Integrações/ })).toBeNull();
    expect(screen.queryByLabelText('Filtrar por cliente')).toBeNull();
  });

  it('conteúdo do Auvo vira texto, nunca HTML', async () => {
    stubRecords(VIEW, (request, url) => (isList(request, url) ? page([operation({ title: '<img src=x onerror="alert(1)">' })]) : undefined));
    renderAt('/records', <AppRoutes />);

    expect(await screen.findByText('<img src=x onerror="alert(1)">')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  it('vazia: sem filtro, convida a sincronizar em Integrações (com integrations:view); filtrada, pede para ajustar', async () => {
    stubRecords([...VIEW, 'integrations:view'], (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/records', <AppRoutes />);

    expect(await screen.findByText('Nenhum atendimento sincronizado.')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Integrações/ }).map((a) => a.getAttribute('href'))).toContain('/integrations');

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'ticket' } });
    expect(await screen.findByText('Nenhum atendimento nesta seleção.')).toBeTruthy();
  });

  it('erro: a mensagem com o código e "Tentar novamente", que lê de novo', async () => {
    let fail = true;
    stubRecords(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      return fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-500') : page([operation({ title: 'Visita recuperada' })]);
    });
    renderAt('/records', <AppRoutes />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Erro interno. Tente novamente.');
    expect(alert.querySelector('details code')?.textContent).toBe('req-500');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Visita recuperada')).toBeTruthy();
  });

  it('"Atualizar" relê a lista e a conferência; a falha ao reler avisa e mantém a lista; o resumo deixa a carteira de fora', async () => {
    let fail = false;
    const sent = stubRecords(VIEW, (request, url) => {
      if (isSyncState(request, url)) {
        return json(200, {
          items: [
            syncState({ resource: 'customers', period: '2026-11', count: 40 }),
            syncState({ resource: 'tasks', status: 'failed', count: null, upstreamStatus: 401, errorMessage: 'O Auvo recusou a consulta.' }),
          ],
        });
      }
      if (!isList(request, url)) return undefined;
      return fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno ao reler.', 'req-reler') : page([operation({ title: 'Visita mantida' })]);
    });
    renderAt('/records', <AppRoutes />);

    const summary = await screen.findByRole('region', { name: 'Conferência da sincronização' });
    expect(summary.querySelectorAll('.sync-result')).toHaveLength(1);
    expect(within(summary).getByText('Visitas / tarefas Auvo')).toBeTruthy();
    expect(within(summary).getByText('HTTP 401')).toBeTruthy();
    await screen.findByText('Visita mantida');

    fail = true;
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Erro interno ao reler.');
    expect(screen.getByText('Visita mantida')).toBeTruthy();
    expect(callsOf(sent).filter((call) => call.startsWith('GET /api/integrations/auvo/sync-state'))).toHaveLength(2);
  });

  it('falha ao ler a conferência: o aviso no lugar do resumo, e a lista continua', async () => {
    stubRecords(VIEW, (request, url) => {
      if (isSyncState(request, url)) return apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-sync');
      return isList(request, url) ? page([operation({ title: 'Visita sem resumo' })]) : undefined;
    });
    renderAt('/records', <AppRoutes />);

    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('details code')?.textContent).toBe('req-sync');
    expect(await screen.findByText('Visita sem resumo')).toBeTruthy();
  });

  it('"Carregar mais" com falha: o aviso, e a primeira página fica', async () => {
    stubRecords(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      return url.searchParams.get('cursor') ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-mais') : page([operation({ title: 'Visita da primeira página' })], 'cursor-2');
    });
    renderAt('/records', <AppRoutes />);
    await screen.findByText('Visita da primeira página');

    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));

    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('details code')?.textContent).toBe('req-mais');
    expect(screen.getByText('Visita da primeira página')).toBeTruthy();
  });

  it('"Carregar mais" envia o cursor e acrescenta a página; some na última', async () => {
    const sent = stubRecords(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      return url.searchParams.get('cursor') === 'cursor-2' ? page([operation({ title: 'Visita da segunda página' })]) : page([operation({ title: 'Visita da primeira página' })], 'cursor-2');
    });
    renderAt('/records', <AppRoutes />);
    await screen.findByText('Visita da primeira página');

    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Visita da segunda página')).toBeTruthy();
    expect(screen.getByText('Visita da primeira página')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
    expect(listCalls(sent)).toEqual(['GET /api/operations', 'GET /api/operations?cursor=cursor-2']);
  });
});

describe('situação na hora da leitura', () => {
  afterEach(() => vi.useRealTimers());

  it('enquanto a lista do filtro anterior fica na tela, a situação é a da última leitura, não a da abertura', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'));
    const late = operation({
      kind: 'ticket',
      title: 'Chamado com prazo',
      scheduledAt: null,
      openedAt: '2026-11-20T11:00:00.000Z',
      slaDue: '2026-11-20T13:00:00.000Z',
      needsMapping: false,
      finished: null,
    });
    const filtered = deferred<Response>();
    stubRecords(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      return url.searchParams.get('kind') === 'ticket' ? filtered.promise : page([late]);
    });
    renderAt('/records', <AppRoutes />);
    expect(within(await row('Chamado com prazo')).getByText('Aguardando atendimento')).toBeTruthy();

    // O prazo vence; "Atualizar" lê de novo e a linha fica atrasada.
    vi.setSystemTime(new Date('2026-11-20T14:00:00Z'));
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    await waitFor(async () => expect(within(await row('Chamado com prazo')).getByText('Atendimento atrasado')).toBeTruthy());

    // Outro filtro: a lista anterior fica na tela enquanto a nova não chega, ainda atrasada.
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'ticket' } });
    expect(await screen.findByText('Buscando…')).toBeTruthy();
    expect(within(await row('Chamado com prazo')).getByText('Atendimento atrasado')).toBeTruthy();
    filtered.resolve(page([late]));
    await waitFor(() => expect(screen.queryByText('Buscando…')).toBeNull());
  });
});

describe('filtros', () => {
  it('tipo e período vão para a URL e para a API; período invertido avisa e não consulta', async () => {
    const sent = stubRecords(VIEW, (request, url) => (isList(request, url) ? page([operation({})]) : undefined));
    renderAt('/records', <AppRoutes />);
    await screen.findByText('Visita preventiva');

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'task' } });
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-11-30' } });

    await waitFor(() => expect(location()).toBe('/records?kind=task&from=2026-11-01&to=2026-11-30'));
    await waitFor(() => expect(listCalls(sent).at(-1)).toBe('GET /api/operations?kind=task&from=2026-11-01&to=2026-11-30'));

    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-12-01' } });
    expect(await screen.findByText('A data inicial precisa ser anterior ou igual à final.')).toBeTruthy();
    expect(listCalls(sent).some((call) => call.includes('from=2026-12-01'))).toBe(false);
    // As duas datas apontam para o aviso.
    for (const label of ['De', 'Até']) {
      const input = screen.getByLabelText(label);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe('A data inicial precisa ser anterior ou igual à final.');
    }

    // Voltar a "Todos os registros" tira o tipo da URL. Duas mudanças antes de redesenhar (o mesmo `act`, como cliques
    // rápidos): nenhuma desfaz a outra.
    act(() => {
      fireEvent.change(screen.getByLabelText('De'), { target: { value: '' } });
      fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: '' } });
    });
    await waitFor(() => expect(location()).toBe('/records?to=2026-11-30'));
  });

  it('total do filtro: vem da primeira página e continua depois de "Carregar mais"', async () => {
    stubRecords(VIEW, (request, url) =>
      !isList(request, url)
        ? undefined
        : url.searchParams.get('cursor')
          ? page([operation({ title: 'Segunda' })], null, null)
          : page([operation({ title: 'Primeira' })], 'c1', 2),
    );
    renderAt('/records', <AppRoutes />);
    expect(await screen.findByText('2 registros encontrados, 1 na tela')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Carregar mais/ }));
    expect(await screen.findByText('2 registros encontrados')).toBeTruthy();
  });

  it('total: a palavra segue o filtro', () => {
    expect(totalLabel(1176, 50, { kind: 'ticket', situation: null })).toBe('1.176 chamados encontrados, 50 na tela');
    expect(totalLabel(1, 1, { kind: null, situation: 'late' })).toBe('1 chamado encontrado');
    expect(totalLabel(1, 1, { kind: 'task', situation: null })).toBe('1 visita encontrada');
  });

  it('situação do chamado (D3): vai para a URL e a API; some com "Visitas / tarefas"; valor desconhecido é ignorado', async () => {
    const requests = stubRecords(VIEW, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/records?situation=late', <AppRoutes />);
    const select = await screen.findByLabelText<HTMLSelectElement>('Situação do chamado');
    expect(select.value).toBe('late');
    const sent = () => requests.map((r) => new URL(r.url)).filter((url) => url.pathname === '/api/operations').map((url) => url.searchParams.get('situation'));
    await waitFor(() => expect(sent()).toEqual(['late']));

    fireEvent.change(select, { target: { value: 'closed' } });
    await waitFor(() => expect(sent().at(-1)).toBe('closed'));
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'task' } });
    await waitFor(() => expect(sent().at(-1)).toBeNull());
    expect(screen.queryByLabelText('Situação do chamado')).toBeNull();
    cleanup();

    renderAt('/records?situation=outra', <AppRoutes />);
    expect((await screen.findByLabelText<HTMLSelectElement>('Situação do chamado')).value).toBe('');
  });

  it('chamado reconhecido: prioridade, primeiro atendimento e prazo na janela, com a regra', async () => {
    const ticket = operation({ kind: 'ticket', title: 'Chamado com prazo', stage: 'open', finished: null, scheduledAt: null, openedAt: '2026-11-19T12:00:00.000Z', firstAt: '2026-11-19T15:00:00.000Z', slaDue: '2026-11-21T12:00:00.000Z' });
    stubRecords(VIEW, (request, url) => (isList(request, url) ? page([ticket]) : undefined));
    renderAt('/records', <AppRoutes />);
    fireEvent.click(await row('Chamado com prazo'));
    const box = await screen.findByRole('dialog', { name: 'Chamado com prazo' });
    for (const text of ['Média', '19/11/2026, 12:00', '21/11/2026, 09:00', /chegada do técnico na OS vinculada/]) expect(within(box).getByText(text)).toBeTruthy();
    expect(within(box).queryByText(/não foram reconhecidas/)).toBeNull();
  });

  it('busca (D10): vai à API, aparada e depois da pausa, sem entrar na URL; combina com o tipo; sem resultado, explica', async () => {
    const sent = stubRecords(VIEW, (request, url) => (isList(request, url) ? (url.searchParams.has('q') ? page([]) : page([operation({})])) : undefined));
    renderAt('/records?kind=task', <AppRoutes />);
    await screen.findByText('Visita preventiva');

    const box = screen.getByRole('searchbox', { name: 'Buscar atendimentos' });
    expect(box.getAttribute('maxlength')).toBe('120');
    fireEvent.change(box, { target: { value: '  Lúcia' } });
    fireEvent.change(box, { target: { value: '  Lúcia Ferraz ' } });
    // Na pausa antes do envio, a tela já avisa que está buscando.
    expect(screen.getByText('Buscando…', { selector: '.search-status' })).toBeTruthy();

    expect(await screen.findByText('Nenhum atendimento nesta seleção.')).toBeTruthy();
    expect(screen.getByText(/A busca procura o número exato da OS ou do chamado/)).toBeTruthy();
    const searches = listCalls(sent).filter((call) => call.includes('q='));
    expect(searches.map((call) => decodeURIComponent(call.replace(/\+/g, ' ')))).toEqual(['GET /api/operations?kind=task&q=Lúcia Ferraz']);
    expect(location()).toBe('/records?kind=task');

    fireEvent.change(box, { target: { value: '' } });
    expect(await screen.findByText('Visita preventiva')).toBeTruthy();
  });

  it('filtros da URL vão à API; valor fora do formato é ignorado', async () => {
    const sent = stubRecords(VIEW, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/records?kind=ticket&from=ontem&to=2026-11-30&customerId=nao-e-uuid', <AppRoutes />);

    await screen.findByText('Nenhum atendimento nesta seleção.');
    expect(listCalls(sent)).toEqual(['GET /api/operations?kind=ticket&to=2026-11-30']);
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).value).toBe('ticket');
    cleanup();

    // Dia que não existe e UUID sem versão também ficam de fora: a API os recusaria com 400.
    const again = stubRecords(VIEW, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/records?from=2026-02-30&to=2026-03-01&customerId=00000000-0000-0000-0000-0000000000c1', <AppRoutes />);
    await screen.findByText('Nenhum atendimento nesta seleção.');
    expect(listCalls(again)).toEqual(['GET /api/operations?to=2026-03-01']);
  });

  it('cliente: a busca fica na tela e só o UUID escolhido vai para a URL e a API; "Limpar cliente" tira o filtro', async () => {
    const sent = stubRecords([...VIEW, 'customers:view'], (request, url) => {
      if (request.method === 'GET' && url.pathname === '/api/customers') {
        return json(200, {
          items: [
            { id: OTHER_CUSTOMER, name: 'Condomínio Fictício Azul', document: '00.000.000/0001-00', sourceId: '41' },
          ],
          nextCursor: null,
        });
      }
      if (!isList(request, url)) return undefined;
      return url.searchParams.get('customerId') === OTHER_CUSTOMER
        ? page([operation({ title: 'Visita do Azul', customerId: OTHER_CUSTOMER, customerName: 'Condomínio Fictício Azul' })])
        : page([operation({})]);
    });
    renderAt('/records', <AppRoutes />);
    await screen.findByText('Visita preventiva');

    typeCustomer('Azul');
    fireEvent.click(await screen.findByRole('button', { name: /Condomínio Fictício Azul/ }));

    expect(await screen.findByText('Visita do Azul')).toBeTruthy();
    expect(location()).toBe(`/records?customerId=${OTHER_CUSTOMER}`);
    expect(callsOf(sent)).toContain('GET /api/customers?q=Azul&limit=8');
    expect(listCalls(sent).at(-1)).toBe(`GET /api/operations?customerId=${OTHER_CUSTOMER}`);
    expect(location()).not.toContain('Azul');
    expect(screen.getByText('Condomínio Fictício Azul', { selector: '.customer-chosen strong' })).toBeTruthy();
    // O botão escolhido some com a lista: o foco vai para "Limpar cliente", e depois de limpar, para a busca.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Limpar cliente' }));

    fireEvent.click(screen.getByRole('button', { name: 'Limpar cliente' }));
    await waitFor(() => expect(location()).toBe('/records'));
    expect(await screen.findByText('Visita preventiva')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Filtrar por cliente'));
  });

  it('cliente vindo da URL: o nome sai dos atendimentos dele; busca sem resultado avisa', async () => {
    stubRecords([...VIEW, 'reports:view'], (request, url) => {
      if (request.method === 'GET' && url.pathname === '/api/customers') return json(200, { items: [], nextCursor: null });
      return isList(request, url) ? page([operation({ customerId: CUSTOMER, customerName: 'Residencial Fictício' })]) : undefined;
    });
    renderAt(`/records?customerId=${CUSTOMER}`, <AppRoutes />);

    expect(await screen.findByText('Residencial Fictício', { selector: '.customer-chosen strong' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar cliente' }));
    await screen.findByLabelText('Filtrar por cliente');
    typeCustomer('Inexistente');
    expect(await screen.findByText('Nenhum cliente encontrado.')).toBeTruthy();
  });
});

describe('atendimento e ficha técnica', () => {
  const isDetail = (request: Request, url: URL) => request.method === 'POST' && /^\/api\/operations\/[^/]+\/technical-detail$/.test(url.pathname);

  it('a OS abre com os dados; "Consultar ficha do Auvo" traz o relato e as respostas, e a lista é relida', async () => {
    const visit = operation({ title: 'Visita com ficha', sourceId: '601', ticketId: '77' });
    const detailed: Operation = {
      ...visit,
      technicalDetail: {
        collectedAt: '2026-11-21T13:00:00.000Z',
        report: 'Troca da fonte da câmera 3.',
        answers: [{ question: 'Equipamento testado?', answer: 'Sim' }],
        times: [{ label: 'Check-in', value: '2026-11-20T15:10:00.000Z' }],
      },
    };
    const sent = stubRecords(EDIT, (request, url) => {
      if (isList(request, url)) return page([visit]);
      if (isDetail(request, url)) return json(200, detailed);
      return undefined;
    });
    renderAt('/records', <AppRoutes />);

    fireEvent.click(await row('Visita com ficha'));
    const box = await screen.findByRole('dialog', { name: 'Visita com ficha' });
    expect(within(box).getByText('OS 601 · Residencial Fictício')).toBeTruthy();
    expect(within(box).getByText('A ficha técnica desta OS ainda não foi consultada no Auvo.')).toBeTruthy();
    expect(within(box).getByText('77')).toBeTruthy();

    fireEvent.click(within(box).getByRole('button', { name: 'Consultar ficha do Auvo' }));

    expect(await within(box).findByText('Troca da fonte da câmera 3.')).toBeTruthy();
    expect(within(box).getByText('Equipamento testado?')).toBeTruthy();
    expect(within(box).getByText('Check-in: 20/11/2026, 12:10')).toBeTruthy();
    expect(within(box).getByText('Ficha atualizada: 1 resposta reconhecida para conferência.')).toBeTruthy();
    expect(within(box).getByRole('button', { name: 'Atualizar ficha do Auvo' })).toBeTruthy();
    expect(callsOf(sent)).toContain(`POST /api/operations/${visit.id}/technical-detail`);
    await waitFor(() => expect(listCalls(sent)).toHaveLength(2));
  });

  it('durante a consulta: nada fecha a janela e o botão não repete a chamada', async () => {
    const visit = operation({ title: 'Visita em consulta' });
    const detail = deferred<Response>();
    const sent = stubRecords(EDIT, (request, url) => {
      if (isList(request, url)) return page([visit]);
      if (isDetail(request, url)) return detail.promise;
      return undefined;
    });
    renderAt('/records', <AppRoutes />);
    fireEvent.click(await row('Visita em consulta'));
    const box = await screen.findByRole('dialog', { name: 'Visita em consulta' });

    fireEvent.click(within(box).getByRole('button', { name: 'Consultar ficha do Auvo' }));

    const busy = await within(box).findByRole('button', { name: 'Consultando o Auvo…' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(busy);
    expect((within(box).getByRole('button', { name: 'Fechar' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(box).getByRole('button', { name: 'Fechar janela' }));
    expect(screen.getByRole('dialog', { name: 'Visita em consulta' })).toBeTruthy();
    expect(callsOf(sent).filter((call) => call.startsWith('POST'))).toHaveLength(1);

    detail.resolve(json(200, { ...visit, technicalDetail: { collectedAt: '2026-11-21T13:00:00.000Z', report: 'Relato recebido.', answers: [], times: [] } }));
    expect(await within(box).findByText('Relato recebido.')).toBeTruthy();
  });

  it('falha na consulta (422/502): a mensagem da API na janela, com o código', async () => {
    const visit = operation({ title: 'Visita sem conexão' });
    stubRecords(['home:view', 'records:view', 'reports:edit', 'reports:view'], (request, url) => {
      if (isList(request, url)) return page([visit]);
      if (isDetail(request, url)) return apiError(422, 'UNPROCESSABLE', 'Configure a API Key e o API Token para conectar o Auvo.', 'req-422');
      return undefined;
    });
    renderAt('/records', <AppRoutes />);

    fireEvent.click(await row('Visita sem conexão'));
    const box = await screen.findByRole('dialog', { name: 'Visita sem conexão' });
    fireEvent.click(within(box).getByRole('button', { name: 'Consultar ficha do Auvo' }));

    const alert = await within(box).findByRole('alert');
    expect(alert.textContent).toContain('Configure a API Key e o API Token para conectar o Auvo.');
    expect(alert.querySelector('details code')?.textContent).toBe('req-422');
  });

  it('só consulta: a ficha gravada aparece, sem o botão de consultar; chamado não tem ficha e avisa o mapeamento', async () => {
    stubRecords(VIEW, (request, url) =>
      isList(request, url)
        ? page([
            operation({
              title: 'Visita consultada',
              technicalDetail: { collectedAt: '2026-11-21T13:00:00.000Z', report: '', answers: [], times: [] },
            }),
            operation({ kind: 'ticket', title: 'Chamado a mapear', scheduledAt: null, openedAt: '2026-11-19T12:00:00.000Z', needsMapping: true, finished: null }),
          ])
        : undefined,
    );
    renderAt('/records', <AppRoutes />);

    fireEvent.click(await row('Visita consultada'));
    let box = await screen.findByRole('dialog', { name: 'Visita consultada' });
    expect(within(box).getByText('Sem relato complementar.')).toBeTruthy();
    expect(within(box).getByText('Consultada em 21/11/2026, 10:00')).toBeTruthy();
    expect(within(box).queryByRole('button', { name: /ficha do Auvo/ })).toBeNull();
    fireEvent.click(within(box).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(await row('Chamado a mapear'));
    box = await screen.findByRole('dialog', { name: 'Chamado a mapear' });
    expect(within(box).getByText(/não foram reconhecidas/)).toBeTruthy();
    expect(within(box).queryByText(/ficha técnica desta OS/)).toBeNull();
  });
});

describe('acesso', () => {
  it('/#/records vai para a tela nova; sem records:view, "Área sem permissão" sem chamar a API', async () => {
    stubRecords(VIEW, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/#/records', <AppRoutes />);
    await waitFor(() => expect(location()).toBe('/records'));
    expect(await screen.findByRole('heading', { name: 'Atendimentos', level: 1 })).toBeTruthy();
    cleanup();

    const sent = stubRecords(['home:view', 'integrations:view'], () => undefined);
    renderAt('/records', <AppRoutes />);
    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(callsOf(sent)).toEqual([]);
  });
});
