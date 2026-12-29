// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, json, noContent, stubModuleApi, validationError, type Route } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { Category, Product, Supplier } from '../api.ts';
import { fakeCategory, fakeMarkup, fakeOffer, fakeProduct, fakeSupplier } from '../test-catalog.ts';

/** Telas do Catálogo (F09): estados, filtros, ações por escopo, dinheiro em centavos, 400 no campo e 409 sem perder o digitado. */

beforeAll(installDialogPolyfill);
beforeEach(() => setBrowserPath('/login'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
afterAll(() => setBrowserPath('/'));

const VIEW = ['catalog:view'];
const EDIT = ['catalog:edit', 'catalog:view'];

const cftv = fakeCategory({ name: 'CFTV', sortOrder: 1 });
const infra = fakeCategory({ name: 'INFRA', sortOrder: 2 });
const antiga = fakeCategory({ name: 'Antiga', sortOrder: 3, active: false });
const alfa = fakeSupplier({ name: 'Alfa Fictícia', document: '00000000000191' });
const beta = fakeSupplier({ name: 'Beta Fictícia' });
const parado = fakeSupplier({ name: 'Parado Fictício', active: false });
const geral = fakeMarkup({ name: 'Geral', markupMillis: 1600, productsCount: 2 });
const oferta = fakeOffer({ supplierId: alfa.id, supplierName: alfa.name, supplierCode: 'A-1', priceCents: 123456 });
const camera = fakeProduct({
  name: 'Câmera Fictícia',
  brand: 'Marca X',
  primaryCategoryId: cftv.id,
  categoryIds: [cftv.id, infra.id],
  offers: [oferta, fakeOffer({ supplierId: parado.id, supplierName: parado.name, priceCents: 100 })],
});

type Data = { categories?: Category[]; suppliers?: Supplier[]; products?: Product[]; product?: Product };
/** As leituras das telas; o que o teste não trata em `route` cai aqui. */
function stub(scopes: string[], data: Data = {}, route: Route = () => undefined) {
  return stubModuleApi(scopes, async (request, url) => {
    const own = await route(request, url);
    if (own || request.method !== 'GET') return own;
    if (url.pathname === '/api/catalog/categories') return json(200, { items: data.categories ?? [cftv, infra, antiga] });
    if (url.pathname === '/api/catalog/markup-groups') return json(200, { items: [geral] });
    if (url.pathname === '/api/catalog/suppliers') return json(200, { items: data.suppliers ?? [alfa, beta, parado], nextCursor: null });
    if (url.pathname === '/api/catalog/products') return json(200, { items: data.products ?? [camera], nextCursor: null });
    if (url.pathname === `/api/catalog/products/${camera.id}`) return json(200, data.product ?? camera);
    return undefined;
  });
}
const PRODUCT_PATH = `/catalog/produtos/${camera.id}`;
const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
const plain = (element: HTMLElement) => element.textContent?.replace(/\s/g, ' ');
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const bodies = (sent: Request[], method: string) => Promise.all(sent.filter((r) => r.method === method).map((r) => r.clone().json() as Promise<unknown>));

describe('produtos', () => {
  it('lista com a categoria, o menor preço ativo e o número de fornecedores; consulta não vê ações', async () => {
    stub(VIEW);
    renderAt('/catalog', <AppRoutes />);
    await screen.findByText('Câmera Fictícia');
    await waitFor(() => expect(plain(rowOf('Câmera Fictícia'))).toBe('Câmera FictíciaMarca XCFTVR$ 1.234,561Ativo'));
    expect(screen.queryByRole('button', { name: /Novo produto|Editar/ })).toBeNull();
  });

  it('filtros na URL e na API (valor inválido não é enviado); a busca espera a pessoa parar de digitar e não vai para a URL', async () => {
    const sent = stub(VIEW);
    renderAt(`/catalog?categoryId=${cftv.id}&supplierId=lixo`, <AppRoutes />);
    await screen.findByText('Câmera Fictícia');
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'false' } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    for (const value of ['c', 'câ', 'câm']) fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
    act(() => void vi.advanceTimersByTime(300));
    vi.useRealTimers();
    const searches = () => callsOf(sent).filter((call) => call.includes('/products?'));
    await waitFor(() => expect(searches().at(-1)).toBe(`GET /api/catalog/products?q=c%C3%A2m&categoryId=${cftv.id}&active=false`));
    expect(searches().filter((call) => call.includes('q='))).toHaveLength(1);
    expect(screen.getByTestId('location').textContent).toBe(`/catalog?categoryId=${cftv.id}&supplierId=lixo&active=false`);
  });

  it('vazio e erro com nova tentativa', async () => {
    let fail = true;
    stub(EDIT, { products: [] }, (_, url) => (fail && url.pathname === '/api/catalog/products' ? apiError(500, 'INTERNAL_ERROR', 'Falhou aqui.') : undefined));
    renderAt('/catalog', <AppRoutes />);
    expect(await screen.findByText('Falhou aqui.')).toBeTruthy();
    fail = false;
    click('Tentar novamente');
    expect(await screen.findByText('O catálogo está vazio.')).toBeTruthy();
  });

  it('cadastro: exige a categoria principal e a manda junto das outras; abre o produto', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'POST' ? json(201, camera) : undefined));
    renderAt('/catalog', <AppRoutes />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Novo produto' }).disabled).toBe(false));
    click('Novo produto');
    type('Nome do produto', 'Câmera Fictícia');
    click('Salvar produto');
    expect(await screen.findByText('Escolha a categoria principal.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Categoria principal'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'CFTV' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'INFRA' }));
    type('Categoria principal', cftv.id);
    // A principal sai da lista das outras, e a desativada não é oferecida.
    expect(screen.queryByRole('checkbox', { name: 'CFTV' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Antiga/ })).toBeNull();
    click('Salvar produto');
    expect(await screen.findByText(/Produto cadastrado/)).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(PRODUCT_PATH);
    expect(await bodies(sent, 'POST')).toMatchObject([{ name: 'Câmera Fictícia', primaryCategoryId: cftv.id, categoryIds: [cftv.id, infra.id], active: true }]);
  });
});

