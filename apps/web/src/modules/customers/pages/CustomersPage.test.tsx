// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, deferred, json, pathOf, stubModuleApi, validationError } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { Customer, ImportItem } from '../api.ts';

/**
 * Carteira de clientes (F04, ADR-013 §2.8): estados de carga, vazio e erro; busca e situação filtradas na API (só a
 * situação na URL); paginação por cursor; ações por escopo; cadastro com 400 virando erro de campo; importação por
 * CSV e pelo Auvo, em lotes, com o erro apontando a linha. Sem edição na API, não há 409 neste módulo.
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
  vi.restoreAllMocks();
  vi.useRealTimers();
});
afterAll(() => setBrowserPath('/'));

const VIEW = ['customers:view', 'home:view'];
const EDIT = ['customers:edit', 'customers:view', 'home:view'];
const EDIT_AUVO = [...EDIT, 'integrations:edit', 'integrations:view'];

let seq = 0;
function fakeCustomer(overrides: Partial<Customer> = {}): Customer {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    source: 'auvo',
    sourceId: `AUVO-${seq}`,
    name: `Cliente Fictício ${seq}`,
    document: '',
    active: true,
    address: null,
    city: null,
    contact: null,
    email: null,
    phone: null,
    attributes: {},
    revision: 1,
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    ...overrides,
  };
}

const condominio = fakeCustomer({ name: 'Condomínio Fictício Aurora', city: 'Olinda', document: '00.000.000/0001-00', sourceId: '1001' });
const manual = fakeCustomer({ name: 'Empresa Fictícia Bela', source: 'manual', sourceId: null, active: false, address: 'Rua Fictícia, 1' });

const page = (items: Customer[], nextCursor: string | null = null) => json(200, { items, nextCursor });
const isList = (request: Request, url: URL) => request.method === 'GET' && url.pathname === '/api/customers';
const dialog = (name: string) => screen.findByRole('dialog', { name });
const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
const bodyOf = async (request: Request) => (await request.clone().json()) as unknown;

/**
 * Digita na busca e passa os 300 ms do debounce num relógio falso, só do `setTimeout` e só nesse trecho: o teste não
 * espera o tempo real (ADR-013 §2.8). O resto (respostas, React Query, `findBy`) volta ao relógio normal.
 */
function typeSearch(...values: string[]) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    for (const value of values) fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar clientes' }), { target: { value } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
  } finally {
    vi.useRealTimers();
  }
}

