// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, json, stubModuleApi, validationError, type Route } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { ProcessSummary } from '../api.ts';
import { ANA, ASSIGNEES, CATALOG, fakeProcess, fakeStep, PROCESS_ID, SUMMARY } from '../test-process.ts';

/**
 * Processos e prazos (F04, ADR-013 §2.8): contadores do resumo da API; modelos filtrados sobre o catálogo (busca fora
 * da URL, setor na URL); iniciar processo com o `400` no campo; lista por cursor com o setor enviado à API; carga,
 * vazio e erro; e as ações escondidas de quem só consulta (RN-47 nos processos de DP).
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

const VIEW = ['home:view', 'processes:view'];
const EDIT = ['home:view', 'processes:edit', 'processes:view'];
const DP_EDIT = [...EDIT, 'peopleProcesses:edit', 'peopleProcesses:view'];

const page = (items: ProcessSummary[], nextCursor: string | null = null) => json(200, { items, nextCursor });
const get = (request: Request, url: URL, path: string) => request.method === 'GET' && url.pathname === path;

/** API de Processos: as rotas do teste e, se elas não responderem, o catálogo, o resumo e os responsáveis. */
function stubProcesses(scopes: string[], route: Route = () => undefined) {
  return stubModuleApi(scopes, async (request, url) => {
    const answer = await route(request, url);
    if (answer) return answer;
    if (get(request, url, '/api/processes/catalog')) return json(200, CATALOG);
    if (get(request, url, '/api/processes/summary')) return json(200, SUMMARY);
    if (get(request, url, '/api/processes/assignees')) return json(200, { items: ASSIGNEES });
    return undefined;
  });
}