describe('markup', () => {
  it('lista ao lado das categorias; consulta não vê ações', async () => {
    stub(VIEW);
    renderAt('/catalog/markup', <AppRoutes />);
    await screen.findByText('Geral');
    expect(plain(rowOf('Geral'))).toBe('Geral1,62');
    expect(within(screen.getByRole('navigation', { name: 'Catálogo' })).getAllByRole('link').map((a) => a.textContent)).toEqual(['Produtos', 'Fornecedores', 'Categorias', 'Markup']);
    expect(screen.queryByRole('button', { name: /Novo markup|Editar|Apagar/ })).toBeNull();
  });

  it('cria com o número digitado, edita com a revision e recusa valor inválido na tela', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'GET' ? undefined : json(request.method === 'POST' ? 201 : 200, geral)));
    renderAt('/catalog/markup', <AppRoutes />);
    await screen.findByText('Geral');
    click('Novo markup');
    type('Nome do grupo', 'Geral');
    type('Markup', '0,9');
    click('Salvar markup');
    expect(await screen.findByText(/Use um número de 1 a 99,999/)).toBeTruthy();
    type('Markup', '1,6');
    click('Salvar markup');
    await screen.findByText('Markup Geral salvo.');
    expect(await bodies(sent, 'POST')).toEqual([{ name: 'Geral', markupMillis: 1600 }]);
    click('Editar Geral');
    type('Markup', '1.75');
    click('Salvar markup');
    await waitFor(async () => expect(await bodies(sent, 'PATCH')).toEqual([{ name: 'Geral', markupMillis: 1750, revision: 1 }]));
  });

  it('apagar pede confirmação; em uso, mostra o motivo e continua na lista', async () => {
    let used = true;
    const sent = stub(EDIT, {}, (request) =>
      request.method !== 'DELETE' ? undefined : used ? apiError(422, 'UNPROCESSABLE', '2 produtos usam este markup.') : new Response(null, { status: 204 }),
    );
    renderAt('/catalog/markup', <AppRoutes />);
    await screen.findByText('Geral');
    click('Apagar Geral');
    expect(sent.some((r) => r.method === 'DELETE')).toBe(false);
    click('Apagar markup');
    expect(await screen.findByText('2 produtos usam este markup.')).toBeTruthy();
    used = false;
    click('Apagar markup');
    expect(await screen.findByText('Markup Geral apagado.')).toBeTruthy();
  });

  it('produto: escolhe um grupo ou um valor próprio', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'PATCH' ? json(200, camera) : undefined));
    renderAt(PRODUCT_PATH, <AppRoutes />);
    await screen.findByRole('heading', { name: 'Câmera Fictícia' });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Editar produto' }).disabled).toBe(false));
    click('Editar produto');
    await screen.findByRole('option', { name: 'Geral (1,6)' });
    type('Markup', geral.id);
    click('Salvar produto');
    await waitFor(() => expect(sent.filter((r) => r.method === 'PATCH')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click('Editar produto');
    type('Markup', 'own');
    click('Salvar produto');
    expect(await screen.findByText(/Use um número de 1 a 99,999/)).toBeTruthy();
    type('Valor do markup', '1,5');
    click('Salvar produto');
    await waitFor(async () => expect(await bodies(sent, 'PATCH')).toMatchObject([{ markupGroupId: geral.id, markupMillis: null }, { markupGroupId: null, markupMillis: 1500 }]));
  });
});

