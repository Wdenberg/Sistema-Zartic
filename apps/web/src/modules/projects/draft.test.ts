import { describe, expect, it } from 'vitest';
import { applyGroupMarkup, draftOf, gridGroups, isDirty, isPriceEdited, itemErrors, markupGroups, newItem, parseQuantity, rebaseProject, reprice, repricedMessage, subtotals, textErrors, toBody, type DraftItem, type ProjectDraft } from './draft.ts';
import { fakeFound, fakeItem, fakeProject, uuid } from './test-project.ts';

const patchItem = (draft: ProjectDraft, n: number, patch: Partial<DraftItem>): ProjectDraft => ({ ...draft, items: draft.items.map((item) => (item.productId === uuid(n) ? { ...item, ...patch } : item)) });

describe('cálculos', () => {
  it('subtotais por pacote, em centavos; item com erro ou desmarcado não entra', () => {
    const { items } = draftOf(fakeProject([fakeItem(1, { quantity: 3, unitPriceCents: 1010, includedPremium: true }), fakeItem(2, { quantity: 2, unitPriceCents: 5 })]));
    expect(subtotals(items)).toEqual({ gold: 3040, premium: 3030 });
    expect(subtotals([{ ...items[0]!, quantity: '' }, items[1]!])).toEqual({ gold: 10, premium: 0 });
    expect(subtotals([{ ...items[0]!, included: false }, items[1]!])).toEqual({ gold: 10, premium: 0 });
  });

  it('quantidade: inteiro de 1 a 100.000 (RN-122)', () => {
    expect(['1', ' 7 ', '100000'].map(parseQuantity)).toEqual([1, 7, 100_000]);
    for (const text of ['', '0', '-1', '1,5', '1.5', '100001', 'x']) expect(parseQuantity(text), text).toBeNull();
  });

  it('erros do item: pacote, quantidade e preço; desmarcado não tem erro (RN-123)', () => {
    const item = { ...newItem(fakeFound(1)), quantity: '0', price: '10.50' };
    expect(Object.keys(itemErrors(item)).sort()).toEqual(['packages', 'price', 'quantity']);
    expect(itemErrors({ ...item, included: false })).toEqual({});
  });

  it('dados: nomes obrigatórios e apartamentos inteiros', () => {
    const draft = { ...draftOf(fakeProject()), name: ' ', customerName: '', apartments: '1,5' };
    expect(Object.keys(textErrors(draft)).sort()).toEqual(['customer.apartmentsCount', 'customer.name', 'name']);
  });
});

describe('markup (RN-134, RN-135)', () => {
  const sold = (n: number, patch = {}) => fakeItem(n, { unitCostCents: 1000, markupMillis: 1600, markupGroupName: 'Geral', catalogUnitPriceCents: 1600, unitPriceCents: 1600, ...patch });

  it('digitar o markup recalcula a venda; incompleto, é erro e o valor fica', () => {
    const [item] = draftOf(fakeProject([sold(1)])).items as [DraftItem];
    expect(item).toMatchObject({ markup: '1,6', price: '16,00', offer: { priceCents: 1000 } });
    expect(reprice(item, { markup: '1,75' })).toMatchObject({ price: '17,50' });
    const half = reprice(item, { markup: '' });
    expect([half.price, Object.keys(itemErrors(half))]).toEqual(['16,00', ['markup']]);
    expect(newItem(fakeFound(2, [1000], { markupMillis: 2000, markupGroupName: 'HDs' }))).toMatchObject({ markup: '2', price: '20,00', markupGroup: 'HDs' });
  });

  it('por grupo: muda os incluídos dele, também tecla a tecla, e mantém o valor editado à mão', () => {
    const { items } = draftOf(fakeProject([sold(1), sold(2, { unitPriceCents: 1550 }), fakeItem(3)]));
    expect(markupGroups(items)).toEqual([{ name: 'Geral', count: 2, markup: '1,6' }, { name: null, count: 1, markup: '1' }]);
    const next = ['', '2', '2,', '2,5'].reduce((list, text) => applyGroupMarkup(list, 'Geral', text), items);
    expect(next.map((item) => [item.markup, item.price])).toEqual([['2,5', '25,00'], ['2,5', '15,50'], ['1', '10,00']]);
    expect(markupGroups([next[0]!, items[1]!])[0]).toMatchObject({ markup: null });
  });

  it('corpo: o markup só vai quando não é o que a API já usaria', () => {
    const draft = draftOf(fakeProject([sold(1), sold(2)]));
    const { items } = toBody({ ...draft, items: [draft.items[0]!, reprice(draft.items[1]!, { markup: '2' })] }, 1);
    expect(items.map((item) => [item.markupMillis, item.unitPriceCents])).toEqual([[undefined, undefined], [2000, undefined]]);
  });

  it('409: o meu markup com o custo novo da outra sessão refaz a conta', () => {
    const opened = draftOf(fakeProject([sold(1)]));
    const mine = { ...opened, items: [reprice(opened.items[0]!, { markup: '2' })] };
    const { draft } = rebaseProject(opened, mine, draftOf(fakeProject([sold(1, { unitCostCents: 1200, catalogUnitPriceCents: 1920, unitPriceCents: 1920 })])));
    expect(draft.items[0]).toMatchObject({ markup: '2', price: '24,00' });
    expect(isPriceEdited(draft.items[0]!)).toBe(false);
  });
});

