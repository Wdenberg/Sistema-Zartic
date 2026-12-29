// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, json, stubModuleApi, validationError, type Route } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { TriageCandidate } from '../api.ts';
import { prepareFiles, ImportMessages } from '../components/ImportDialog.tsx';
import { ASSESSMENT_ID, CANDIDATE_ID, fakeAssessment, fakeCandidate, QUESTIONNAIRES, SELECTIONS, SETTINGS, SUMMARY } from '../test-recruitment.ts';

/**
 * Recrutamento (F04, RF-60 a RF-64): a triagem vem pronta da API (ordem, pontuação, grupo); os filtros vão para a API
 * e para a URL (só ids e valores fixos); carga, vazio e erro; revisão com `400` no campo e `409` que guarda o texto;
 * cadastro manual; importação de questionários com a recusa por arquivo; CSV; e quem só consulta não vê as ações.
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
});
afterAll(() => setBrowserPath('/'));

const VIEW = ['home:view', 'recruitment:view'];
const EDIT = ['home:view', 'recruitment:edit', 'recruitment:view'];
const CANDIDATE_URL = `/api/recruitment/candidates/${CANDIDATE_ID}`;

const get = (request: Request, url: URL, path: string) => request.method === 'GET' && url.pathname === path;
const page = (items: unknown[], nextCursor: string | null = null) => json(200, { items, nextCursor });

/** API de Recrutamento: as rotas do teste e, se elas não responderem, um padrão com um candidato. */
function stubRecruitment(scopes: string[], route: Route = () => undefined, candidates: () => TriageCandidate[] = () => [fakeCandidate()]) {
  const sent = stubModuleApi(scopes, async (request, url) => {
    const answer = await route(request, url);
    if (answer) return answer;
    if (get(request, url, '/api/recruitment/candidates')) return page(candidates());
    if (get(request, url, '/api/recruitment/candidates/summary')) return json(200, SUMMARY);
    if (get(request, url, CANDIDATE_URL)) return json(200, candidates()[0]);
    if (get(request, url, '/api/recruitment/settings')) return json(200, SETTINGS);
    if (get(request, url, '/api/recruitment/questionnaires')) return json(200, { items: QUESTIONNAIRES });
    if (get(request, url, '/api/recruitment/assessments')) return page([fakeAssessment()]);
    if (get(request, url, `/api/recruitment/assessments/${ASSESSMENT_ID}`)) return json(200, fakeAssessment());
    if (get(request, url, '/api/recruitment')) return url.searchParams.get('kind') === 'selection' ? page(SELECTIONS) : page([]);
    return undefined;
  });
  return sent;
}

const bodies = async (sent: Request[], method: string, path: string) =>
  Promise.all(sent.filter((r) => r.method === method && new URL(r.url).pathname === path).map((r) => r.json() as Promise<unknown>));

/** A janela depois de carregar: enquanto carrega, ela é outro elemento (o aviso de carga). */
async function loadedDialog(label: string | RegExp) {
  return (await screen.findByLabelText(label)).closest('dialog') as HTMLElement;
}

async function openCandidate(name = 'Candidata Fictícia') {
  fireEvent.click(await screen.findByRole('button', { name: `Ver análise de ${name}` }));
  return loadedDialog('Etapa da seleção');
}

