// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, deferred, json, stubModuleApi, type Route } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { Operation } from '../api.ts';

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

const page = (items: Operation[], nextCursor: string | null = null) => json(200, { items, nextCursor });
const isList = (request: Request, url: URL) => request.method === 'GET' && url.pathname === '/api/operations';
const isSyncState = (request: Request, url: URL) => request.method === 'GET' && url.pathname === '/api/integrations/auvo/sync-state';

/** API de Atendimentos: a conferência vazia e as rotas do teste. */
function stubRecords(scopes: string[], route: Route) {
  return stubModuleApi(scopes, (request, url) => (isSyncState(request, url) ? json(200, { items: [] }) : route(request, url)));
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

    // Voltar a "Todos os registros" tira o tipo da URL.
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: '' } });
    await waitFor(() => expect(location()).toBe('/records?to=2026-11-30'));
  });

  it('filtros da URL vão à API; valor fora do formato é ignorado', async () => {
    const sent = stubRecords(VIEW, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/records?kind=ticket&from=ontem&to=2026-11-30&customerId=nao-e-uuid', <AppRoutes />);

    await screen.findByText('Nenhum atendimento nesta seleção.');
    expect(listCalls(sent)).toEqual(['GET /api/operations?kind=ticket&to=2026-11-30']);
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).value).toBe('ticket');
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

    fireEvent.change(screen.getByLabelText('Filtrar por cliente'), { target: { value: 'Azul' } });
    fireEvent.click(await screen.findByRole('button', { name: /Condomínio Fictício Azul/ }));

    expect(await screen.findByText('Visita do Azul')).toBeTruthy();
    expect(location()).toBe(`/records?customerId=${OTHER_CUSTOMER}`);
    expect(callsOf(sent)).toContain('GET /api/customers?q=Azul&limit=8');
    expect(listCalls(sent).at(-1)).toBe(`GET /api/operations?customerId=${OTHER_CUSTOMER}`);
    expect(location()).not.toContain('Azul');
    expect(screen.getByText('Condomínio Fictício Azul', { selector: '.customer-chosen strong' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar cliente' }));
    await waitFor(() => expect(location()).toBe('/records'));
    expect(await screen.findByText('Visita preventiva')).toBeTruthy();
  });

  it('cliente vindo da URL: o nome sai dos atendimentos dele; busca sem resultado avisa', async () => {
    stubRecords([...VIEW, 'reports:view'], (request, url) => {
      if (request.method === 'GET' && url.pathname === '/api/customers') return json(200, { items: [], nextCursor: null });
      return isList(request, url) ? page([operation({ customerId: CUSTOMER, customerName: 'Residencial Fictício' })]) : undefined;
    });
    renderAt(`/records?customerId=${CUSTOMER}`, <AppRoutes />);

    expect(await screen.findByText('Residencial Fictício', { selector: '.customer-chosen strong' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar cliente' }));
    fireEvent.change(await screen.findByLabelText('Filtrar por cliente'), { target: { value: 'Inexistente' } });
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
    expect(within(box).getByText(/ainda precisam ser mapeados e validados/)).toBeTruthy();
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
