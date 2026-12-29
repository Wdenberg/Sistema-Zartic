// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, deferred, json, stubModuleApi, validationError, type Route } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { Report } from '../api.ts';
import { CORRECTIVE_ID, CUSTOMER_ID, PREVENTIVE_ID, fakeReport, fakeReview } from '../test-report.ts';

/**
 * Relatórios técnicos (F04, ADR-013 §2.8): o relatório pronto da API, sem cálculo no navegador; carga, vazio e erro;
 * cliente e período na URL só como UUID e datas; ações por escopo; a ficha conferida e as notas do período com `400`
 * no campo e `409` que recarrega sem perder o texto; a consulta das fichas no Auvo, uma por vez; CSV e impressão.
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
  vi.restoreAllMocks();
  vi.useRealTimers();
});
afterAll(() => setBrowserPath('/'));

const VIEW = ['home:view', 'reports:view'];
const EDIT = ['home:view', 'reports:edit', 'reports:view'];

const NOVEMBER = `/reports?customerId=${CUSTOMER_ID}&month=2026-11`;
const REPORT_CALL = `GET /api/reports/${CUSTOMER_ID}?from=2026-11-01&to=2026-11-30`;
const isReport = (request: Request, url: URL) => request.method === 'GET' && url.pathname === `/api/reports/${CUSTOMER_ID}`;
const reportCalls = (sent: Request[]) => callsOf(sent).filter((call) => call.startsWith(`GET /api/reports/${CUSTOMER_ID}?`));
const location = () => screen.getByTestId('location').textContent ?? '';
const bodyOf = async (request: Request | undefined) => (await request?.clone().json()) as Record<string, unknown>;
const sentTo = (sent: Request[], method: string, path: string) => sent.filter((r) => r.method === method && new URL(r.url).pathname === path);

/** Relatório de novembro: `report()` devolve o atual (o teste pode trocá-lo); o resto vai para `extra`. */
function stubReports(scopes: string[], report: () => Report = fakeReport, extra?: Route) {
  return stubModuleApi(scopes, async (request, url) => (isReport(request, url) ? json(200, report()) : extra?.(request, url)));
}

async function openDocument() {
  return screen.findByRole('article', { name: 'Relatório técnico de Condomínio Fictício Aurora' });
}