describe('alterações pendentes', () => {
  const saved = draftOf(fakeProject([fakeItem(1), fakeItem(2)]));

  it('o mesmo valor escrito de outro jeito não conta', () => {
    expect(isDirty(saved, saved)).toBe(false);
    expect(isDirty(patchItem(saved, 1, { price: '10', quantity: '01' }), saved)).toBe(false);
    expect(isDirty({ ...saved, name: `${saved.name} ` }, saved)).toBe(false);
  });

  it('dado, item, pacote, fornecedor e inclusão contam; marcar e desmarcar, não', () => {
    expect(isDirty({ ...saved, notes: 'x' }, saved)).toBe(true);
    for (const patch of [{ quantity: '2' }, { quantity: '' }, { price: '11' }, { premium: true }, { included: false }, { offer: { ...saved.items[0]!.offer, id: uuid(77) } }]) {
      expect(isDirty(patchItem(saved, 1, patch), saved), JSON.stringify(patch)).toBe(true);
    }
    expect(isDirty({ ...saved, items: [...saved.items, newItem(fakeFound(3))] }, saved)).toBe(true);
    expect(isDirty({ ...saved, items: [...saved.items, { ...newItem(fakeFound(3)), included: false }] }, saved)).toBe(false);
  });
});

it('corpo: só os incluídos, o preço só quando editado e texto vazio como nulo (RN-121, RN-126)', () => {
  const draft = draftOf(fakeProject([fakeItem(1), fakeItem(2, { unitPriceCents: 900 }), fakeItem(3), fakeItem(4, { supplierOfferId: null })]));
  const body = toBody(patchItem(draft, 3, { included: false }), 7);
  expect(body).toMatchObject({ revision: 7, notes: null, customer: { address: null, apartmentsCount: null } });
  expect(body.items).toEqual([
    { productId: uuid(1), supplierOfferId: uuid(1001), quantity: 1, includedGold: true, includedPremium: false },
    { productId: uuid(2), supplierOfferId: uuid(1002), quantity: 1, unitPriceCents: 900, includedGold: true, includedPremium: false },
    { productId: uuid(4), quantity: 1, includedGold: true, includedPremium: false },
  ]);
});

it('item novo entra com a oferta mais barata e sem pacote (RN-124)', () => {
  expect(newItem(fakeFound(1, [2000, 1500]))).toMatchObject({ offer: { supplierName: 'Beta Fictícia', priceCents: 1500 }, price: '15,00', quantity: '1', gold: false, premium: false });
});

