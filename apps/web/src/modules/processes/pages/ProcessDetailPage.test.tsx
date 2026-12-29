// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, json, noContent, stubModuleApi, validationError, type Route } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { Process, ProcessFile } from '../api.ts';
import { FILE_TOO_LARGE } from '../components/StepFiles.tsx';
import { ANA, ASSIGNEES, fakeProcess, fakeStep, PROCESS_ID, SUSPENDED } from '../test-process.ts';

/**
 * Um processo (F04, ADR-013 §2.8): `404`; etapa com o `PATCH` só do que mudou; justificativa exigida; `400` no campo;
 * `409` que recarrega sem perder o texto; `422` da conclusão sem anexo; anexar, baixar e remover; e a etapa só para
 * consulta sem `processes:edit` ou, nos processos de DP, sem `peopleProcesses:edit` (RN-47).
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
const PATH = `/processes/${PROCESS_ID}`;
const DETAIL = `/api/processes/${PROCESS_ID}`;
const STEP_URL = `${DETAIL}/steps/P14-1`;

const FILE: ProcessFile = {
  id: '00000000-0000-4000-8000-0000000000f1',
  stepId: 'P14-1',
  name: 'pedido.pdf',
  mime: 'application/pdf',
  sizeBytes: 2048,
  uploadedBy: ANA,
  uploadedByName: 'Ana Fictícia',
  createdAt: '2026-12-02T12:00:00.000Z',
};

const get = (request: Request, url: URL, path: string) => request.method === 'GET' && url.pathname === path;

/** API do processo: as rotas do teste e, se elas não responderem, o processo dado e os responsáveis. */
function stubDetail(scopes: string[], process: () => Process, route: Route = () => undefined) {
  return stubModuleApi(scopes, async (request, url) => {
    const answer = await route(request, url);
    if (answer) return answer;
    if (get(request, url, DETAIL)) return json(200, process());
    if (get(request, url, '/api/processes/assignees')) return json(200, { items: ASSIGNEES });
    return undefined;
  });
}

async function openStep(name = 'Editar etapa Levantar a necessidade') {
  fireEvent.click(await screen.findByRole('button', { name }));
  return screen.findByRole('dialog', { name: 'Levantar a necessidade' });
}

const patches = (sent: Request[]) => Promise.all(sent.filter((r) => r.method === 'PATCH').map((r) => r.json() as Promise<unknown>));