describe('produto e ofertas', () => {
  it('consulta: vê as ofertas e o histórico, sem ações de edição', async () => {
    stub(VIEW, {}, (_, url) =>
      url.pathname === `/api/catalog/offers/${oferta.id}/price-history`
        ? json(200, {
            items: [
              { id: '1', oldPriceCents: 1000, newPriceCents: 123456, source: 'import', changedByName: 'Pessoa Fictícia', changedAt: '2026-12-02T12:00:00.000Z' },
              { id: '2', oldPriceCents: null, newPriceCents: 1000, source: 'manual', changedByName: null, changedAt: '2026-12-01T12:00:00.000Z' },
            ],
            nextCursor: null,
          })
        : undefined,
    );
    renderAt(PRODUCT_PATH, <AppRoutes />);
    await screen.findByRole('heading', { name: 'Câmera Fictícia' });
    expect(await screen.findByText('Fornecedor desativado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Editar|Nova/ })).toBeNull();
    click('Histórico de preços de Alfa Fictícia');
    const dialog = screen.getByRole('dialog', { name: 'Histórico de preços' });
    expect(await within(dialog).findByText('Planilha do fornecedor')).toBeTruthy();
    expect(within(dialog).getAllByRole('row').slice(1).map((row) => plain(row)?.replace(/^.*?\d\d:\d\d/, ''))).toEqual([
      'R$ 10,00R$ 1.234,56Planilha do fornecedorPessoa Fictícia',
      'CadastroR$ 10,00Digitado na tela—',
    ]);
  });

  it('nova oferta: preço inválido não sai da tela; válido vai em centavos; só fornecedor ativo sem oferta', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'POST' ? json(201, fakeOffer({ supplierName: beta.name })) : undefined));
    renderAt(PRODUCT_PATH, <AppRoutes />);
    await screen.findByText('Fornecedor desativado');
    click('Nova oferta');
    expect(within(screen.getByLabelText('Fornecedor')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Escolha…', `${beta.code} · Beta Fictícia`]);
    type('Fornecedor', beta.id);
    type('Custo (R$)', '10.50');
    click('Salvar oferta');
    expect(await screen.findByText(/Informe um custo como/)).toBeTruthy();
    expect(await bodies(sent, 'POST')).toEqual([]);
    type('Custo (R$)', '1.234,56');
    click('Salvar oferta');
    expect(await screen.findByText('Oferta de Beta Fictícia salva.')).toBeTruthy();
    expect(await bodies(sent, 'POST')).toEqual([{ supplierId: beta.id, priceCents: 123456, priceDate: null, active: true }]);
  });

  it('409: mantém o preço digitado, traz o código da outra sessão e salva com a revisão nova', async () => {
    let conflict = true;
    const fresh = { ...camera, offers: [{ ...oferta, supplierCode: 'A-2', revision: 7 }] };
    const sent = stub(EDIT, {}, (request, url) => {
      if (request.method === 'PATCH') return conflict ? apiError(409, 'REVISION_CONFLICT', 'x') : json(200, { ...oferta, revision: 8 });
      return conflict === false && url.pathname === `/api/catalog/products/${camera.id}` ? json(200, fresh) : undefined;
    });
    renderAt(PRODUCT_PATH, <AppRoutes />);
    await screen.findByText(alfa.code);
    click('Editar oferta de Alfa Fictícia');
    type('Custo (R$)', '2.000,00');
    click('Salvar oferta');
    expect(await screen.findByText('Este registro mudou em outra sessão.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Custo (R$)').value).toBe('2.000,00');
    conflict = false;
    click('Recarregar');
    expect(await screen.findByText(/Mudou na outra sessão: Código/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Código do produto na planilha do fornecedor').value).toBe('A-2');
    expect(screen.getByLabelText<HTMLInputElement>('Custo (R$)').value).toBe('2.000,00');
    click('Salvar oferta');
    await screen.findByText('Oferta de Alfa Fictícia salva.');
    expect((await bodies(sent, 'PATCH'))[1]).toEqual({ revision: 7, supplierCode: 'A-2', priceCents: 200000, priceDate: null, active: true });
  });

  it('fechar com algo digitado pede confirmação', async () => {
    stub(EDIT);
    renderAt(PRODUCT_PATH, <AppRoutes />);
    await screen.findByText('Fornecedor desativado');
    click('Editar produto');
    type('Nome do produto', 'Outro nome');
    click('Cancelar');
    expect(screen.getByText('Descartar o que você digitou?')).toBeTruthy();
    click('Continuar editando');
    expect(screen.getByLabelText<HTMLInputElement>('Nome do produto').value).toBe('Outro nome');
    click('Cancelar');
    click('Descartar');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('fornecedores', () => {
  it('busca por nome sem acento e por CNPJ com pontuação', async () => {
    stub(VIEW);
    renderAt('/catalog/fornecedores', <AppRoutes />);
    await screen.findByText('00.000.000/0001-91');
    const names = () => [...document.querySelectorAll('tbody strong')].map((e) => e.textContent);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'FICTICIO' } });
    expect(names()).toEqual(['Parado Fictício']);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '000/0001' } });
    expect(names()).toEqual(['Alfa Fictícia']);
    expect(screen.queryByRole('button', { name: /Editar|Novo/ })).toBeNull();
  });

  it('400 no campo; desativar envia active false com a revisão', async () => {
    let refuse = true;
    const sent = stub(EDIT, {}, (request) =>
      request.method === 'PATCH' ? (refuse ? validationError([{ field: 'body.document', message: 'CNPJ inválido.' }]) : json(200, { ...alfa, active: false })) : undefined,
    );
    renderAt('/catalog/fornecedores', <AppRoutes />);
    await screen.findByText('Alfa Fictícia');
    click('Editar Alfa Fictícia');
    fireEvent.click(screen.getByRole('checkbox', { name: /Ativo/ }));
    click('Salvar fornecedor');
    expect(await screen.findByText('CNPJ inválido.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('CNPJ (opcional)'));
    refuse = false;
    click('Salvar fornecedor');
    expect(await screen.findByText('Fornecedor Alfa Fictícia salvo.')).toBeTruthy();
    expect((await bodies(sent, 'PATCH'))[1]).toEqual({ name: 'Alfa Fictícia', document: '00.000.000/0001-91', active: false, revision: 1 });
  });
});

describe('excluir em lote (RF-113, RN-166)', () => {
  const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }));
  const status = () => screen.getAllByRole('status').map((s) => s.textContent).join('|');

  it('produtos: marcar todos traz os que a lista não carregou, e exclui de 100 em 100; diz quais ficaram', async () => {
    const all = Array.from({ length: 150 }, (_, n) => fakeProduct({ name: `Item ${n}`, primaryCategoryId: cftv.id, categoryIds: [cftv.id] }));
    let fail = true;
    const sent = stub(EDIT, {}, async (request, url) => {
      if (url.pathname === '/api/catalog/products/delete') {
        const { ids } = (await request.clone().json()) as { ids: string[] };
        if (ids.length < 100 && fail) return apiError(500, 'INTERNAL_ERROR', 'Caiu no meio.');
        return json(200, ids.length < 100 ? { deleted: ids.length - 1, kept: [{ id: all[149]!.id, name: 'Item 149', reason: 'in_project' }] } : { deleted: ids.length, kept: [] });
      }
      if (url.pathname !== '/api/catalog/products') return undefined;
      const from = Number(url.searchParams.get('cursor') ?? 0);
      const to = from + Number(url.searchParams.get('limit') ?? 50);
      return json(200, { items: all.slice(from, to), nextCursor: to < all.length ? String(to) : null });
    });
    renderAt(`/catalog?categoryId=${cftv.id}`, <AppRoutes />);
    await screen.findByText('Item 0');
    expect(screen.queryByText('Item 60')).toBeNull();
    tick(/Marcar todos/);
    await waitFor(() => expect(status()).toContain('150 marcados'));
    expect(callsOf(sent).filter((call) => call.includes('/products?limit=100')).map((call) => call.includes(`categoryId=${cftv.id}`))).toEqual([true, true]);
    click('Excluir marcados');
    expect(screen.getByRole('dialog', { name: 'Excluir 150 produtos?' }).textContent).toContain('Não dá para desfazer');
    expect(callsOf(sent).some((call) => call.startsWith('POST'))).toBe(false);
    click('Excluir 150 produtos');
    expect(await screen.findByText('Caiu no meio.')).toBeTruthy();
    fail = false;
    click('Excluir 150 produtos');
    expect(await screen.findByText('149 produtos excluídos. Ficou 1, por estar em projetos: Item 149.')).toBeTruthy();
    const batches = (await bodies(sent, 'POST')) as { ids: string[] }[];
    // O primeiro lote não vai de novo depois da falha.
    expect(batches.map((b) => b.ids.length)).toEqual([100, 50, 50]);
    expect(new Set(batches.flatMap((b) => b.ids)).size).toBe(150);
    expect(status()).not.toContain('marcados');
  });

  it('fornecedores: mudar a busca desmarca, e "Marcar todos" só pega os da busca', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'POST' ? json(200, { deleted: 1, kept: [] }) : undefined));
    renderAt('/catalog/fornecedores', <AppRoutes />);
    await screen.findByText('Alfa Fictícia');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Excluir marcados' }).disabled).toBe(true);
    tick('Marcar Alfa Fictícia');
    expect(status()).toContain('1 marcado');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'beta' } });
    expect(status()).not.toContain('marcado');
    tick(/Marcar todos/);
    await waitFor(() => expect(status()).toContain('1 marcado'));
    click('Excluir marcados');
    click('Excluir 1 fornecedor');
    expect(await screen.findByText('1 fornecedor excluído.')).toBeTruthy();
    expect(await bodies(sent, 'POST')).toEqual([{ ids: [beta.id] }]);
  });

  it('categorias: as em uso ficam, com o motivo', async () => {
    stub(EDIT, {}, (request) => (request.method === 'POST' ? json(200, { deleted: 0, kept: [cftv, infra].map(({ id, name }) => ({ id, name, reason: 'has_products' })) }) : undefined));
    renderAt('/catalog/categorias', <AppRoutes />);
    await screen.findByText('CFTV');
    tick('Marcar CFTV');
    tick('Marcar INFRA');
    click('Excluir marcadas');
    click('Excluir 2 categorias');
    expect(await screen.findByText('Nenhuma categoria excluída. Ficaram 2, por estarem em uso por produtos ou projetos: CFTV, INFRA.')).toBeTruthy();
  });

  it('consulta não vê as caixas nem o botão', async () => {
    stub(VIEW);
    renderAt('/catalog', <AppRoutes />);
    await screen.findByText('Câmera Fictícia');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Excluir/ })).toBeNull();
  });
});