describe('409: a versão atual entra sem perder a grade', () => {
  const opened = draftOf(fakeProject([fakeItem(1), fakeItem(2), fakeItem(3)]));

  it('junta os campos que cada sessão mudou no mesmo item', () => {
    const mine = patchItem(opened, 1, { quantity: '5' });
    const current = draftOf(fakeProject([fakeItem(1, { catalogUnitPriceCents: 1200, unitPriceCents: 1200, includedPremium: true }), fakeItem(2), fakeItem(3)]));
    const { draft, keptMine } = rebaseProject(opened, mine, current);
    expect(draft.items[0]).toMatchObject({ quantity: '5', price: '12,00', premium: true, offer: { priceCents: 1200 } });
    expect(keptMine).toEqual(['Produto 1']);
  });

  it('mantém o que incluí, o que tirei e o fornecedor que troquei; aceita o que a outra tirou e incluiu', () => {
    const other = { id: uuid(2001), supplierName: 'Beta Fictícia', supplierCode: 'B', priceCents: 700 };
    const mine = patchItem(patchItem({ ...opened, items: [...opened.items, { ...newItem(fakeFound(9)), gold: true }] }, 2, { included: false }), 1, { offer: other, price: '7,00' });
    const current = draftOf(fakeProject([fakeItem(1), fakeItem(2), fakeItem(4)]));
    const { draft, changedElsewhere } = rebaseProject(opened, mine, current);
    expect(draft.items.map((item) => [item.name, item.included, item.price])).toEqual([
      ['Produto 1', true, '7,00'],
      ['Produto 2', false, '10,00'],
      ['Produto 4', true, '10,00'],
      ['Produto 9', true, '10,00'],
    ]);
    expect(changedElsewhere).toEqual(['Produto 4', 'Produto 3']);
  });

  it('sem nada meu, fica igual à versão atual', () => {
    const current = draftOf(fakeProject([fakeItem(2, { quantity: 9 })], { name: 'Outro nome' }));
    expect(isDirty(rebaseProject(opened, opened, current).draft, current)).toBe(false);
  });
});

describe('grade', () => {
  const infra = { categoryId: uuid(8002), categoryName: 'INFRA' };
  const found = [fakeFound(5, [1], { name: 'Bala' }), fakeFound(1, [1], { name: 'Produto 1' }), fakeFound(6, [1], { name: 'Cabo', ...infra })];

  it('junta itens e catálogo por categoria, pelo nome, sem repetir', () => {
    const items = draftOf(fakeProject([fakeItem(1), fakeItem(2, { productName: 'Alarme' })])).items;
    expect(gridGroups(items, found, '').map((g) => [g.categoryName, g.included, g.rows.map((r) => r.name)])).toEqual([
      ['CFTV', 2, ['Alarme', 'Bala', 'Produto 1']],
      ['INFRA', 0, ['Cabo']],
    ]);
  });

  it('só incluídos: a ordem do documento, com busca sem acento nem maiúsculas', () => {
    const items = draftOf(fakeProject([fakeItem(1, { productName: 'Câmera' }), fakeItem(2, { productName: 'Alarme', brand: 'Óptica' })])).items;
    const names = (q: string) => gridGroups(items, null, q).flatMap((g) => g.rows.map((r) => r.name));
    expect(names('')).toEqual(['Câmera', 'Alarme']);
    expect(names('CAMERA')).toEqual(['Câmera']);
    expect(names('optica')).toEqual(['Alarme']);
  });

  it('a categoria que só está no projeto entra na ordem dela', () => {
    const items: DraftItem[] = [newItem(fakeFound(6, [1], infra)), newItem(fakeFound(7, [1], { categoryId: uuid(8003), categoryName: 'OUTRA' }))];
    expect(gridGroups(items, found, '').map((g) => g.categoryName)).toEqual(['CFTV', 'INFRA', 'OUTRA']);
  });
});

it('preço que mudou no catálogo entre a busca e o salvar: a mensagem diz de quanto para quanto', () => {
  const sent = draftOf(fakeProject([fakeItem(1), fakeItem(2)]));
  const item = sent.items[0]!;
  const saved = { ...sent, items: [{ ...item, offer: { ...item.offer, priceCents: 2000 }, price: '20,00' }, sent.items[1]!] };
  expect(repricedMessage(sent, sent)).toBe('');
  expect(repricedMessage(sent, saved).replace(/\s/g, ' ')).toBe(' O preço mudou no catálogo e foi salvo o atual: Produto 1 (R$ 10,00 → R$ 20,00). Confira os subtotais.');
  // Preço editado por quem salvou: é o dele que vale.
  expect(repricedMessage({ ...sent, items: [{ ...item, price: '15,00' }] }, saved)).toBe('');
});