describe('lista', () => {
  it('carregando, depois a tabela: nome, local, documento, ID, origem e situação; só texto', async () => {
    const response = deferred<Response>();
    stubModuleApi(VIEW, (request, url) => (isList(request, url) ? response.promise : undefined));
    renderAt('/customers', <AppRoutes />);

    expect(await screen.findByText('Carregando clientes…')).toBeTruthy();
    const hostile = fakeCustomer({ name: '<img src=x onerror=alert(1)>', sourceId: '<b>9</b>' });
    response.resolve(page([condominio, manual, hostile]));

    expect(await screen.findByText('Condomínio Fictício Aurora')).toBeTruthy();
    expect(within(rowOf('Condomínio Fictício Aurora')).getByText('Olinda')).toBeTruthy();
    expect(within(rowOf('Condomínio Fictício Aurora')).getByText('00.000.000/0001-00')).toBeTruthy();
    expect(within(rowOf('Condomínio Fictício Aurora')).getByText('1001')).toBeTruthy();
    expect(within(rowOf('Condomínio Fictício Aurora')).getByText('Auvo')).toBeTruthy();
    expect(within(rowOf('Condomínio Fictício Aurora')).getByText('Ativo')).toBeTruthy();
    expect(within(rowOf('Empresa Fictícia Bela')).getByText('Rua Fictícia, 1')).toBeTruthy();
    expect(within(rowOf('Empresa Fictícia Bela')).getByText('Cadastro interno')).toBeTruthy();
    expect(within(rowOf('Empresa Fictícia Bela')).getByText('Cadastro manual')).toBeTruthy();
    expect(within(rowOf('Empresa Fictícia Bela')).getByText('Inativo')).toBeTruthy();
    expect(within(rowOf('Empresa Fictícia Bela')).getByText('—')).toBeTruthy();
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(document.querySelector('main img, table img')).toBeNull();
    // A tabela rola na horizontal no celular: a região recebe foco pelo teclado.
    expect(screen.getByRole('region', { name: 'Tabela de clientes' }).tabIndex).toBe(0);
  });

  it('menu: Clientes aponta para /customers e fica marcado', async () => {
    stubModuleApi(VIEW, (request, url) => (isList(request, url) ? page([condominio]) : undefined));
    renderAt('/customers', <AppRoutes />);

    const link = await screen.findByRole('link', { name: 'Clientes' });
    expect(link.getAttribute('href')).toBe('/customers');
    expect(link.getAttribute('aria-current')).toBe('page');
  });

  it('vazio, sem filtro: convite para importar a quem edita; aviso simples a quem só vê', async () => {
    stubModuleApi(EDIT, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/customers', <AppRoutes />);
    expect(await screen.findByText('Sua carteira, em um só lugar.')).toBeTruthy();
    expect(screen.getByText(/Importe os cadastros do Auvo/)).toBeTruthy();
    cleanup();

    stubModuleApi(VIEW, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/customers', <AppRoutes />);
    expect(await screen.findByText('Ainda não há clientes cadastrados.')).toBeTruthy();
  });

  it('erro ao carregar: a mensagem da API com o código do pedido e "Tentar novamente", que lê de novo', async () => {
    let fail = true;
    stubModuleApi(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      return fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.', 'req-500') : page([condominio]);
    });
    renderAt('/customers', <AppRoutes />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Erro interno. Tente novamente.');
    expect(alert.querySelector('details code')?.textContent).toBe('req-500');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Condomínio Fictício Aurora')).toBeTruthy();
  });

  it('busca na API (depois de 300 ms sem digitar), fora da URL; sem resultado, aviso próprio', async () => {
    const sent = stubModuleApi(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      return url.searchParams.get('q') === '0001' ? page([condominio]) : url.searchParams.has('q') ? page([]) : page([condominio, manual]);
    });
    renderAt('/customers', <AppRoutes />);
    await screen.findByText('Empresa Fictícia Bela');

    typeSearch('0', ' 0001 ');
    await waitFor(() => expect(screen.queryByText('Empresa Fictícia Bela')).toBeNull());
    expect(screen.getByText('Condomínio Fictício Aurora')).toBeTruthy();
    // Uma chamada só pela busca (a do "0" não saiu), sem os espaços; e nada da busca na URL.
    expect(callsOf(sent)).toEqual(['GET /api/customers', 'GET /api/customers?q=0001']);
    expect(screen.getByTestId('location').textContent).toBe('/customers');

    typeSearch('Ninguém');
    expect(await screen.findByText('Nenhum cliente encontrado.')).toBeTruthy();
  });

  it('situação: vai para a API e para a URL; a URL abre com ela aplicada', async () => {
    const sent = stubModuleApi(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      const active = url.searchParams.get('active');
      return page(active === 'false' ? [manual] : active === 'true' ? [condominio] : [condominio, manual]);
    });
    renderAt('/customers?active=true', <AppRoutes />);
    await screen.findByText('Condomínio Fictício Aurora');
    const select = screen.getByRole('combobox', { name: 'Situação' }) as HTMLSelectElement;
    expect(select.value).toBe('true');

    fireEvent.change(select, { target: { value: 'false' } });
    expect(await screen.findByText('Empresa Fictícia Bela')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/customers?active=false');

    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/customers'));
    expect(callsOf(sent)).toEqual(['GET /api/customers?active=true', 'GET /api/customers?active=false', 'GET /api/customers']);
  });

  it('"Carregar mais" manda o cursor e acrescenta; falha na página seguinte mantém a lista', async () => {
    let failNext = true;
    const sent = stubModuleApi(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      if (!url.searchParams.has('cursor')) return page([condominio], 'cursor-2');
      if (failNext) return apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.');
      return page([manual]);
    });
    renderAt('/customers', <AppRoutes />);
    await screen.findByText('Condomínio Fictício Aurora');

    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Erro interno. Tente novamente.')).toBeTruthy();
    expect(screen.getByText('Condomínio Fictício Aurora')).toBeTruthy();

    failNext = false;
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Empresa Fictícia Bela')).toBeTruthy();
    expect(screen.getByText('Condomínio Fictício Aurora')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
    expect(callsOf(sent).at(-1)).toBe('GET /api/customers?cursor=cursor-2');
  });
});

describe('escopos', () => {
  it('só customers:view: sem "Novo cliente" nem "Importar clientes"', async () => {
    stubModuleApi(VIEW, (request, url) => (isList(request, url) ? page([condominio]) : undefined));
    renderAt('/customers', <AppRoutes />);
    await screen.findByText('Condomínio Fictício Aurora');

    expect(screen.queryByRole('button', { name: /Novo cliente/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Importar clientes/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Atualizar/ })).toBeTruthy();
    // Sem reports:view, nenhuma linha leva ao relatório.
    expect(screen.queryByRole('link', { name: /Ver relatório/ })).toBeNull();
  });

  it('com reports:view, "Ver relatório" abre /reports com o cliente (só o UUID na URL)', async () => {
    stubModuleApi([...VIEW, 'reports:view'], (request, url) => (isList(request, url) ? page([condominio]) : undefined));
    renderAt('/customers', <AppRoutes />);

    const link = await screen.findByRole('link', { name: 'Ver relatório de Condomínio Fictício Aurora' });
    expect(link.getAttribute('href')).toBe(`/reports?customerId=${condominio.id}`);
    fireEvent.click(link);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toMatch(new RegExp(`^/reports\\?customerId=${condominio.id}`)));
  });

  it('sem customers:view: "Área sem permissão" e nenhuma chamada a /api/customers', async () => {
    const sent = stubModuleApi(['home:view'], () => page([]));
    renderAt('/customers', <AppRoutes />);

    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(callsOf(sent)).toEqual([]);
  });

  it('/#/customers vai para /customers (módulo migrado)', async () => {
    stubModuleApi(VIEW, (request, url) => (isList(request, url) ? page([condominio]) : undefined));
    renderAt('/#/customers', <AppRoutes />);

    expect(await screen.findByText('Condomínio Fictício Aurora')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/customers');
  });
});

describe('cadastro', () => {
  const isCreate = (request: Request, url: URL) => request.method === 'POST' && url.pathname === '/api/customers';

  it('envia só o que foi preenchido; ao salvar, fecha, avisa e relê a lista', async () => {
    let created: Customer | null = null;
    const sent = stubModuleApi(EDIT, async (request, url) => {
      if (isList(request, url)) return page(created ? [condominio, created] : [condominio]);
      if (isCreate(request, url)) {
        created = fakeCustomer({ name: 'Novo Cliente Fictício', source: 'manual', sourceId: null, city: 'Recife' });
        return json(201, created);
      }
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    await screen.findByText('Condomínio Fictício Aurora');

    fireEvent.click(screen.getByRole('button', { name: /Novo cliente/ }));
    const form = await dialog('Cadastrar cliente');
    fireEvent.change(within(form).getByLabelText('Nome do cliente'), { target: { value: 'Novo Cliente Fictício' } });
    fireEvent.change(within(form).getByLabelText(/^Cidade/), { target: { value: 'Recife' } });
    fireEvent.change(within(form).getByLabelText(/^Telefone/), { target: { value: '   ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Cadastrar cliente' }));

    expect(await screen.findByText('Cliente Novo Cliente Fictício cadastrado.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Novo Cliente Fictício')).toBeTruthy();
    const post = sent.find((request) => request.method === 'POST');
    expect(await bodyOf(post as Request)).toEqual({ name: 'Novo Cliente Fictício', city: 'Recife' });
    expect(callsOf(sent)).toEqual(['GET /api/customers', 'POST /api/customers', 'GET /api/customers']);
  });

  it('400: a mensagem no campo recusado, com foco nele; o texto digitado continua', async () => {
    stubModuleApi(EDIT, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isCreate(request, url)) {
        return validationError([
          { field: 'body.name', message: 'Todo cliente precisa ter nome.' },
          { field: 'body.email', message: 'Use no máximo 250 caracteres.' },
        ]);
      }
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    await screen.findByText('Sua carteira, em um só lugar.');

    fireEvent.click(screen.getByRole('button', { name: /Novo cliente/ }));
    const form = await dialog('Cadastrar cliente');
    fireEvent.change(within(form).getByLabelText(/^E-mail/), { target: { value: 'contato@exemplo.invalid' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Cadastrar cliente' }));

    const name = within(form).getByLabelText('Nome do cliente');
    await waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'));
    expect(within(form).getByText('Todo cliente precisa ter nome.')).toBeTruthy();
    expect(within(form).getByText('Use no máximo 250 caracteres.')).toBeTruthy();
    expect(document.activeElement).toBe(name);
    expect((within(form).getByLabelText(/^E-mail/) as HTMLInputElement).value).toBe('contato@exemplo.invalid');
    // Obrigatório anunciado só no nome; e-mail e telefone com o teclado certo no celular.
    expect(name.getAttribute('aria-required')).toBe('true');
    expect(within(form).getByLabelText(/^Cidade/).getAttribute('aria-required')).toBeNull();
    expect(within(form).getByLabelText(/^E-mail/).getAttribute('type')).toBe('email');
    expect(within(form).getByLabelText(/^Telefone/).getAttribute('type')).toBe('tel');
  });

  it('enquanto salva, o botão fica desabilitado (dois cliques não criam dois clientes)', async () => {
    const response = deferred<Response>();
    const sent = stubModuleApi(EDIT, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isCreate(request, url)) return response.promise;
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    await screen.findByText('Sua carteira, em um só lugar.');

    fireEvent.click(screen.getByRole('button', { name: /Novo cliente/ }));
    const form = await dialog('Cadastrar cliente');
    fireEvent.change(within(form).getByLabelText('Nome do cliente'), { target: { value: 'Cliente Fictício' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Cadastrar cliente' }));
    const saving = await within(form).findByRole('button', { name: 'Salvando…' });
    expect((saving as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(form.querySelector('form') as HTMLFormElement);

    response.resolve(json(201, fakeCustomer({ name: 'Cliente Fictício', source: 'manual', sourceId: null })));
    expect(await screen.findByText('Cliente Cliente Fictício cadastrado.')).toBeTruthy();
    expect(callsOf(sent).filter((call) => call.startsWith('POST'))).toHaveLength(1);
  });

  it('403 forçado: "Você não tem permissão para esta operação." sem encerrar a sessão', async () => {
    stubModuleApi(EDIT, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isCreate(request, url)) return apiError(403, 'FORBIDDEN', 'Você não tem permissão para esta operação.');
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    await screen.findByText('Sua carteira, em um só lugar.');

    fireEvent.click(screen.getByRole('button', { name: /Novo cliente/ }));
    const form = await dialog('Cadastrar cliente');
    fireEvent.change(within(form).getByLabelText('Nome do cliente'), { target: { value: 'Cliente Fictício' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Cadastrar cliente' }));

    expect(await within(form).findByText('Você não tem permissão para esta operação.')).toBeTruthy();
    expect(ended).not.toHaveBeenCalled();
  });
});

describe('importação', () => {
  const isImport = (request: Request, url: URL) => request.method === 'POST' && url.pathname === '/api/customers/import';
  const isPreview = (request: Request, url: URL) => request.method === 'POST' && url.pathname === '/api/integrations/auvo/customers-preview';
  const csvFile = (text: string, name = 'clientes.csv') => new File([text], name, { type: 'text/csv' });

  async function openImport() {
    fireEvent.click(await screen.findByRole('button', { name: /Importar clientes/ }));
    return dialog('Importar clientes');
  }

  function chooseFile(box: HTMLElement, file: File) {
    fireEvent.change(within(box).getByLabelText('Arquivo CSV com os clientes'), { target: { files: [file] } });
  }

  it('CSV: confere antes, grava com a origem do arquivo, fecha e mostra o resultado', async () => {
    let imported = false;
    const sent = stubModuleApi(EDIT, (request, url) => {
      if (isList(request, url)) return page(imported ? [condominio] : []);
      if (isImport(request, url)) {
        imported = true;
        return json(200, { created: 1, updated: 1, total: 2 });
      }
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    chooseFile(box, csvFile('auvo_id;nome;cidade\n1001;Condomínio Fictício Aurora;Olinda\n1002;Outro Fictício;'));
    expect(await within(box).findByText('Outro Fictício')).toBeTruthy();
    expect(within(box).getByText('clientes em clientes.csv')).toBeTruthy();
    expect(within(box).getByRole('region', { name: 'Lista de clientes para conferir' }).tabIndex).toBe(0);
    fireEvent.click(within(box).getByRole('button', { name: 'Importar 2 clientes' }));

    expect(await screen.findByText('Importação concluída: 1 novo, 1 atualizado e 0 sem mudança.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Condomínio Fictício Aurora')).toBeTruthy();
    expect(await bodyOf(sent.find((request) => pathOf(request) === '/api/customers/import') as Request)).toEqual({
      source: 'auvo',
      customers: [
        { sourceId: '1001', name: 'Condomínio Fictício Aurora', city: 'Olinda', active: true },
        { sourceId: '1002', name: 'Outro Fictício', active: true },
      ],
    });
  });

  it('CSV com problema: a mensagem do leitor, sem chamar a API; arquivo grande demais nem é lido', async () => {
    const sent = stubModuleApi(EDIT, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    chooseFile(box, csvFile('nome\nSem ID'));
    expect(await within(box).findByText('Inclua as colunas id (ou auvo_id) e nome.')).toBeTruthy();
    const input = within(box).getByLabelText('Arquivo CSV com os clientes');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toContain('Inclua as colunas id (ou auvo_id) e nome.');
    expect((within(box).getByRole('button', { name: 'Importar clientes' }) as HTMLButtonElement).disabled).toBe(true);

    const big = csvFile('id;nome\n1;A');
    Object.defineProperty(big, 'size', { value: 1_500_001 });
    chooseFile(box, big);
    expect(await within(box).findByText('O arquivo deve ter até 1,5 MB.')).toBeTruthy();
    expect(callsOf(sent)).toEqual(['GET /api/customers']);
  });

  it('400 da API: a linha do arquivo e o campo de cada cliente recusado', async () => {
    stubModuleApi(EDIT, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isImport(request, url)) return validationError([{ field: 'body.customers.1.email', message: 'Use no máximo 250 caracteres.' }]);
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    // Linha em branco no meio: o erro aponta a linha 4 do arquivo, não a posição na lista.
    chooseFile(box, csvFile('id;nome;email\nA;Primeiro;\n\nB;Segundo;longo@exemplo.invalid'));
    fireEvent.click(await within(box).findByRole('button', { name: 'Importar 2 clientes' }));

    expect(await within(box).findByText('Linha 4, e-mail: Use no máximo 250 caracteres.')).toBeTruthy();
    expect(within(box).getByText('Confira os campos destacados.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Importar clientes' })).toBeTruthy();
  });

  it('modelo CSV: baixa o arquivo com o cabeçalho reconhecido', async () => {
    stubModuleApi(EDIT, (request, url) => (isList(request, url) ? page([]) : undefined));
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => (blobs.push(blob), 'blob:modelo'), revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('Zartic_Modelo_Clientes.csv');
      expect(this.href).toBe('blob:modelo');
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    fireEvent.click(within(box).getByRole('button', { name: 'Baixar modelo CSV' }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(await blobs[0]?.text()).toContain('"auvo_id";"nome";"cnpj"');
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('Auvo: botão só com edição em Clientes e em Integrações', async () => {
    stubModuleApi(EDIT, (request, url) => (isList(request, url) ? page([]) : undefined));
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    expect(within(box).queryByRole('button', { name: /Consultar clientes do Auvo/ })).toBeNull();
    expect(within(box).getByText(/é preciso poder editar Clientes e Integrações/)).toBeTruthy();
  });

  it('Auvo sem credencial (422): a mensagem e o link para Integrações', async () => {
    stubModuleApi(EDIT_AUVO, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isPreview(request, url)) return apiError(422, 'UNPROCESSABLE', 'Configure a API Key e o API Token para conectar o Auvo.');
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    fireEvent.click(within(box).getByRole('button', { name: /Consultar clientes do Auvo/ }));
    expect(await within(box).findByText('Configure a API Key e o API Token para conectar o Auvo.')).toBeTruthy();
    // Integrações migrou (F04): o link vai à tela nova, sem passar pelo legado.
    expect(within(box).getByRole('link', { name: 'Abrir Integrações' }).getAttribute('href')).toBe('/integrations');
  });

  it('Auvo com mais de 1000: grava em lotes; falha no segundo diz o que o primeiro gravou e aponta o ID', async () => {
    const customers: ImportItem[] = Array.from({ length: 1001 }, (_, i) => ({ sourceId: `AV-${i}`, name: `Cliente Auvo ${i}` }));
    let batch = 0;
    const sent = stubModuleApi(EDIT_AUVO, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isPreview(request, url)) return json(200, { customers, count: customers.length });
      if (isImport(request, url)) {
        batch += 1;
        return batch === 1
          ? json(200, { created: 1000, updated: 0, total: 1000 })
          : validationError([{ field: 'body.customers.0.name', message: 'Use no máximo 250 caracteres.' }]);
      }
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    fireEvent.click(within(box).getByRole('button', { name: /Consultar clientes do Auvo/ }));
    expect(await within(box).findByText('clientes no Auvo')).toBeTruthy();
    expect(within(box).getByText(/A gravação vai em 2 lotes de até 1.000/)).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: 'Importar 1.001 clientes' }));

    expect(await within(box).findByText(/O lote 1 foi gravado: 1.000 clientes \(1.000 novos, 0 atualizados e 0 sem mudança\)/)).toBeTruthy();
    expect(within(box).getByText('ID AV-1000, nome: Use no máximo 250 caracteres.')).toBeTruthy();
    const imports = sent.filter((request) => pathOf(request) === '/api/customers/import');
    const bodies = (await Promise.all(imports.map(bodyOf))) as { source: string; customers: ImportItem[] }[];
    expect(bodies.map((body) => [body.source, body.customers.length])).toEqual([
      ['auvo', 1000],
      ['auvo', 1],
    ]);
  });

  it('Auvo sem clientes: avisa e não oferece importar', async () => {
    const sent = stubModuleApi(EDIT_AUVO, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isPreview(request, url)) return json(200, { customers: [], count: 0 });
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    fireEvent.click(within(box).getByRole('button', { name: /Consultar clientes do Auvo/ }));
    expect(await within(box).findByText('Nenhum cliente encontrado no Auvo: não há o que importar.')).toBeTruthy();
    const importButton = within(box).getByRole('button', { name: 'Importar clientes' }) as HTMLButtonElement;
    expect(importButton.disabled).toBe(true);
    fireEvent.click(importButton);
    expect(screen.queryByText(/Importação concluída/)).toBeNull();
    expect(callsOf(sent).filter((call) => call.includes('/import'))).toEqual([]);
  });

  it('CSV em Windows-1252 (o "CSV" do Excel em português): acentos e cabeçalhos com acento lidos', async () => {
    const sent = stubModuleApi(EDIT, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isImport(request, url)) return json(200, { created: 1, updated: 0, total: 1 });
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    const latin1 = Uint8Array.from('Código;Razão Social;Endereço\n7;Condomínio Fictício;Rua da Conceição', (char) => char.charCodeAt(0));
    chooseFile(box, new File([latin1], 'excel.csv', { type: 'text/csv' }));
    expect(await within(box).findByText('Condomínio Fictício')).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: 'Importar 1 cliente' }));

    expect(await screen.findByText('Importação concluída: 1 novo, 0 atualizados e 0 sem mudança.')).toBeTruthy();
    expect(await bodyOf(sent.find((request) => pathOf(request) === '/api/customers/import') as Request)).toEqual({
      source: 'csv',
      customers: [{ sourceId: '7', name: 'Condomínio Fictício', address: 'Rua da Conceição', active: true }],
    });
  });

  it('enquanto grava: a janela não fecha (Esc, "Fechar janela"), "Cancelar" e "Importar" ficam travados, e o clique repetido não manda outro lote', async () => {
    const response = deferred<Response>();
    const sent = stubModuleApi(EDIT, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isImport(request, url)) return response.promise;
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();
    chooseFile(box, csvFile('id;nome\nA;Primeiro'));
    fireEvent.click(await within(box).findByRole('button', { name: 'Importar 1 cliente' }));

    expect(await within(box).findByText('Gravando…')).toBeTruthy();
    const importing = within(box).getByRole('button', { name: 'Importando…' }) as HTMLButtonElement;
    expect(importing.disabled).toBe(true);
    expect((within(box).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(importing);
    fireEvent.click(within(box).getByRole('button', { name: 'Fechar janela' }));
    fireEvent(box, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('dialog', { name: 'Importar clientes' })).toBe(box);

    response.resolve(json(200, { created: 1, updated: 0, total: 1 }));
    expect(await screen.findByText('Importação concluída: 1 novo, 0 atualizados e 0 sem mudança.')).toBeTruthy();
    expect(callsOf(sent).filter((call) => call.startsWith('POST'))).toEqual(['POST /api/customers/import']);
  });

  it('falha de servidor no segundo lote: relê a lista (o primeiro já foi gravado) e pede para tentar de novo', async () => {
    const customers: ImportItem[] = Array.from({ length: 1001 }, (_, i) => ({ sourceId: `AV-${i}`, name: `Cliente Auvo ${i}` }));
    let batch = 0;
    const sent = stubModuleApi(EDIT_AUVO, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isPreview(request, url)) return json(200, { customers, count: customers.length });
      if (isImport(request, url)) {
        batch += 1;
        return batch === 1 ? json(200, { created: 1000, updated: 0, total: 1000 }) : apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.');
      }
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();
    fireEvent.click(within(box).getByRole('button', { name: /Consultar clientes do Auvo/ }));
    fireEvent.click(await within(box).findByRole('button', { name: 'Importar 1.001 clientes' }));

    expect(await within(box).findByText(/Tente de novo: quem já foi gravado não se repete\./)).toBeTruthy();
    await waitFor(() => expect(callsOf(sent).filter((call) => call === 'GET /api/customers')).toHaveLength(2));
  });

  it('erro do Auvo que não é falta de credencial (502): a mensagem, sem o link para Integrações', async () => {
    stubModuleApi(EDIT_AUVO, (request, url) => {
      if (isList(request, url)) return page([]);
      if (isPreview(request, url)) return apiError(502, 'UPSTREAM_ERROR', 'O Auvo não respondeu. Tente de novo em instantes.');
      return undefined;
    });
    renderAt('/customers', <AppRoutes />);
    const box = await openImport();

    fireEvent.click(within(box).getByRole('button', { name: /Consultar clientes do Auvo/ }));
    expect(await within(box).findByText('O Auvo não respondeu. Tente de novo em instantes.')).toBeTruthy();
    expect(within(box).queryByRole('link', { name: 'Abrir Integrações' })).toBeNull();
  });

  it('"Atualizar" com falha: o aviso aparece e a lista continua na tela', async () => {
    let fail = false;
    stubModuleApi(VIEW, (request, url) => {
      if (!isList(request, url)) return undefined;
      return fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.') : page([condominio]);
    });
    renderAt('/customers', <AppRoutes />);
    await screen.findByText('Condomínio Fictício Aurora');

    fail = true;
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    expect(await screen.findByText('Erro interno. Tente novamente.')).toBeTruthy();
    expect(screen.getByText('Condomínio Fictício Aurora')).toBeTruthy();
  });
});