describe('excluir (RN-104)', () => {
  it('fornecedor: mostra o que vai junto; em projeto, a API recusa e a janela explica', async () => {
    let refuse = true;
    const sent = stub(EDIT, { suppliers: [{ ...alfa, offersCount: 507 }, beta] }, (request) =>
      request.method === 'DELETE' ? (refuse ? apiError(422, 'UNPROCESSABLE', 'Este fornecedor está em 2 projetos e não pode ser excluído.') : noContent()) : undefined,
    );
    renderAt('/catalog/fornecedores', <AppRoutes />);
    await screen.findByText('Alfa Fictícia');
    click('Editar Alfa Fictícia');
    click('Excluir fornecedor');
    const dialog = screen.getByRole('dialog', { name: 'Excluir o fornecedor Alfa Fictícia?' });
    expect(dialog.textContent).toContain('em 507 produtos');
    expect(callsOf(sent).some((call) => call.startsWith('DELETE'))).toBe(false);
    click('Excluir fornecedor');
    expect(await screen.findByText(/está em 2 projetos/)).toBeTruthy();
    refuse = false;
    click('Excluir fornecedor');
    expect(await screen.findByText('Fornecedor Alfa Fictícia excluído.')).toBeTruthy();
    expect(callsOf(sent)).toContain(`DELETE /api/catalog/suppliers/${alfa.id}`);
  });

  it('produto, pela lista: edita e exclui sem sair dela', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'DELETE' ? noContent() : request.method === 'PATCH' ? json(200, camera) : undefined));
    renderAt('/catalog', <AppRoutes />);
    const edit = await screen.findByRole<HTMLButtonElement>('button', { name: `Editar ${camera.name}` });
    await waitFor(() => expect(edit.disabled).toBe(false));
    fireEvent.click(edit);
    click('Salvar produto');
    expect(await screen.findByText(`Produto ${camera.name} salvo.`)).toBeTruthy();
    click(`Editar ${camera.name}`);
    click('Excluir produto');
    expect(screen.getByRole('dialog', { name: `Excluir o produto ${camera.name}?` })).toBeTruthy();
    click('Excluir produto');
    expect(await screen.findByText(`Produto ${camera.name} excluído.`)).toBeTruthy();
    expect(callsOf(sent)).toContain(`DELETE /api/catalog/products/${camera.id}`);
  });

  it('produto: volta para a lista com o aviso', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'DELETE' ? noContent() : undefined));
    renderAt(`/catalog/produtos/${camera.id}`, <AppRoutes />);
    fireEvent.click(await screen.findByRole('button', { name: /Editar produto/ }));
    click('Excluir produto');
    click('Excluir produto');
    expect(await screen.findByText(`Produto ${camera.name} excluído.`)).toBeTruthy();
    expect(callsOf(sent)).toContain(`DELETE /api/catalog/products/${camera.id}`);
  });
});