describe('modelos e contadores', () => {
  it('contadores do resumo da API e os modelos do catálogo, sem baixar a lista de processos', async () => {
    const sent = stubProcesses(EDIT);
    renderAt('/processes', <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Compras' })).toBeTruthy();
    const stats = document.querySelector('.p-stats')!;
    await waitFor(() => expect(within(stats as HTMLElement).getByText('Etapas sem responsável').previousElementSibling?.textContent).toBe('4'));
    expect(within(stats as HTMLElement).getByText('Processos iniciados').previousElementSibling?.textContent).toBe('7');
    expect(within(stats as HTMLElement).getByText('Etapas atrasadas').previousElementSibling?.textContent).toBe('2');
    expect(within(stats as HTMLElement).getByText('Modelos disponíveis').previousElementSibling?.textContent).toBe('2');
    expect(callsOf(sent).sort()).toEqual(['GET /api/processes/catalog', 'GET /api/processes/summary']);
  });

  it('busca nos modelos sem ir à API nem à URL; setor na URL', async () => {
    const sent = stubProcesses(EDIT);
    renderAt('/processes', <AppRoutes />);
    await screen.findByRole('heading', { name: 'Compras' });

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar modelos' }), { target: { value: 'admissao' } });
    expect(screen.queryByRole('heading', { name: 'Compras' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Admissão' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/processes');

    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar setor' }), { target: { value: 'Compras' } });
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/processes?sector=Compras'));
    expect(await screen.findByText('Nenhum modelo encontrado.')).toBeTruthy();
    expect(callsOf(sent).filter((c) => c.startsWith('GET /api/processes/?'))).toEqual([]);
  });

  it('sem processes:edit: "Acesso de consulta", sem "Iniciar processo"; DP pede peopleProcesses:edit (RN-47)', async () => {
    stubProcesses(VIEW);
    renderAt('/processes', <AppRoutes />);
    await screen.findByRole('heading', { name: 'Compras' });
    expect(screen.queryByRole('button', { name: /Iniciar processo/ })).toBeNull();
    expect(screen.getAllByText('Acesso de consulta')).toHaveLength(2);
    cleanup();

    stubProcesses(EDIT);
    renderAt('/processes', <AppRoutes />);
    await screen.findByRole('heading', { name: 'Compras' });
    expect(screen.getByRole('button', { name: 'Iniciar processo de Compras' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Iniciar processo de Admissão' })).toBeNull();
    cleanup();

    stubProcesses(DP_EDIT);
    renderAt('/processes', <AppRoutes />);
    expect(await screen.findByRole('button', { name: 'Iniciar processo de Admissão' })).toBeTruthy();
  });

  it('erro no catálogo: aviso e "Tentar novamente"', async () => {
    let fail = true;
    stubProcesses(EDIT, (request, url) => (get(request, url, '/api/processes/catalog') && fail ? apiError(503, 'SERVICE_UNAVAILABLE', 'Serviço indisponível.') : undefined));
    renderAt('/processes', <AppRoutes />);
    expect(await screen.findByText('Serviço indisponível.', undefined, { timeout: 4000 })).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { name: 'Compras' })).toBeTruthy();
  });
});

describe('iniciar processo', () => {
  it('400 vira a mensagem no campo; depois de criar, abre o processo', async () => {
    let attempt = 0;
    const sent = stubProcesses(EDIT, (request, url) => {
      if (request.method === 'POST' && url.pathname === '/api/processes/') {
        attempt += 1;
        return attempt === 1 ? validationError([{ field: 'body.title', message: 'Dê um nome ao processo.' }]) : json(201, fakeProcess());
      }
      if (get(request, url, `/api/processes/${PROCESS_ID}`)) return json(200, fakeProcess());
      return undefined;
    });
    renderAt('/processes', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Iniciar processo de Compras' }));
    const dialog = await screen.findByRole('dialog', { name: 'Iniciar processo' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Criar processo' }));
    const title = within(dialog).getByLabelText('Nome do processo');
    expect(title.getAttribute('aria-required')).toBe('true');
    expect(within(dialog).getByLabelText('Cliente, colaborador ou referência (opcional)').getAttribute('aria-required')).toBeNull();
    await waitFor(() => expect(title.getAttribute('aria-invalid')).toBe('true'));
    expect(within(dialog).getByText('Dê um nome ao processo.')).toBeTruthy();

    fireEvent.change(title, { target: { value: 'Compra de câmeras fictícias' } });
    fireEvent.change(within(dialog).getByLabelText(/Cliente, colaborador ou referência/), { target: { value: 'Condomínio Fictício' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Criar processo' }));

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/processes/${PROCESS_ID}`));
    // O aviso da criação (o mesmo texto abre o histórico).
    const created = await screen.findAllByText('Processo criado com responsáveis em aberto.');
    expect(created.some((element) => element.closest('[role="status"]'))).toBe(true);
    const posts = sent.filter((r) => r.method === 'POST');
    expect(await posts[1]!.json()).toEqual({ templateId: 'P14', title: 'Compra de câmeras fictícias', reference: 'Condomínio Fictício' });
  });
});

describe('em acompanhamento', () => {
  const run = (n: number, overrides: Partial<ProcessSummary> = {}): ProcessSummary => {
    const { history: _history, files: _files, ...summary } = fakeProcess({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, title: `Processo ${n}` });
    return { ...summary, ...overrides };
  };

  it('lista por cursor, setor enviado à API e "Carregar mais"', async () => {
    const sent = stubProcesses(EDIT, (request, url) => {
      if (!get(request, url, '/api/processes/')) return undefined;
      if (url.searchParams.get('cursor') === 'c2') return page([run(3)]);
      if (url.searchParams.get('sector') === 'Compras') return page([run(9, { steps: [fakeStep({ assignee: ANA, assigneeName: 'Ana Fictícia', due: '2099-01-01T12:00:00.000Z' })] })]);
      return page([run(1), run(2)], 'c2');
    });
    renderAt('/processes?tab=runs', <AppRoutes />);

    expect(await screen.findByText('Processo 1')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /^Abrir / })[0]!.getAttribute('href')).toBe('/processes/00000000-0000-4000-8000-000000000001');
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Processo 3')).toBeTruthy();
    // A tabela rola na horizontal em tela estreita: a região recebe foco pelo teclado.
    expect(screen.getByRole('region', { name: 'Tabela de processos' }).tabIndex).toBe(0);

    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar setor' }), { target: { value: 'Compras' } });
    expect(await screen.findByText('Processo 9')).toBeTruthy();
    const row = screen.getByText('Processo 9').closest('tr')!;
    expect(within(row).getByText('Em dia')).toBeTruthy();
    expect(within(row).getByText('Ana Fictícia')).toBeTruthy();
    expect(callsOf(sent).filter((c) => c.startsWith('GET /api/processes/?') || c === 'GET /api/processes/')).toEqual([
      'GET /api/processes/',
      'GET /api/processes/?cursor=c2',
      'GET /api/processes/?sector=Compras',
    ]);
  });

  it('RF-54: busca enviada à API depois da pausa e fora da URL; situação na URL; sem resultado, avisa', async () => {
    const sent = stubProcesses(EDIT, (request, url) => {
      if (!get(request, url, '/api/processes/')) return undefined;
      if (url.searchParams.get('situation') === 'late') return page([]);
      return page([url.searchParams.get('q') ? run(5) : run(1)]);
    });
    renderAt('/processes?tab=runs&situation=invalida', <AppRoutes />);
    expect(await screen.findByText('Processo 1')).toBeTruthy();

    const search = screen.getByRole('searchbox', { name: 'Buscar processos' });
    fireEvent.change(search, { target: { value: 'câm' } });
    fireEvent.change(search, { target: { value: ' câmeras ' } });
    expect(await screen.findByText('Processo 5')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).not.toContain('q=');

    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar situação' }), { target: { value: 'late' } });
    expect(await screen.findByText('Nenhum processo encontrado.')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/processes?tab=runs&situation=late');
    expect(callsOf(sent).filter((c) => c.startsWith('GET /api/processes/?') || c === 'GET /api/processes/').map((c) => decodeURIComponent(c))).toEqual([
      'GET /api/processes/',
      'GET /api/processes/?q=câmeras',
      'GET /api/processes/?q=câmeras&situation=late',
    ]);
  });

  it('vazio: leva aos modelos; com setor, diz que não há processo no setor', async () => {
    stubProcesses(EDIT, (request, url) => (get(request, url, '/api/processes/') ? page([]) : undefined));
    renderAt('/processes?tab=runs', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Escolher um modelo' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/processes'));
    cleanup();

    stubProcesses(EDIT, (request, url) => (get(request, url, '/api/processes/') ? page([]) : undefined));
    renderAt('/processes?tab=runs&sector=Compras', <AppRoutes />);
    expect(await screen.findByText('Nenhum processo neste setor.')).toBeTruthy();
  });
});

describe('prazos e produtividade', () => {
  it('pontualidade e horas do resumo, mais os indicadores do catálogo', async () => {
    stubProcesses(VIEW);
    renderAt('/processes?tab=metrics', <AppRoutes />);
    expect(await screen.findByText('75%')).toBeTruthy();
    expect(screen.getByText('12,5')).toBeTruthy();
    expect(screen.getByText('Prazo médio de compra')).toBeTruthy();
  });
});