describe('relatório', () => {
  it('sem cliente: convite para escolher, sem consultar a API', async () => {
    const sent = stubReports(VIEW);
    renderAt('/reports', <AppRoutes />);

    expect(await screen.findByText('Escolha um cliente para gerar o relatório.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Relatórios técnicos' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Relatórios mensais' }).getAttribute('aria-current')).toBe('page');
    expect(reportCalls(sent)).toEqual([]);
  });

  it('carregando, depois o documento da API: identificação, seções e só texto (nada vira HTML ou link perigoso)', async () => {
    const response = deferred<Response>();
    const hostile = fakeReport();
    hostile.operations[0]!.title = '<img src=x onerror=alert(1)>';
    hostile.operations[1]!.review!.review.evidence.push({ label: 'Link estranho', stage: 'before', url: 'javascript:alert(1)' });
    const sent = stubModuleApi(VIEW, (request, url) => (isReport(request, url) ? response.promise : undefined));
    renderAt(NOVEMBER, <AppRoutes />);

    expect(await screen.findByText('Gerando o relatório…')).toBeTruthy();
    response.resolve(json(200, hostile));

    const paper = await openDocument();
    expect(reportCalls(sent)).toEqual([REPORT_CALL]);
    expect(within(paper).getAllByText('Condomínio Fictício Aurora').length).toBeGreaterThan(0);
    expect(within(paper).getByText('Rua Fictícia, 100')).toBeTruthy();
    expect(within(paper).getByText('ZT-20261101-1001')).toBeTruthy();
    expect(within(paper).getByRole('heading', { name: '4. Registro consolidado de atendimentos' })).toBeTruthy();
    expect(within(paper).getByRole('heading', { name: '10. Evidências fotográficas e referências' })).toBeTruthy();
    expect(within(paper).getAllByText('<img src=x onerror=alert(1)>').length).toBeGreaterThan(0);
    expect(paper.querySelector('img')).toBeNull();
    expect(within(paper).getByRole('link', { name: 'Abrir evidência' }).getAttribute('href')).toBe('https://arquivos.exemplo.invalid/motor.jpg');
    expect(within(paper).getByText('Link inválido')).toBeTruthy();
    expect(paper.querySelector('a[href^="javascript"]')).toBeNull();
    // Os indicadores vêm prontos da API (RN-31): o tempo médio é o dela.
    expect(within(paper).getAllByText('2h 0min').length).toBeGreaterThan(0);
  });

  it('erro ao carregar: a mensagem da API e "Tentar novamente"', async () => {
    let fail = true;
    const sent = stubModuleApi(VIEW, (request, url) =>
      isReport(request, url) ? (fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-500') : json(200, fakeReport())) : undefined,
    );
    renderAt(NOVEMBER, <AppRoutes />);

    expect(await screen.findByText('Erro interno. Tente novamente.')).toBeTruthy();
    expect(screen.getByText(/req-500/)).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await openDocument()).toBeTruthy();
    expect(reportCalls(sent)).toEqual([REPORT_CALL, REPORT_CALL]);
  });

  it('período que a API recusaria: a mensagem dela, sem consultar', async () => {
    const sent = stubReports(VIEW);
    renderAt(`/reports?customerId=${CUSTOMER_ID}&from=2026-11-10&to=2026-11-01`, <AppRoutes />);

    expect(await screen.findByText('O fim do período deve ser posterior ao início.')).toBeTruthy();
    expect(reportCalls(sent)).toEqual([]);
    // As duas datas apontam para o aviso.
    for (const label of ['De', 'Até']) {
      const input = screen.getByLabelText(label);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe('O fim do período deve ser posterior ao início.');
    }
  });

  it('cliente inválido na URL: tratado como nenhum cliente', async () => {
    const sent = stubReports(VIEW);
    renderAt('/reports?customerId=nao-e-uuid&month=2026-11', <AppRoutes />);

    expect(await screen.findByText('Escolha um cliente para gerar o relatório.')).toBeTruthy();
    expect(reportCalls(sent)).toEqual([]);
  });

  it('período que ainda não começou: aviso, sem documento', async () => {
    const future = fakeReport();
    future.analysis.future = true;
    stubReports(VIEW, () => future);
    renderAt(NOVEMBER, <AppRoutes />);

    expect(await screen.findByText('O período selecionado ainda não começou.')).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exportar dados' })).toBeNull();
  });

  it('sincronização incompleta (RN-25): aviso com os meses e o link para Integrações a quem a vê', async () => {
    const partial = fakeReport();
    partial.coverage.tickets = { ...partial.coverage.tickets, available: false, status: 'not_synced', missingMonths: ['2026-11'] };
    stubReports([...VIEW, 'integrations:view'], () => partial);
    renderAt(NOVEMBER, <AppRoutes />);

    expect(await screen.findByText(/A sincronização com o Auvo não está completa neste período/)).toBeTruthy();
    expect(screen.getByText(/Chamados: novembro de 2026\./i)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sincronizar em Integrações' }).getAttribute('href')).toBe('/integrations');
  });

  it('cliente e período: só o UUID e as datas vão para a URL; trocar o período consulta de novo', async () => {
    const sent = stubReports(VIEW, fakeReport, (request, url) =>
      request.method === 'GET' && url.pathname === '/api/customers'
        ? json(200, { items: [{ id: CUSTOMER_ID, name: 'Condomínio Fictício Aurora', document: '', sourceId: '1001' }], nextCursor: null })
        : undefined,
    );
    renderAt('/reports?month=2026-11', <AppRoutes />);
    await screen.findByText('Escolha um cliente para gerar o relatório.');

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.change(screen.getByLabelText('Buscar cliente'), { target: { value: 'Aurora' } });
      act(() => {
        vi.advanceTimersByTime(300);
      });
    } finally {
      vi.useRealTimers();
    }
    fireEvent.click(await screen.findByRole('button', { name: /Condomínio Fictício Aurora/ }));

    await openDocument();
    expect(location()).toBe(`/reports?month=2026-11&customerId=${CUSTOMER_ID}`);
    expect(location()).not.toContain('Aurora');
    expect(callsOf(sent)).toContain('GET /api/customers?q=Aurora&limit=8');

    fireEvent.change(screen.getByLabelText('Competência'), { target: { value: '2026-10' } });
    await waitFor(() => expect(reportCalls(sent).at(-1)).toBe(`GET /api/reports/${CUSTOMER_ID}?from=2026-10-01&to=2026-10-31`));

    fireEvent.change(screen.getByLabelText('Período'), { target: { value: 'range' } });
    await waitFor(() => expect(location()).toBe(`/reports?customerId=${CUSTOMER_ID}&from=2026-10-01&to=2026-10-31`));
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-11-15' } });
    await waitFor(() => expect(reportCalls(sent).at(-1)).toBe(`GET /api/reports/${CUSTOMER_ID}?from=2026-10-01&to=2026-11-15`));

    fireEvent.click(screen.getByRole('button', { name: 'Trocar cliente' }));
    await waitFor(() => expect(location()).toBe('/reports?from=2026-10-01&to=2026-11-15'));
    expect(await screen.findByText('Escolha um cliente para gerar o relatório.')).toBeTruthy();
  });

  it('registro consolidado: os filtros valem dentro do relatório carregado, sem nova consulta', async () => {
    const sent = stubReports(VIEW);
    renderAt(NOVEMBER, <AppRoutes />);
    const paper = await openDocument();
    const register = within(paper).getByRole('region', { name: '4. Registro consolidado de atendimentos' });

    expect(within(register).getByText(/^2 de 2 OS nesta lista\./)).toBeTruthy();
    fireEvent.change(within(register).getByLabelText('Situação'), { target: { value: 'open' } });
    expect(within(register).getByText(/^1 de 2 OS nesta lista\./)).toBeTruthy();
    fireEvent.change(within(register).getByLabelText('Situação'), { target: { value: 'all' } });
    fireEvent.change(within(register).getByLabelText('Pesquisar'), { target: { value: 'guarita' } });
    expect(within(register).getByText(/^1 de 2 OS nesta lista\./)).toBeTruthy();
    expect(reportCalls(sent)).toEqual([REPORT_CALL]);
    expect(location()).toBe(NOVEMBER);
  });
});

describe('escopos', () => {
  it('só reports:view: lê, exporta e imprime; sem revisar fichas, sem notas e sem consultar o Auvo', async () => {
    stubReports(VIEW);
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();

    expect(screen.queryByRole('button', { name: /Analisar \/ completar ficha/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Revisar resumo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Consultar fichas completas/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Exportar dados' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Relatório completo / PDF' })).toBeTruthy();
  });

  it('records:edit sem reports:edit: consulta as fichas no Auvo, mas não revisa', async () => {
    stubReports([...VIEW, 'records:edit', 'records:view']);
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();

    expect(screen.getByRole('button', { name: /Consultar fichas completas e reanalisar/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Analisar \/ completar ficha/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Revisar resumo/ })).toBeNull();
  });

  it('sem reports:view: "Área sem permissão" e nenhuma chamada a /api/reports', async () => {
    const sent = stubReports(['home:view']);
    renderAt(NOVEMBER, <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(callsOf(sent).filter((call) => call.includes('/api/reports'))).toEqual([]);
  });

  it('403 forçado ao salvar a ficha: a mensagem da API, sem encerrar a sessão', async () => {
    stubReports(EDIT, fakeReport, (request) =>
      request.method === 'PUT' ? apiError(403, 'FORBIDDEN', 'Você não tem permissão para esta operação.') : undefined,
    );
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Analisar / completar ficha da OS 9002' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Ficha técnica · OS 9002' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar ficha conferida' }));

    expect(await within(dialog).findByText('Você não tem permissão para esta operação.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Relatórios técnicos' })).toBeTruthy();
  });
});

describe('ficha conferida', () => {
  const reviewPath = (id: string) => `/api/reports/reviews/${id}`;

  it('sem revisão: abre com a sugestão da análise; salva sem revision, com as horas em UTC; fecha, avisa e relê', async () => {
    const sent = stubReports(EDIT, fakeReport, (request, url) =>
      request.method === 'PUT' && url.pathname === reviewPath(PREVENTIVE_ID) ? json(200, { ...fakeReview(), operationId: PREVENTIVE_ID, revision: 1 }) : undefined,
    );
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Analisar / completar ficha da OS 9001' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Ficha técnica · OS 9001' });
    expect(within(dialog).getByText(/Esta OS ainda não tem ficha conferida/)).toBeTruthy();
    expect((within(dialog).getByLabelText('Local específico') as HTMLInputElement).value).toBe('Guarita');
    expect((within(dialog).getByLabelText('Demanda recebida em') as HTMLInputElement).value).toBe('2026-11-05T09:00');
    // O plano de ação sugerido (RN-39) só aparece como referência; não vem preenchido.
    expect(within(dialog).getByText(/Avaliar a troca dos conectores da guarita/)).toBeTruthy();
    expect((within(dialog).getByLabelText('Providência necessária') as HTMLTextAreaElement).value).toBe('');

    fireEvent.change(within(dialog).getByLabelText('Conferido por'), { target: { value: 'Analista Fictícia' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar ficha conferida' }));

    expect(await screen.findByText('Ficha da OS 9001 conferida e salva. O relatório foi atualizado.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    const [put] = sentTo(sent, 'PUT', reviewPath(PREVENTIVE_ID));
    const body = await bodyOf(put);
    expect(body).not.toHaveProperty('revision');
    expect(body.review).toMatchObject({
      reviewedBy: 'Analista Fictícia',
      type: 'preventive',
      demandAt: '2026-11-05T12:00:00.000Z',
      startedAt: null,
      occurrences: [{ system: 'Câmeras / CFTV', location: 'Guarita', result: 'normalized' }],
      action: { description: '', dueAt: null },
    });
    await waitFor(() => expect(reportCalls(sent)).toEqual([REPORT_CALL, REPORT_CALL]));
  });

  it('ficha reaberta antes da releitura: usa a revision que a API acabou de devolver (sem 409)', async () => {
    let reads = 0;
    const pendingReread = deferred<Response>();
    let revision = 0;
    const sent = stubModuleApi(EDIT, async (request, url) => {
      if (isReport(request, url)) return reads++ === 0 ? json(200, fakeReport()) : pendingReread.promise;
      if (request.method === 'PUT' && url.pathname === reviewPath(PREVENTIVE_ID)) {
        revision += 1;
        return json(200, { ...fakeReview(), operationId: PREVENTIVE_ID, revision });
      }
      return undefined;
    });
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();

    const saveOnce = async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Analisar / completar ficha da OS 9001' })[0]!);
      const dialog = await screen.findByRole('dialog', { name: 'Ficha técnica · OS 9001' });
      fireEvent.change(within(dialog).getByLabelText('Conferido por'), { target: { value: 'Analista Fictícia' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar ficha conferida' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await saveOnce();
    // A releitura do relatório continua pendente; a ficha é reaberta e salva de novo.
    await waitFor(() => expect(reads).toBe(2));
    await saveOnce();

    const puts = await Promise.all(sentTo(sent, 'PUT', reviewPath(PREVENTIVE_ID)).map(bodyOf));
    expect(puts.map((body) => body.revision)).toEqual([undefined, 1]);
  });

  it('400: a mensagem no campo recusado, com foco nele; o texto digitado continua', async () => {
    stubReports(EDIT, fakeReport, (request) =>
      request.method === 'PUT' ? validationError([{ field: 'body.review.reviewedBy', message: 'Informe quem conferiu a ficha.' }]) : undefined,
    );
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Analisar / completar ficha da OS 9001' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Ficha técnica · OS 9001' });
    fireEvent.change(within(dialog).getByLabelText('Problema / condição encontrada'), { target: { value: 'Texto digitado pela pessoa' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar ficha conferida' }));

    expect(await within(dialog).findByText('Informe quem conferiu a ficha.')).toBeTruthy();
    const field = within(dialog).getByLabelText('Conferido por');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect((within(dialog).getByLabelText('Problema / condição encontrada') as HTMLTextAreaElement).value).toBe('Texto digitado pela pessoa');
  });

  it('409: "Este registro mudou em outra sessão"; "Recarregar" traz a versão atual sem perder o que foi digitado', async () => {
    let current = fakeReport();
    const sent = stubReports(EDIT, () => current, (request, url) => {
      if (request.method !== 'PUT' || url.pathname !== reviewPath(CORRECTIVE_ID)) return undefined;
      return sentTo(sent, 'PUT', reviewPath(CORRECTIVE_ID)).length === 1
        ? apiError(409, 'REVISION_CONFLICT', 'A revisão enviada não é a atual.')
        : json(200, fakeReview({ reviewedBy: 'Minha Revisão' }, 5));
    });
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Analisar / completar ficha da OS 9002' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Ficha técnica · OS 9002' });
    expect(within(dialog).queryByText(/Esta OS ainda não tem ficha conferida/)).toBeNull();
    expect((within(dialog).getByLabelText('Conferido por') as HTMLInputElement).value).toBe('Analista Fictícia');

    fireEvent.change(within(dialog).getByLabelText('Conferido por'), { target: { value: 'Minha Revisão' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar ficha conferida' }));
    expect(await within(dialog).findByText('Este registro mudou em outra sessão.')).toBeTruthy();
    expect((await bodyOf(sentTo(sent, 'PUT', reviewPath(CORRECTIVE_ID))[0])).revision).toBe(3);

    // A outra sessão mudou o diagnóstico (revisão 4).
    current = fakeReport();
    const theirs = fakeReview({}, 4);
    theirs.review.occurrences[0]!.diagnosis = 'Diagnóstico da outra sessão';
    current.operations[1]!.review = theirs;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recarregar' }));

    expect(
      await within(dialog).findByText(
        'Versão atual carregada. Mudou na outra sessão: Equipamentos / locais. O que você não alterou mostra a versão atual. Revise e salve de novo.',
      ),
    ).toBeTruthy();
    expect((within(dialog).getByLabelText('Conferido por') as HTMLInputElement).value).toBe('Minha Revisão');
    expect((within(dialog).getByLabelText('Diagnóstico / causa identificada') as HTMLTextAreaElement).value).toBe('Diagnóstico da outra sessão');
    expect(within(dialog).queryByText('Este registro mudou em outra sessão.')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar ficha conferida' }));
    expect(await screen.findByText('Ficha da OS 9002 conferida e salva. O relatório foi atualizado.')).toBeTruthy();
    const second = await bodyOf(sentTo(sent, 'PUT', reviewPath(CORRECTIVE_ID))[1]);
    expect(second.revision).toBe(4);
    expect(second.review).toMatchObject({ reviewedBy: 'Minha Revisão', occurrences: [{ diagnosis: 'Diagnóstico da outra sessão' }] });
  });

  it('"Consultar ficha / questionário no Auvo" na janela: grava a ficha nova e relê o relatório', async () => {
    const sent = stubReports(EDIT, fakeReport, (request, url) =>
      request.method === 'POST' && url.pathname === `/api/operations/${PREVENTIVE_ID}/technical-detail`
        ? json(200, { ...fakeReport().operations[0], technicalDetail: { collectedAt: '2026-12-15T12:00:00.000Z', report: 'Relato fictício', answers: [], times: [] } })
        : undefined,
    );
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Analisar / completar ficha da OS 9001' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Ficha técnica · OS 9001' });

    fireEvent.click(within(dialog).getByRole('button', { name: /Consultar ficha \/ questionário no Auvo/ }));

    expect(await within(dialog).findByText('Ficha consultada: 0 respostas reconhecidas para conferência.')).toBeTruthy();
    expect(await within(dialog).findByText('Relato fictício')).toBeTruthy();
    await waitFor(() => expect(reportCalls(sent)).toHaveLength(2));
  });
});

describe('consulta das fichas no Auvo', () => {
  const detailPath = (id: string) => `/api/operations/${id}/technical-detail`;

  it('uma OS por vez, só as tarefas; ao fim, relê o relatório e avisa', async () => {
    const sent = stubReports(EDIT, fakeReport, (request, url) =>
      request.method === 'POST' && url.pathname.endsWith('/technical-detail') ? json(200, fakeReport().operations[0]) : undefined,
    );
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();

    fireEvent.click(screen.getByRole('button', { name: /Consultar fichas completas e reanalisar/ }));

    expect(await screen.findByText(/2 fichas consultadas\. Análise atualizada/)).toBeTruthy();
    expect(callsOf(sent).filter((call) => call.startsWith('POST'))).toEqual([`POST ${detailPath(PREVENTIVE_ID)}`, `POST ${detailPath(CORRECTIVE_ID)}`]);
    await waitFor(() => expect(reportCalls(sent)).toHaveLength(2));
  });

  it('para na primeira falha: a mensagem da API e quantas foram consultadas', async () => {
    const sent = stubReports(EDIT, fakeReport, (request, url) => {
      if (request.method !== 'POST') return undefined;
      return url.pathname === detailPath(PREVENTIVE_ID)
        ? apiError(422, 'AUVO_NOT_CONFIGURED', 'Configure as credenciais do Auvo em Integrações.')
        : json(200, fakeReport().operations[1]);
    });
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();

    fireEvent.click(screen.getByRole('button', { name: /Consultar fichas completas e reanalisar/ }));

    expect(await screen.findByText('Configure as credenciais do Auvo em Integrações.')).toBeTruthy();
    expect(screen.getByText('Consulta interrompida depois de 0 de 2 fichas; parte delas pode estar desatualizada.')).toBeTruthy();
    expect(callsOf(sent).filter((call) => call.startsWith('POST'))).toEqual([`POST ${detailPath(PREVENTIVE_ID)}`]);
  });
});

describe('revisão do relatório (notas do período)', () => {
  const notesPath = `/api/reports/${CUSTOMER_ID}/notes`;
  const savedNotes = (revision: number, notes: Partial<NonNullable<Report['notes']>['notes']> = {}): NonNullable<Report['notes']> => ({
    customerId: CUSTOMER_ID,
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    revision,
    updatedAt: '2026-12-01T12:00:00.000Z',
    notes: { responsible: 'Responsável Antigo', reviewedBy: '', scope: '', summary: '', conclusion: '', ...notes },
  });

  it('sem notas: grava as do período exato, sem revision; o resumo revisado entra no relatório', async () => {
    let current = fakeReport();
    const sent = stubReports(EDIT, () => current, (request, url) => {
      if (request.method !== 'PUT' || url.pathname !== notesPath) return undefined;
      current = fakeReport();
      current.notes = savedNotes(1, { responsible: 'Eng. Fictício', summary: 'Resumo escrito pela equipe.' });
      return json(200, current.notes);
    });
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();

    fireEvent.click(screen.getByRole('button', { name: /Revisar resumo \/ conclusão/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Revisão do relatório' });
    fireEvent.change(within(dialog).getByLabelText('Responsável técnico'), { target: { value: 'Eng. Fictício' } });
    fireEvent.change(within(dialog).getByLabelText('Resumo gerencial revisado (opcional)'), { target: { value: 'Resumo escrito pela equipe.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão do relatório' }));

    expect(await screen.findByText('Revisão do relatório salva para este cliente e período.')).toBeTruthy();
    expect(await bodyOf(sentTo(sent, 'PUT', notesPath)[0])).toEqual({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      notes: { responsible: 'Eng. Fictício', reviewedBy: '', scope: '', summary: 'Resumo escrito pela equipe.', conclusion: '' },
    });
    expect(await screen.findByText('Resumo escrito pela equipe.')).toBeTruthy();
  });

  it('409: recarrega a versão atual e mantém o que foi digitado; salva com a revision nova', async () => {
    let current = fakeReport();
    current.notes = savedNotes(2);
    const sent = stubReports(EDIT, () => current, (request, url) => {
      if (request.method !== 'PUT' || url.pathname !== notesPath) return undefined;
      return sentTo(sent, 'PUT', notesPath).length === 1
        ? apiError(409, 'REVISION_CONFLICT', 'A revisão enviada não é a atual.')
        : json(200, savedNotes(6, { responsible: 'Meu Responsável', summary: 'Resumo da outra sessão' }));
    });
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();
    fireEvent.click(screen.getByRole('button', { name: /Revisar resumo \/ conclusão/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Revisão do relatório' });

    fireEvent.change(within(dialog).getByLabelText('Responsável técnico'), { target: { value: 'Meu Responsável' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão do relatório' }));
    expect(await within(dialog).findByText('Este registro mudou em outra sessão.')).toBeTruthy();
    expect((await bodyOf(sentTo(sent, 'PUT', notesPath)[0])).revision).toBe(2);

    current = fakeReport();
    current.notes = savedNotes(5, { summary: 'Resumo da outra sessão' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recarregar' }));

    expect(await within(dialog).findByText(/Mudou na outra sessão: Resumo gerencial\./)).toBeTruthy();
    expect((within(dialog).getByLabelText('Responsável técnico') as HTMLInputElement).value).toBe('Meu Responsável');
    expect((within(dialog).getByLabelText('Resumo gerencial revisado (opcional)') as HTMLTextAreaElement).value).toBe('Resumo da outra sessão');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão do relatório' }));
    expect(await screen.findByText('Revisão do relatório salva para este cliente e período.')).toBeTruthy();
    const second = await bodyOf(sentTo(sent, 'PUT', notesPath)[1]);
    expect(second).toMatchObject({ revision: 5, notes: { responsible: 'Meu Responsável', summary: 'Resumo da outra sessão' } });
  });
});

describe('CSV e impressão', () => {
  it('"Exportar dados": baixa o CSV gerado pela API, com o nome que ela dá', async () => {
    const csv = '﻿OS;Cliente\n9001;Condomínio Fictício Aurora\n';
    const sent = stubReports(VIEW, fakeReport, (request, url) =>
      request.method === 'GET' && url.pathname === `/api/reports/${CUSTOMER_ID}/export.csv`
        ? new Response(csv, {
            status: 200,
            headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="relatorio-aurora-2026-11.csv"' },
          })
        : undefined,
    );
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => (blobs.push(blob), 'blob:relatorio'), revokeObjectURL: () => {} }));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    renderAt(NOVEMBER, <AppRoutes />);
    await openDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Exportar dados' }));

    await waitFor(() => expect(names).toEqual(['relatorio-aurora-2026-11.csv']));
    expect(callsOf(sent)).toContain(`GET /api/reports/${CUSTOMER_ID}/export.csv?from=2026-11-01&to=2026-11-30`);
    // Os bytes como vieram, com o BOM do UTF-8 (o jsdom e o Node têm Uint8Array diferentes: compara como lista).
    expect([...new Uint8Array(await blobs[0]!.arrayBuffer())]).toEqual([...new TextEncoder().encode(csv)]);
  });

  it('"Relatório completo / PDF": imprime o relatório inteiro (sem os filtros da tela) com o título do documento', async () => {
    stubReports(VIEW);
    const seen: { title: string; count: string }[] = [];
    vi.stubGlobal('print', () => {
      seen.push({ title: document.title, count: screen.getByText(/OS nesta lista\./).textContent ?? '' });
    });
    renderAt(NOVEMBER, <AppRoutes />);
    const paper = await openDocument();
    const register = within(paper).getByRole('region', { name: '4. Registro consolidado de atendimentos' });
    fireEvent.change(within(register).getByLabelText('Situação'), { target: { value: 'finished' } });
    const title = document.title;

    fireEvent.click(screen.getByRole('button', { name: 'Relatório completo / PDF' }));

    expect(seen).toEqual([{ title: 'Zartic 360° · Relatório técnico', count: expect.stringMatching(/^2 de 2 OS/) as unknown as string }]);
    expect(document.title).toBe(title);
  });

  it('RN-70: texto da ficha sem conferência aparece na tela e não vai para a impressão; o conferido vai', async () => {
    const secret = 'Moradora Fictícia do apto 101';
    const report = fakeReport();
    const task = report.analysis.tasks[0]!;
    task.pendingEvidence = `Pendência: ${secret}`;
    Object.assign(report.analysis.occurrences[0]!, { type: 'corrective', location: `L ${secret}`, equipment: `E ${secret}`, diagnosis: `D ${secret}`, service: `S ${secret}`, tests: `T ${secret}` });
    report.analysis.locations[0]!.label = `L ${secret}`;
    report.analysis.actions[1]!.reason = `Plano sugerido. Evidência: ${task.pendingEvidence} · Aprovação do cliente`;
    report.analysis.actions.push({ ...report.analysis.actions[1]!, reason: `Motivo em outro formato: ${secret}` });
    report.analysis.issues.push({ operationId: PREVENTIVE_ID, severity: 'yellow', title: 'Possível pendência', detail: task.pendingEvidence });
    report.analysis.cases.push({ ...report.analysis.cases[0]!, key: PREVENTIVE_ID, operationIds: [CORRECTIVE_ID, PREVENTIVE_ID] });
    report.operations[0]!.technicalDetail = {
      collectedAt: '2026-11-06T12:00:00.000Z',
      report: `Relato: ${secret}`,
      answers: [{ question: 'Observação', answer: secret }],
      times: [],
    } as unknown as Report['operations'][number]['technicalDetail'];
    stubReports(VIEW, () => report);
    renderAt(NOVEMBER, <AppRoutes />);
    const paper = await openDocument();

    expect(paper.textContent).toContain(`D ${secret}`);
    expect(paper.textContent).toContain(`Relato: ${secret}`);

    // O que sobra na impressão: a folha de estilo tira `.report-screen-only` (o E2E confere no navegador).
    const printed = paper.cloneNode(true) as HTMLElement;
    for (const element of printed.querySelectorAll('.report-screen-only')) element.remove();
    expect(printed.textContent).not.toContain('Moradora');
    expect(printed.textContent).toContain('Plano sugerido. Evidência: A conferir na ficha · Aprovação do cliente');
    expect(printed.textContent).toContain('Preventiva mensal de CFTV');
    expect(printed.textContent).toContain('Engrenagem gasta');
    expect(printed.textContent).toContain('Portaria social');
    expect(printed.textContent).toContain('Motor no fim da vida útil');
  });
});