describe('categorias', () => {
  it('reordena por botão, anuncia a posição e mantém o foco; na ponta não envia nada', async () => {
    let list = [cftv, infra];
    const sent = stub(EDIT, {}, async (request, url) => {
      if (request.method === 'PATCH') {
        const { sortOrder } = (await request.clone().json()) as { sortOrder: number };
        const id = url.pathname.split('/').at(-1);
        list = list.map((c) => (c.id === id ? { ...c, sortOrder, revision: c.revision + 1 } : c)).sort((a, b) => a.sortOrder - b.sortOrder);
        return json(200, list.find((c) => c.id === id));
      }
      return url.pathname === '/api/catalog/categories' ? json(200, { items: list }) : undefined;
    });
    renderAt('/catalog/categorias', <AppRoutes />);
    await screen.findByText('INFRA');
    click('Mover CFTV para cima');
    expect(await bodies(sent, 'PATCH')).toEqual([]);
    const up = screen.getByRole('button', { name: 'Mover INFRA para cima' });
    up.focus();
    fireEvent.click(up);
    expect(await screen.findByText('INFRA agora é a 1ª de 2.')).toBeTruthy();
    expect([...document.querySelectorAll('tbody strong')].map((e) => e.textContent)).toEqual(['INFRA', 'CFTV']);
    expect(document.activeElement).toBe(up);
    expect(up.getAttribute('aria-disabled')).toBe('true');
    expect(await bodies(sent, 'PATCH')).toEqual([{ revision: 1, sortOrder: 1 }, { revision: 1, sortOrder: 2 }]);
  });

  it('falha ao reordenar mostra o aviso e relê a lista', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'PATCH' ? apiError(409, 'REVISION_CONFLICT', 'Mudou em outra sessão.') : undefined));
    renderAt('/catalog/categorias', <AppRoutes />);
    await screen.findByText('INFRA');
    click('Mover INFRA para cima');
    expect(await screen.findByText('Mudou em outra sessão.')).toBeTruthy();
    expect(callsOf(sent).filter((call) => call === 'GET /api/catalog/categories')).toHaveLength(2);
  });

  it('cadastro sem identificador não o envia', async () => {
    const sent = stub(EDIT, {}, (request) => (request.method === 'POST' ? json(201, fakeCategory({ name: 'Automação' })) : undefined));
    renderAt('/catalog/categorias', <AppRoutes />);
    await screen.findByText('INFRA');
    click('Nova categoria');
    type('Nome da categoria', 'Automação');
    type('Bloco na cotação', 'vehicle_access');
    click('Salvar categoria');
    expect(await screen.findByText('Categoria Automação salva.')).toBeTruthy();
    expect(await bodies(sent, 'POST')).toEqual([{ name: 'Automação', quoteBlock: 'vehicle_access', active: true }]);
  });
});

it('sem catalog:view: área sem permissão e nenhuma chamada ao catálogo', async () => {
  const sent = stub(['home:view']);
  renderAt('/catalog', <AppRoutes />);
  expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
  expect(callsOf(sent).filter((call) => call.includes('/catalog'))).toEqual([]);
});