describe('processo', () => {
  it('etapas com situação e responsável, e o histórico', async () => {
    const process = fakeProcess({
      steps: [
        fakeStep({ assignee: SUSPENDED, assigneeName: 'Carla Suspensa', due: '2099-01-01T12:00:00.000Z' }),
        fakeStep({ id: 'P14-2', title: 'Cotar com fornecedores', status: 'Concluída', originalDue: '2026-11-01T12:00:00.000Z', completedAt: '2026-11-03T12:00:00.000Z' }),
      ],
    });
    stubDetail(EDIT, () => process);
    renderAt(PATH, <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Compra de câmeras fictícias' })).toBeTruthy();
    const [first, second] = document.querySelectorAll<HTMLElement>('.p-step');
    // RN-48: o responsável suspenso continua com o nome gravado, e a etapa fica "Sem responsável".
    await waitFor(() => expect(within(first!).getByText('Sem responsável')).toBeTruthy());
    expect(within(first!).getByText(/Carla Suspensa/)).toBeTruthy();
    expect(within(second!).getByText(/Concluída fora do prazo original/)).toBeTruthy();
    expect(screen.getByText('1 de 2 etapas concluídas')).toBeTruthy();
    expect(screen.getByText('Histórico do processo (1)')).toBeTruthy();
  });

  it('404: "Processo não encontrado." (inclui DP sem acesso, RN-47)', async () => {
    stubDetail(EDIT, () => fakeProcess(), (request, url) => (get(request, url, DETAIL) ? apiError(404, 'NOT_FOUND', 'Processo não encontrado.') : undefined));
    renderAt(PATH, <AppRoutes />);
    expect(await screen.findByText('Processo não encontrado.')).toBeTruthy();
    expect(screen.getByRole('link', { name: '← Todos os processos' }).getAttribute('href')).toBe('/processes?tab=runs');
  });

  it('endereço que não é UUID volta para a lista, sem ir à API', async () => {
    const sent = stubDetail(EDIT, () => fakeProcess(), (request, url) => (url.pathname.startsWith('/api/processes') ? json(200, { items: [], nextCursor: null }) : undefined));
    renderAt('/processes/nao-e-uuid', <AppRoutes />);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/processes'));
    expect(callsOf(sent).some((c) => c.includes('nao-e-uuid'))).toBe(false);
  });
});

describe('etapa', () => {
  it('PATCH só com o que mudou e a revision lida ao abrir; o responsável suspenso que ninguém mexeu não vai', async () => {
    let process = fakeProcess({ steps: [fakeStep({ assignee: SUSPENDED, assigneeName: 'Carla Suspensa' })] });
    const sent = stubDetail(EDIT, () => process, (request, url) => {
      if (request.method === 'PATCH' && url.pathname === STEP_URL) {
        process = { ...process, revision: 4, steps: [fakeStep({ assignee: SUSPENDED, assigneeName: 'Carla Suspensa', notes: 'Pedido enviado' })] };
        return json(200, process);
      }
      return undefined;
    });
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep();
    expect(within(dialog).getByRole('option', { name: 'Carla Suspensa (sem acesso)' })).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Registro da execução / observações'), { target: { value: 'Pedido enviado' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar etapa' }));

    expect(await screen.findByText('Etapa "Levantar a necessidade" salva.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await patches(sent)).toEqual([{ revision: 3, notes: 'Pedido enviado' }]);
  });

  it('bloquear pede a justificativa antes de enviar (RN-42); com ela, vai junto', async () => {
    const process = fakeProcess();
    const sent = stubDetail(EDIT, () => process, (request, url) => (request.method === 'PATCH' && url.pathname === STEP_URL ? json(200, { ...process, revision: 4 }) : undefined));
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep();

    fireEvent.change(within(dialog).getByLabelText('Status'), { target: { value: 'Bloqueada' } });
    expect(within(dialog).getByLabelText('Motivo (bloqueio) — obrigatório').getAttribute('aria-required')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar etapa' }));
    expect(await within(dialog).findByText('Informe o motivo desta alteração.')).toBeTruthy();
    expect(sent.some((r) => r.method === 'PATCH')).toBe(false);

    fireEvent.change(within(dialog).getByLabelText('Motivo (bloqueio) — obrigatório'), { target: { value: 'Aguardando o fornecedor' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar etapa' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await patches(sent)).toEqual([{ revision: 3, status: 'Bloqueada', reason: 'Aguardando o fornecedor' }]);
  });

  it('400 da API vira a mensagem no campo; 422 (concluir sem anexo, RN-41) aparece na janela', async () => {
    let answer = validationError([{ field: 'body.hours', message: 'Horas realizadas inválidas.' }]);
    stubDetail(EDIT, () => fakeProcess(), (request, url) => (request.method === 'PATCH' && url.pathname === STEP_URL ? answer : undefined));
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep();

    fireEvent.change(within(dialog).getByLabelText('Horas realizadas acumuladas'), { target: { value: '2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar etapa' }));
    expect(await within(dialog).findByText('Horas realizadas inválidas.')).toBeTruthy();
    expect(within(dialog).getByLabelText('Horas realizadas acumuladas').getAttribute('aria-invalid')).toBe('true');

    answer = apiError(422, 'UNPROCESSABLE', 'Anexe ao menos um documento para concluir a etapa.');
    fireEvent.change(within(dialog).getByLabelText('Status'), { target: { value: 'Concluída' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar etapa' }));
    expect(await within(dialog).findByText('Anexe ao menos um documento para concluir a etapa.')).toBeTruthy();
  });

  it('403 forçado (sem peopleProcesses:edit, por exemplo): a mensagem da API', async () => {
    stubDetail(EDIT, () => fakeProcess(), (request, url) =>
      request.method === 'PATCH' && url.pathname === STEP_URL ? apiError(403, 'FORBIDDEN', 'Você não tem permissão para alterar Processos de DP.') : undefined,
    );
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep();
    fireEvent.change(within(dialog).getByLabelText('Registro da execução / observações'), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar etapa' }));
    expect(await within(dialog).findByText('Você não tem permissão para alterar Processos de DP.')).toBeTruthy();
  });

  it('409: "Este registro mudou em outra sessão"; "Recarregar" mantém o texto e salva com a revision nova', async () => {
    let process = fakeProcess();
    let conflict = true;
    const sent = stubDetail(EDIT, () => process, (request, url) => {
      if (request.method === 'PATCH' && url.pathname === STEP_URL) {
        return conflict ? apiError(409, 'REVISION_CONFLICT', 'A revisão enviada não é a atual.') : json(200, { ...process, revision: 6 });
      }
      return undefined;
    });
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep();
    fireEvent.change(within(dialog).getByLabelText('Registro da execução / observações'), { target: { value: 'Minha anotação' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar etapa' }));
    expect(await within(dialog).findByText('Este registro mudou em outra sessão.')).toBeTruthy();

    // A outra sessão definiu o responsável da etapa.
    process = { ...process, revision: 5, steps: [fakeStep({ assignee: ANA, assigneeName: 'Ana Fictícia' }), ...process.steps.slice(1)] };
    conflict = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recarregar' }));
    expect(await within(dialog).findByText(/Mudou na outra sessão: Responsável/)).toBeTruthy();
    expect((within(dialog).getByLabelText('Registro da execução / observações') as HTMLTextAreaElement).value).toBe('Minha anotação');
    expect((within(dialog).getByLabelText('Responsável') as HTMLSelectElement).value).toBe(ANA);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar etapa' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await patches(sent)).toEqual([
      { revision: 3, notes: 'Minha anotação' },
      { revision: 5, notes: 'Minha anotação' },
    ]);
  });
});

describe('anexos', () => {
  it('anexar envia multipart e a lista é relida; acima de 10 MB nem sai do navegador', async () => {
    let process = fakeProcess();
    const sent = stubDetail(EDIT, () => process, (request, url) => {
      if (request.method === 'POST' && url.pathname === `${STEP_URL}/files`) {
        process = { ...process, files: [FILE] };
        return json(201, FILE);
      }
      return undefined;
    });
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep();
    const input = within(dialog).getByLabelText('Anexar PDF ou imagem (até 10 MB)');

    const big = new File(['x'], 'grande.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await within(dialog).findByText(FILE_TOO_LARGE)).toBeTruthy();
    expect(sent.some((r) => r.method === 'POST')).toBe(false);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe(FILE_TOO_LARGE);

    fireEvent.change(input, { target: { files: [new File(['%PDF-1.4'], 'pedido.pdf', { type: 'application/pdf' })] } });
    expect(await within(dialog).findByText('Documento "pedido.pdf" salvo.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'pedido.pdf' })).toBeTruthy();
    const upload = sent.find((r) => r.method === 'POST')!;
    expect(upload.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/);
    // Multipart no campo `file`. O conteúdo do arquivo não passa entre o jsdom e o `FormData` do Node: o E2E confere
    // o envio de um PDF de verdade, e a integração da API, o multipart.
    expect(await upload.text()).toContain('name="file"');
  });

  it('baixar pela sessão, com o nome gravado; remover pede confirmação', async () => {
    let process = fakeProcess({ files: [FILE] });
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => (blobs.push(blob), 'blob:anexo'), revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const sent = stubDetail(EDIT, () => process, (request, url) => {
      if (get(request, url, `/api/processes/files/${FILE.id}`)) return new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } });
      if (request.method === 'DELETE' && url.pathname === `/api/processes/files/${FILE.id}`) {
        process = { ...process, files: [] };
        return noContent();
      }
      return undefined;
    });
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep();

    fireEvent.click(within(dialog).getByRole('button', { name: 'pedido.pdf' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(await blobs[0]!.text()).toBe('%PDF-1.4');
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('pedido.pdf');

    // O botão clicado some em cada passo: o foco vai para "Manter", volta ao "Remover" do documento e, depois de
    // remover, segue para o campo de anexo.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover pedido.pdf' }));
    expect(within(dialog).getByText(/Remover este documento\?/)).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Manter' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Manter' }));
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Remover pedido.pdf' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover pedido.pdf' }));
    expect(sent.some((r) => r.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(await within(dialog).findByText('Documento "pedido.pdf" removido.')).toBeTruthy();
    expect(within(dialog).getByText('Nenhum documento anexado.')).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Anexar PDF ou imagem (até 10 MB)'));
    click.mockRestore();
  });

  it('remover o último anexo de etapa concluída: a mensagem da API (RN-41)', async () => {
    stubDetail(EDIT, () => fakeProcess({ steps: [fakeStep({ status: 'Concluída' })], files: [FILE] }), (request, url) =>
      request.method === 'DELETE' && url.pathname === `/api/processes/files/${FILE.id}`
        ? apiError(422, 'UNPROCESSABLE', 'A etapa está concluída e precisa de ao menos um anexo. Reabra a etapa antes de remover o último documento.')
        : undefined,
    );
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover pedido.pdf' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(await within(dialog).findByText(/Reabra a etapa antes de remover o último documento/)).toBeTruthy();
  });
});

describe('só consulta', () => {
  it('sem processes:edit: "Consultar", campos desabilitados, sem anexar nem remover', async () => {
    stubDetail(VIEW, () => fakeProcess({ files: [FILE] }));
    renderAt(PATH, <AppRoutes />);
    const dialog = await openStep('Consultar etapa Levantar a necessidade');
    expect((within(dialog).getByLabelText('Status') as HTMLSelectElement).disabled).toBe(true);
    expect((within(dialog).getByLabelText('Registro da execução / observações') as HTMLTextAreaElement).disabled).toBe(true);
    expect(within(dialog).queryByRole('button', { name: 'Salvar etapa' })).toBeNull();
    expect(within(dialog).queryByLabelText('Anexar PDF ou imagem (até 10 MB)')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Remover pedido.pdf' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'pedido.pdf' })).toBeTruthy();
  });

  it('processo de DP com processes:edit e sem peopleProcesses:edit: só consulta (RN-47)', async () => {
    stubDetail([...EDIT, 'peopleProcesses:view'], () => fakeProcess({ sector: 'DP e RH' }));
    renderAt(PATH, <AppRoutes />);
    expect(await screen.findByRole('button', { name: 'Consultar etapa Levantar a necessidade' })).toBeTruthy();
  });
});
