// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, json, noContent, stubModuleApi, validationError } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { Project } from '../api.ts';
import { fakeFound, fakeItem, fakeProject, uuid } from '../test-project.ts';

/** Área de Projetos e tela do projeto (F11). */

beforeAll(installDialogPolyfill);
beforeEach(() => setBrowserPath('/login'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
afterAll(() => setBrowserPath('/'));

const EDIT = ['projects:edit', 'projects:view'];
const PATH = `/projects/${uuid(1)}`;
const found = [fakeFound(1, [1000, 1500]), fakeFound(2, [2000])];
const conflict = () => apiError(409, 'REVISION_CONFLICT', 'O registro mudou.');

function stub(project: () => Project, answers: Record<string, () => Response> = {}, scopes = EDIT) {
  return stubModuleApi(scopes, (request, url) => {
    const answer = answers[`${request.method} ${url.pathname.replace(`/api${PATH}`, '')}`];
    if (answer) return answer();
    if (url.pathname === '/api/projects/product-search') {
      const ids = url.searchParams.get('productIds')?.split(',');
      return json(200, { items: found.filter((p) => !ids || ids.includes(p.productId)), nextCursor: null });
    }
    if (url.pathname.endsWith('/exports')) return json(200, { items: [], nextCursor: null });
    if (request.method === 'GET' && url.pathname === `/api${PATH}`) return json(200, project());
    if (url.pathname === '/api/projects/') {
      const { customer, ...rest } = project();
      return json(200, { items: [{ ...rest, customerName: customer.name }], nextCursor: null });
    }
    return undefined;
  });
}
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const foot = () => within(screen.getByRole('region', { name: 'Subtotais e ações' }));
const open = async () => {
  renderAt(PATH, <AppRoutes />);
  await screen.findByRole('heading', { name: 'Condomínio Fictício', level: 1 });
};
const bodyOf = async (sent: Request[], method: string) => (await sent.filter((r) => r.method === method).at(-1)!.json()) as Record<string, unknown>;

it('inclui pelo pacote, recalcula os subtotais, bloqueia o item sem pacote e salva só o necessário', async () => {
  let current = fakeProject();
  const sent = stub(() => current, { 'PUT ': () => json(200, (current = fakeProject([fakeItem(1, { quantity: 3, includedPremium: true })], { revision: 2 }))) });
  await open();
  expect(button('Salvar').disabled).toBe(true);
  expect(screen.getByRole('link', { name: 'Próxima' })).toBeTruthy();

  fireEvent.click(await screen.findByLabelText('Gold: Produto 1'));
  expect(screen.getByLabelText<HTMLInputElement>('Incluir Produto 1').checked).toBe(true);
  type('Quantidade de Produto 1', '3');
  expect(foot().getAllByText(/R\$\s30,00/)).toHaveLength(1);
  // Pendente: nada de avançar, exportar ou finalizar.
  for (const name of ['Próxima', 'Exportar', 'Finalizar', 'Atualizar preços']) expect(button(name).disabled, name).toBe(true);
  expect(foot().getByText(/Há alterações por salvar/)).toBeTruthy();

  fireEvent.click(screen.getByLabelText('Incluir Produto 2'));
  expect(screen.getByText('Escolha Gold, Premium ou os dois.')).toBeTruthy();
  click('Salvar');
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Gold: Produto 2')));
  expect(sent.some((r) => r.method === 'PUT')).toBe(false);

  fireEvent.click(screen.getByLabelText('Incluir Produto 2'));
  fireEvent.click(screen.getByLabelText('Premium: Produto 1'));
  click('Salvar');
  await screen.findByText('Projeto salvo.');
  expect(await bodyOf(sent, 'PUT')).toMatchObject({ revision: 1, items: [{ productId: uuid(1), supplierOfferId: uuid(1001), quantity: 3, includedGold: true, includedPremium: true }] });
  expect(foot().getAllByText(/R\$\s30,00/)).toHaveLength(2);
  expect(button('Exportar').disabled).toBe(false);
});

it('fornecedor: a mais barata indicada, a troca leva o preço, e voltar traz o preço congelado', async () => {
  stub(() => fakeProject([fakeItem(1, { catalogUnitPriceCents: 800, unitPriceCents: 750 })]));
  await open();
  const select = screen.getByLabelText<HTMLSelectElement>('Fornecedor de Produto 1');
  await waitFor(() => expect([...select.options].map((o) => o.text.replaceAll('\u00a0', ' '))).toEqual(['Alfa Fictícia: R$ 8,00, hoje R$ 10,00 (mais barata)', 'Beta Fictícia: R$ 15,00']));
  expect(screen.getByText(/Calculado: R\$\s8,00/)).toBeTruthy();
  fireEvent.change(select, { target: { value: uuid(2001) } });
  expect(screen.getByLabelText<HTMLInputElement>('Valor unitário de Produto 1').value).toBe('15,00');
  fireEvent.change(select, { target: { value: uuid(1001) } });
  expect(screen.getByLabelText<HTMLInputElement>('Valor unitário de Produto 1').value).toBe('7,50');
  expect(button('Salvar').disabled).toBe(true);
});

it('markup: o número digitado recalcula a venda, no item e no grupo, e vai em milésimos', async () => {
  const geral = { unitCostCents: 1000, markupMillis: 1600, markupGroupName: 'Geral', catalogUnitPriceCents: 1600, unitPriceCents: 1600 };
  const sent = stub(() => fakeProject([fakeItem(1, geral), fakeItem(2, geral)]), { 'PUT ': () => json(200, fakeProject([], { revision: 2 })) });
  await open();
  const price = (n: number) => screen.getByLabelText<HTMLInputElement>(`Valor unitário de Produto ${n}`).value;
  type('Markup de Produto 1', '0,5');
  expect(screen.getByText(/Use um número de 1 a 99,999/)).toBeTruthy();
  type('Markup de Produto 1', '1,75');
  expect([price(1), price(2)]).toEqual(['17,50', '16,00']);
  // Valores diferentes no grupo: o campo dele fica vazio até a pessoa digitar um para todos.
  const group = screen.getByLabelText<HTMLInputElement>(/^Geral/);
  expect(group.value).toBe('');
  fireEvent.change(group, { target: { value: '2' } });
  expect([price(1), price(2)]).toEqual(['20,00', '20,00']);
  click('Salvar');
  await waitFor(() => expect(sent.some((r) => r.method === 'PUT')).toBe(true));
  const { items } = (await bodyOf(sent, 'PUT')) as { items: Record<string, unknown>[] };
  expect(items.map((item) => [item.markupMillis, 'unitPriceCents' in item])).toEqual([[2000, false], [2000, false]]);
});

it('409 ao salvar: recarregar junta a versão atual sem perder a grade', async () => {
  let current = fakeProject([fakeItem(1), fakeItem(2)]);
  const answers = [conflict, () => json(200, fakeProject([fakeItem(1, { quantity: 5 }), fakeItem(2, { quantity: 9 })], { revision: 3 }))];
  const sent = stub(() => current, { 'PUT ': () => answers.shift()!() });
  await open();
  type('Quantidade de Produto 1', '5');
  current = fakeProject([fakeItem(1), fakeItem(2, { quantity: 9 })], { revision: 2 });
  click('Salvar');
  await screen.findByText('Este registro mudou em outra sessão.');
  click('Recarregar');
  await screen.findByText(/Mudou na outra sessão: Produto 2/);
  expect(screen.getByLabelText<HTMLInputElement>('Quantidade de Produto 1').value).toBe('5');
  expect(screen.getByLabelText<HTMLInputElement>('Quantidade de Produto 2').value).toBe('9');
  click('Salvar');
  await screen.findByText('Projeto salvo.');
  expect(await bodyOf(sent, 'PUT')).toMatchObject({ revision: 2 });
});

it('erro da API num item aparece na linha dele', async () => {
  stub(() => fakeProject([fakeItem(1), fakeItem(2)]), { 'PUT ': () => validationError([{ field: 'body.items.1.supplierOfferId', message: 'Oferta não encontrada ou inativa.' }]) });
  await open();
  type('Quantidade de Produto 1', '2');
  click('Salvar');
  const row = (await screen.findByText('Oferta não encontrada ou inativa.')).closest('tr')!;
  expect(within(row).getByText('Produto 2')).toBeTruthy();
});

it('o preço mudou no catálogo antes de salvar: avisa junto do "Projeto salvo."', async () => {
  let current = fakeProject();
  stub(() => current, { 'PUT ': () => json(200, (current = fakeProject([fakeItem(1, { catalogUnitPriceCents: 2000, unitPriceCents: 2000 })], { revision: 2 }))) });
  await open();
  fireEvent.click(await screen.findByLabelText('Gold: Produto 1'));
  click('Salvar');
  expect(await screen.findByText(/Projeto salvo\. O preço mudou no catálogo.*Produto 1 \(R\$\s10,00 → R\$\s20,00\)/)).toBeTruthy();
});

it('o que é digitado durante a gravação continua pendente', async () => {
  let answer!: (response: Response) => void;
  stub(() => fakeProject([fakeItem(1)]), { 'PUT ': () => new Promise<Response>((done) => (answer = done)) as unknown as Response });
  await open();
  type('Quantidade de Produto 1', '2');
  click('Salvar');
  await screen.findByText('Salvando…');
  type('Quantidade de Produto 1', '3');
  await waitFor(() => expect(answer).toBeTruthy());
  answer(json(200, fakeProject([fakeItem(1, { quantity: 2 })], { revision: 2 })));
  await screen.findByText('Projeto salvo.');
  expect(screen.getByLabelText<HTMLInputElement>('Quantidade de Produto 1').value).toBe('3');
  expect(button('Salvar').disabled).toBe(false);
});

it('atualizar preços mostra o que mudou, o editado mantido e o que ficou sem oferta', async () => {
  const project = fakeProject([fakeItem(1), fakeItem(2)]);
  stub(() => project, {
    'POST /refresh-prices': () =>
      json(200, {
        project: fakeProject([fakeItem(1, { catalogUnitPriceCents: 1200, unitPriceCents: 1200 }), fakeItem(2)], { revision: 2 }),
        changed: [{ productId: uuid(1), productName: 'Produto 1', oldCatalogUnitPriceCents: 1000, catalogUnitPriceCents: 1200, oldUnitPriceCents: 1000, unitPriceCents: 1200 }],
        unavailable: [{ productId: uuid(2), productName: 'Produto 2', supplierName: 'Alfa Fictícia' }],
      }),
  });
  await open();
  click('Atualizar preços');
  await screen.findByText('1 preço atualizado.');
  expect(screen.getByText(/Produto 1: R\$\s10,00 → R\$\s12,00/)).toBeTruthy();
  expect(screen.getByText('Produto 2 (Alfa Fictícia)')).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Valor unitário de Produto 1').value).toBe('12,00');
});

it('finalizado: só leitura; reabrir pede a justificativa', async () => {
  const items = [fakeItem(1)];
  const sent = stub(() => fakeProject(items, { status: 'finalized' }), { 'POST /reopen': () => json(200, fakeProject(items, { revision: 2 })) });
  await open();
  expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>('Quantidade de Produto 1').readOnly).toBe(true);
  expect(screen.getByLabelText<HTMLInputElement>('Gold: Produto 1').disabled).toBe(true);
  expect(button('Exportar').disabled).toBe(false);
  click('Reabrir');
  type('Justificativa', 'curta');
  click('Reabrir projeto');
  await screen.findByText('Explique em ao menos 10 caracteres.');
  type('Justificativa', 'O cliente pediu outra câmera.');
  click('Reabrir projeto');
  await screen.findByText(/Projeto reaberto/);
  expect(await bodyOf(sent, 'POST')).toEqual({ revision: 1, reason: 'O cliente pediu outra câmera.' });
  expect(button('Salvar')).toBeTruthy();
});

it('exporta e relê o histórico', async () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
  const sent = stub(() => fakeProject([fakeItem(1)]), {
    'POST /exports': () => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="2026-001-G.pdf"' } }),
  });
  await open();
  click('Exportar');
  expect(within(screen.getByRole('group', { name: 'Documentos' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['PDF Gold', 'PDF Premium', 'Excel GoldNão enviar ao cliente', 'Excel PremiumNão enviar ao cliente']);
  click('PDF Gold');
  const reads = () => sent.filter((r) => r.method === 'GET' && r.url.endsWith('/exports')).length;
  await waitFor(() => expect(reads()).toBe(2));
  expect(await bodyOf(sent, 'POST')).toEqual({ format: 'pdf', tier: 'gold' });
});

it('sair pelo menu com alterações pede confirmação; sem alterações, não', async () => {
  stub(() => fakeProject([fakeItem(1)]));
  await open();
  type('Quantidade de Produto 1', '2');
  const back = screen.getByRole('link', { name: '← Projetos' });
  fireEvent.click(back);
  const dialog = await screen.findByRole('dialog', { name: 'Sair sem salvar?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Continuar editando' }));
  expect(screen.getByLabelText<HTMLInputElement>('Quantidade de Produto 1').value).toBe('2');
  fireEvent.click(back);
  click('Sair sem salvar');
  await screen.findByRole('heading', { name: 'Projetos', level: 1 });
});

it('descartar volta ao que está salvo', async () => {
  stub(() => fakeProject([fakeItem(1)]));
  await open();
  type('Nome do projeto', 'Outro');
  click('Descartar');
  click('Descartar alterações');
  await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Nome do projeto').value).toBe('Condomínio Fictício'));
  expect(button('Salvar').disabled).toBe(true);
});

it('quem só consulta vê os itens, sem ações', async () => {
  const sent = stub(() => fakeProject([fakeItem(1)]), {}, ['projects:view']);
  await open();
  for (const name of ['Salvar', 'Exportar', 'Finalizar', 'Atualizar preços']) expect(screen.queryByRole('button', { name }), name).toBeNull();
  expect(screen.queryByLabelText('Incluir Produto 1')).toBeNull();
  expect(sent.some((r) => r.url.includes('product-search'))).toBe(false);
});

it('lista: apaga o rascunho só depois de confirmar, e cria um projeto', async () => {
  const sent = stub(() => fakeProject(), { 'DELETE ': noContent, 'POST /api/projects/': () => json(201, fakeProject()) });
  renderAt('/projects', <AppRoutes />);
  await screen.findByText('2026-001');
  expect(screen.queryByRole('button', { name: 'Arquivar 2026-001' })).toBeNull();
  click('Apagar 2026-001');
  expect(sent.some((r) => r.method === 'DELETE')).toBe(false);
  click('Apagar projeto');
  await screen.findByText('Projeto 2026-001 apagado.');

  click(/Iniciar projeto/);
  click('Criar projeto');
  expect(await screen.findAllByText('Preencha este campo.')).toHaveLength(2);
  type('Nome do projeto', 'Novo');
  type('Nome do cliente', 'Cliente Novo');
  click('Criar projeto');
  await screen.findByRole('heading', { name: 'Condomínio Fictício', level: 1 });
  expect(await bodyOf(sent, 'POST')).toMatchObject({ name: 'Novo', customer: { name: 'Cliente Novo', customerId: null } });
});