describe('triagem', () => {
  it('contadores do resumo, catálogo, resultados e candidatos na ordem da API; filtros padrão vão para a API', async () => {
    const sent = stubRecruitment(EDIT, () => undefined, () => [
      fakeCandidate({ name: 'Primeira Fictícia', id: '00000000-0000-4000-8000-0000000000a1', distanceGroup: 0, distance: { Olinda: 3, Paiva: null } }),
      fakeCandidate({ name: 'Segunda Fictícia', id: '00000000-0000-4000-8000-0000000000a2', score: 55, stability: null }),
    ]);
    renderAt('/recruitment', <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Encontre quem combina com a operação.' })).toBeTruthy();
    const cards = await screen.findAllByRole('button', { name: /^Ver análise de / });
    expect(cards.map((b) => b.getAttribute('aria-label'))).toEqual(['Ver análise de Primeira Fictícia', 'Ver análise de Segunda Fictícia']);
    expect(screen.getByText('3 km · Olinda')).toBeTruthy();
    expect(screen.getByLabelText('Pontuação 55 de 100')).toBeTruthy();
    const stats = document.querySelector('.rc-stats') as HTMLElement;
    await waitFor(() => expect(within(stats).getByText('Distâncias a confirmar').previousElementSibling?.textContent).toBe('9'));
    expect(within(stats).getByText('Candidatos únicos').previousElementSibling?.textContent).toBe('12');
    expect(screen.getByRole('link', { name: 'Abrir questionário: Técnico de manutenção' }).getAttribute('href')).toBe('/questionarios/index.html?vaga=manutencao');
    expect(await screen.findByRole('button', { name: 'Ver análise do resultado de Pessoa Avaliada' })).toBeTruthy();
    expect(screen.getByText(/Rua Fictícia, 1, Olinda\/PE/)).toBeTruthy();

    const calls = callsOf(sent);
    expect(calls).toContain('GET /api/recruitment/candidates?base=Olinda');
    expect(calls).toContain('GET /api/recruitment/candidates/summary?base=Olinda');
    expect(calls).toContain('GET /api/recruitment?kind=selection&limit=100');
    // O histórico das importações só é pedido quando o bloco abre.
    expect(calls.some((c) => c.includes('kind=run'))).toBe(false);
  });

  it('seleção, base, critério e etapa vão para a API e para a URL; nada de dado pessoal na URL', async () => {
    const sent = stubRecruitment(VIEW);
    renderAt('/recruitment', <AppRoutes />);
    await screen.findByRole('button', { name: 'Ver análise de Candidata Fictícia' });
    await screen.findByRole('option', { name: 'Seleção fictícia de técnicos' });

    fireEvent.change(screen.getByLabelText('Seleção'), { target: { value: 'selecao-ficticia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Paiva' }));
    fireEvent.change(screen.getByLabelText('Critério'), { target: { value: 'near' } });
    fireEvent.change(screen.getByLabelText('Etapa'), { target: { value: 'Entrevistar' } });

    await waitFor(() =>
      expect(callsOf(sent)).toContain('GET /api/recruitment/candidates?base=Paiva&selection=selecao-ficticia&reviewStatus=Entrevistar&criterion=near'),
    );
    expect(callsOf(sent)).toContain('GET /api/recruitment/candidates/summary?base=Paiva&selection=selecao-ficticia');
    expect(screen.getByRole('button', { name: 'Paiva' }).getAttribute('aria-pressed')).toBe('true');
    const search = screen.getByTestId('location').textContent?.split('?')[1];
    expect(Object.fromEntries(new URLSearchParams(search))).toEqual({
      selection: 'selecao-ficticia',
      base: 'Paiva',
      criterion: 'near',
      status: 'Entrevistar',
    });
    expect(screen.getByText(/Recorte: Novembro de 2026 · 30 mensagens examinadas/)).toBeTruthy();
  });

  it('RF-65: a busca vai no corpo de um POST, com os filtros e o cursor, e nunca na URL; limpar volta à triagem', async () => {
    const other = fakeCandidate({ name: 'Achada Fictícia', id: '00000000-0000-4000-8000-0000000000a3' });
    const next = fakeCandidate({ name: 'Seguinte Fictícia', id: '00000000-0000-4000-8000-0000000000a4' });
    const sent = stubRecruitment(VIEW, async (request, url) => {
      if (request.method !== 'POST' || url.pathname !== '/api/recruitment/candidates/search') return undefined;
      const body = (await request.clone().json()) as { cursor?: string };
      return body.cursor ? page([next]) : page([other], 'cursor-2');
    });
    renderAt('/recruitment?criterion=near', <AppRoutes />);
    await screen.findByRole('button', { name: 'Ver análise de Candidata Fictícia' });

    const search = screen.getByRole('searchbox', { name: 'Buscar candidato' });
    fireEvent.change(search, { target: { value: 'ach' } });
    fireEvent.change(search, { target: { value: ' achada ' } });
    expect(await screen.findByRole('button', { name: 'Ver análise de Achada Fictícia' })).toBeTruthy();
    expect(screen.getByText('Os contadores e o CSV seguem os filtros da tela, sem a busca.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByRole('button', { name: 'Ver análise de Seguinte Fictícia' })).toBeTruthy();

    expect(await bodies(sent, 'POST', '/api/recruitment/candidates/search')).toEqual([
      { q: 'achada', base: 'Olinda', criterion: 'near', limit: 50 },
      { q: 'achada', base: 'Olinda', criterion: 'near', limit: 50, cursor: 'cursor-2' },
    ]);
    expect(sent.some((r) => r.url.includes('achada'))).toBe(false);
    expect(screen.getByTestId('location').textContent).toBe('/recruitment?criterion=near');

    fireEvent.change(search, { target: { value: '' } });
    expect(await screen.findByRole('button', { name: 'Ver análise de Candidata Fictícia' })).toBeTruthy();
  });

  it('valor estranho na URL vale como o padrão', async () => {
    const sent = stubRecruitment(VIEW);
    renderAt('/recruitment?base=Recife&criterion=perto&status=Qualquer&selection=%3Cscript%3E', <AppRoutes />);
    await screen.findByRole('button', { name: 'Ver análise de Candidata Fictícia' });
    expect(callsOf(sent)).toContain('GET /api/recruitment/candidates?base=Olinda');
  });

  it('"Carregar mais" traz a página seguinte com o cursor e não repete quem já apareceu', async () => {
    const first = fakeCandidate({ name: 'Primeira Fictícia', id: '00000000-0000-4000-8000-0000000000a1' });
    const second = fakeCandidate({ name: 'Segunda Fictícia', id: '00000000-0000-4000-8000-0000000000a2' });
    const sent = stubRecruitment(VIEW, (request, url) => {
      if (!get(request, url, '/api/recruitment/candidates')) return undefined;
      return url.searchParams.get('cursor') ? page([first, second]) : page([first], 'cursor-2');
    });
    renderAt('/recruitment', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByRole('button', { name: 'Ver análise de Segunda Fictícia' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Ver análise de Primeira Fictícia' })).toHaveLength(1);
    expect(callsOf(sent)).toContain('GET /api/recruitment/candidates?base=Olinda&cursor=cursor-2');
  });

  it('vazio e erro', async () => {
    stubRecruitment(VIEW, () => undefined, () => []);
    renderAt('/recruitment', <AppRoutes />);
    expect(await screen.findByText('Nenhum candidato corresponde aos filtros.')).toBeTruthy();
    cleanup();

    stubRecruitment(VIEW, (request, url) =>
      get(request, url, '/api/recruitment/candidates') ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.') : undefined,
    );
    renderAt('/recruitment', <AppRoutes />);
    expect(await screen.findByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('Exportar CSV baixa o arquivo da API com o nome do Content-Disposition', async () => {
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => (blobs.push(blob), 'blob:csv'), revokeObjectURL: () => {} }));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    const sent = stubRecruitment(VIEW, (request, url) =>
      get(request, url, '/api/recruitment/candidates/export.csv')
        ? new Response('\uFEFFNome\r\n', { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="zartic-recrutamento-olinda.csv"' } })
        : undefined,
    );
    renderAt('/recruitment', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar CSV' }));
    await waitFor(() => expect(names).toEqual(['zartic-recrutamento-olinda.csv']));
    expect(blobs).toHaveLength(1);
    expect(callsOf(sent)).toContain('GET /api/recruitment/candidates/export.csv?base=Olinda');
  });

  it('422 do CSV (acima do teto) aparece na tela', async () => {
    stubRecruitment(VIEW, (request, url) =>
      get(request, url, '/api/recruitment/candidates/export.csv')
        ? apiError(422, 'UNPROCESSABLE_ENTITY', 'O CSV passa de 2000 candidatos. Escolha uma seleção ou filtre por etapa e critério.')
        : undefined,
    );
    renderAt('/recruitment', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar CSV' }));
    expect(await screen.findByText(/O CSV passa de 2000 candidatos/)).toBeTruthy();
  });
});

describe('acesso', () => {
  it('só consulta: sem Bases, Importar e Cadastrar; a análise abre só para leitura', async () => {
    const sent = stubRecruitment(VIEW);
    renderAt('/recruitment', <AppRoutes />);
    await screen.findByRole('button', { name: 'Exportar CSV' });
    for (const name of ['Bases', 'Importar resultados', 'Cadastrar candidato']) expect(screen.queryByRole('button', { name })).toBeNull();

    const dialog = await openCandidate();
    expect(within(dialog).getByLabelText('Etapa da seleção').matches(':disabled')).toBe(true);
    expect(within(dialog).queryByRole('button', { name: 'Salvar revisão' })).toBeNull();
    expect(within(dialog).getByText(/Acesso de consulta/)).toBeTruthy();
    expect(sent.some((r) => r.method !== 'GET')).toBe(false);
  });
});

describe('revisão do candidato', () => {
  it('salva só o que mudou, com a revision; a mensagem aparece e a janela fecha', async () => {
    const sent = stubRecruitment(EDIT, (request, url) => (request.method === 'PATCH' && url.pathname === CANDIDATE_URL ? json(200, fakeCandidate({ revision: 2 })) : undefined));
    renderAt('/recruitment', <AppRoutes />);
    const dialog = await openCandidate();
    expect(within(dialog).getByRole('link', { name: /Abrir e-mail · Currículo/ }).getAttribute('href')).toBe('https://mail.google.com/mail/u/0/#all/abc');

    fireEvent.change(within(dialog).getByLabelText('Distância até Olinda (km)'), { target: { value: '7,5' } });
    fireEvent.change(within(dialog).getByLabelText('Fonte, trajeto e data · Olinda'), { target: { value: 'Rota fictícia, 01/12/2026' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Revisão de Candidata Fictícia salva.')).toBeTruthy();
    expect(await bodies(sent, 'PATCH', CANDIDATE_URL)).toEqual([{ revision: 1, distance: { Olinda: 7.5 }, distanceEvidence: { Olinda: 'Rota fictícia, 01/12/2026' } }]);
  });

  it('regras da RN-52 conferidas antes do envio; 400 da API vai para o campo', async () => {
    const sent = stubRecruitment(EDIT, (request, url) =>
      request.method === 'PATCH' && url.pathname === CANDIDATE_URL ? validationError([{ field: 'body.distanceEvidence.Olinda', message: 'Evidência recusada pela API.' }]) : undefined,
    );
    renderAt('/recruitment', <AppRoutes />);
    const dialog = await openCandidate();

    // A justificativa só é obrigatória (e anunciada assim) numa decisão.
    expect(within(dialog).getByLabelText(/Observações \/ justificativa da decisão/).getAttribute('aria-required')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Etapa da seleção'), { target: { value: 'Não avançar' } });
    expect(within(dialog).getByLabelText(/Observações \/ justificativa da decisão/).getAttribute('aria-required')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão' }));
    expect(await within(dialog).findByText('Registre a justificativa da decisão humana.')).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByLabelText(/Observações \/ justificativa da decisão/));
    expect(sent.some((r) => r.method === 'PATCH')).toBe(false);

    fireEvent.change(within(dialog).getByLabelText('Etapa da seleção'), { target: { value: 'A revisar' } });
    fireEvent.change(within(dialog).getByLabelText('Distância até Olinda (km)'), { target: { value: '3' } });
    fireEvent.change(within(dialog).getByLabelText('Fonte, trajeto e data · Olinda'), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão' }));
    expect(await within(dialog).findByText('Evidência recusada pela API.')).toBeTruthy();
    expect(within(dialog).getByLabelText('Fonte, trajeto e data · Olinda').getAttribute('aria-invalid')).toBe('true');
  });

  it('409: "Recarregar" traz a versão atual sem perder o que foi digitado e salva com a revision nova', async () => {
    let candidate = fakeCandidate();
    let conflict = true;
    const sent = stubRecruitment(
      EDIT,
      (request, url) =>
        request.method === 'PATCH' && url.pathname === CANDIDATE_URL
          ? conflict
            ? apiError(409, 'REVISION_CONFLICT', 'A revisão enviada não é a atual.')
            : json(200, { ...candidate, revision: 4 })
          : undefined,
      () => [candidate],
    );
    renderAt('/recruitment', <AppRoutes />);
    const dialog = await openCandidate();
    fireEvent.change(within(dialog).getByLabelText(/Observações \/ justificativa da decisão/), { target: { value: 'Minha observação' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão' }));
    expect(await within(dialog).findByText('Este registro mudou em outra sessão.')).toBeTruthy();

    // A outra sessão moveu a candidata para "Entrevistar".
    candidate = { ...candidate, reviewStatus: 'Entrevistar', revision: 3 };
    conflict = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recarregar' }));
    expect(await within(dialog).findByText(/Mudou na outra sessão: Etapa da seleção/)).toBeTruthy();
    expect((within(dialog).getByLabelText(/Observações \/ justificativa da decisão/) as HTMLTextAreaElement).value).toBe('Minha observação');
    expect((within(dialog).getByLabelText('Etapa da seleção') as HTMLSelectElement).value).toBe('Entrevistar');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await bodies(sent, 'PATCH', CANDIDATE_URL)).toEqual([
      { revision: 1, notes: 'Minha observação' },
      { revision: 3, notes: 'Minha observação' },
    ]);
  });
});

describe('cadastro, bases e questionários', () => {
  it('cadastrar candidato: 400 no campo, com o foco nele; depois cria e avisa', async () => {
    let invalid = true;
    const sent = stubRecruitment(EDIT, (request, url) => {
      if (request.method !== 'POST' || url.pathname !== '/api/recruitment/candidates') return undefined;
      return invalid ? validationError([{ field: 'body.email', message: 'Informe um e-mail válido.' }]) : json(201, fakeCandidate({ name: 'Nova Fictícia', origin: 'manual' }));
    });
    renderAt('/recruitment', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cadastrar candidato' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Nome').getAttribute('aria-required')).toBe('true');
    expect(within(dialog).getByLabelText('E-mail (opcional)').getAttribute('aria-required')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Nome'), { target: { value: 'Nova Fictícia' } });
    fireEvent.change(within(dialog).getByLabelText('E-mail (opcional)'), { target: { value: 'nova@' } });
    fireEvent.change(within(dialog).getByLabelText('Vínculo de 24 meses'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cadastrar candidato' }));

    expect(await within(dialog).findByText('Informe um e-mail válido.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByLabelText('E-mail (opcional)')));

    invalid = false;
    fireEvent.change(within(dialog).getByLabelText('E-mail (opcional)'), { target: { value: 'nova@exemplo.invalid' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cadastrar candidato' }));
    expect(await screen.findByText('Nova Fictícia cadastrado na etapa A revisar.')).toBeTruthy();
    expect((await bodies(sent, 'POST', '/api/recruitment/candidates')).at(-1)).toEqual({
      name: 'Nova Fictícia',
      email: 'nova@exemplo.invalid',
      stability: 1,
      operations: 0,
    });
  });

  it('bases: atualiza com a revision lida', async () => {
    const sent = stubRecruitment(EDIT, (request, url) =>
      request.method === 'PUT' && url.pathname === '/api/recruitment/settings' ? json(200, { ...SETTINGS, Paiva: 'Rua B, 2', revision: 3 }) : undefined,
    );
    renderAt('/recruitment', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bases' }));
    const dialog = await loadedDialog('Paiva');
    fireEvent.change(within(dialog).getByLabelText('Paiva'), { target: { value: 'Rua B, 2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar bases' }));
    expect(await screen.findByText('Bases da vaga salvas.')).toBeTruthy();
    expect(await bodies(sent, 'PUT', '/api/recruitment/settings')).toEqual([{ Olinda: SETTINGS.Olinda, Paiva: 'Rua B, 2', revision: 2 }]);
  });

  it('importar: o 400 por arquivo mostra o nome de cada arquivo recusado; o sucesso mostra o resumo', async () => {
    let reject = true;
    const sent = stubRecruitment(EDIT, (request, url) => {
      if (request.method !== 'POST' || url.pathname !== '/api/recruitment/questionnaires/import') return undefined;
      return reject
        ? validationError([{ field: 'body.responses.1', message: 'Questionário de vaga desconhecida.' }])
        : json(200, { added: 1, existing: 1, total: 2, ids: [ASSESSMENT_ID, 'b'.repeat(64)] });
    });
    renderAt('/recruitment', <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Importar resultados' }));
    const dialog = await screen.findByRole('dialog');
    const files = [new File(['{"schema":"v7"}'], 'a.json', { type: 'application/json' }), new File(['{"schema":"x"}'], 'b.json', { type: 'application/json' })];
    fireEvent.change(within(dialog).getByLabelText('Arquivos de resultados'), { target: { files } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Importar e analisar' }));
    expect(await within(dialog).findByText('b.json: Questionário de vaga desconhecida.')).toBeTruthy();
    // O campo de arquivos aponta para a lista dos recusados.
    const input = within(dialog).getByLabelText('Arquivos de resultados');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toContain('b.json: Questionário de vaga desconhecida.');

    reject = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Importar e analisar' }));
    expect(await screen.findByText('1 novos resultados; 1 já existentes preservados.')).toBeTruthy();
    expect((await bodies(sent, 'POST', '/api/recruitment/questionnaires/import')).at(-1)).toEqual({ responses: [{ schema: 'v7' }, { schema: 'x' }] });
  });

  it('importar: confere no navegador quantidade, JSON e o lote de currículos do robô', async () => {
    const file = (name: string, text: string) => new File([text], name, { type: 'application/json' });
    expect(await prepareFiles([])).toEqual({ error: ImportMessages.count });
    expect(await prepareFiles(Array.from({ length: 21 }, (_, i) => file(`${i}.json`, '{}')))).toEqual({ error: ImportMessages.count });
    expect(await prepareFiles([file('ruim.json', '{')])).toEqual({ error: ImportMessages.invalidJson('ruim.json') });
    expect(await prepareFiles([file('lote.json', '{"selection":{},"candidates":[]}')])).toEqual({ error: ImportMessages.candidatesBatch('lote.json') });
    expect(await prepareFiles([file('grande.json', JSON.stringify({ a: 'x'.repeat(4 * 1024 * 1024) }))])).toEqual({ error: ImportMessages.size });
    expect(await prepareFiles([file('ok.json', '{"schema":"v7"}')])).toEqual({ responses: [{ schema: 'v7' }], names: ['ok.json'] });
  });

  it('resultado do questionário: "Revisado" pede evidências; a revisão vai com a revision e o filtro de vaga vai para a API', async () => {
    const reviewUrl = `/api/recruitment/assessments/${ASSESSMENT_ID}/review`;
    const sent = stubRecruitment(EDIT, (request, url) =>
      request.method === 'POST' && url.pathname === reviewUrl ? json(200, fakeAssessment({ reviewStatus: 'Revisado', revision: 2 })) : undefined,
    );
    renderAt('/recruitment', <AppRoutes />);
    await screen.findByRole('option', { name: 'Técnico de manutenção' });
    fireEvent.change(screen.getByLabelText('Resultados por vaga'), { target: { value: 'manutencao' } });
    await waitFor(() => expect(callsOf(sent)).toContain('GET /api/recruitment/assessments?role=manutencao'));
    expect(screen.getByTestId('location').textContent).toBe('/recruitment?role=manutencao');

    fireEvent.click(await screen.findByRole('button', { name: 'Ver análise do resultado de Pessoa Avaliada' }));
    const dialog = await loadedDialog('Revisão');
    expect(within(dialog).getByText('Resposta aberta fictícia.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Revisão'), { target: { value: 'Revisado' } });
    expect(within(dialog).getByLabelText('Evidências, respostas abertas e próximos passos').getAttribute('aria-required')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão' }));
    expect(await within(dialog).findByText('Registre as evidências e a avaliação das respostas abertas.')).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Evidências, respostas abertas e próximos passos'), { target: { value: 'Boas respostas.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar revisão' }));
    expect(await screen.findByText('Revisão do resultado de Pessoa Avaliada salva.')).toBeTruthy();
    expect(await bodies(sent, 'POST', reviewUrl)).toEqual([{ reviewStatus: 'Revisado', notes: 'Boas respostas.', revision: 1 }]);
  });
});
