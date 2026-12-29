import { randomUUID } from 'node:crypto';
import { Errors } from '../../../shared/errors.js';
import { slugify } from '../../../shared/slug.js';
import { MAX_CATEGORIES, MAX_SORT_ORDER, SLUG_MAX } from '../catalog.schemas.js';
import type { NewProduct, PriceChange } from './catalog-import.repository.js';
import type { NewTableOffer, OfferUpdate, StoredTable } from './price-table.repository.js';
import { checkRows, compareOffer, nameKey, NO_MARKUP_KEY, offerKey, type TableSnapshot } from './price-table.rules.js';
import type { ApplyTableInput, CategoryChoice } from './price-table.schemas.js';

export const invalidField = (field: string, message: string) => Errors.validation(message, { fields: [{ field: `body.${field}`, message }] });
const list = (items: (string | number)[]) => items.slice(0, 10).join(', ') + (items.length > 10 ? '…' : '');

/** Decisões + pré-visualização → o que gravar. Lança 400 com o campo na primeira decisão que não cabe. */
export function planTable({ rows }: StoredTable, input: ApplyTableInput, catalog: TableSnapshot) {
  // ───── fornecedores (RN-152) ─────
  const supplierIds = new Set(catalog.suppliers.map((s) => s.id));
  const supplierByName = new Map(catalog.suppliers.map((s) => [nameKey(s.name), s.id]));
  const newSuppliers: { id: string; name: string }[] = [];
  /** A primeira grafia de cada nome, a mesma da pré-visualização. */
  const names = new Map<string, string>();
  for (const r of rows) if (!r.excluded && !r.error && !names.has(nameKey(r.supplier))) names.set(nameKey(r.supplier), r.supplier);
  const chosen = new Map<string, string | null>();
  input.suppliers.forEach(({ key, action, supplierId, name }, i) => {
    const field = `suppliers.${i}`;
    const written = names.get(key);
    if (written === undefined) throw invalidField(`${field}.key`, 'Esse fornecedor não está na pré-visualização.');
    if (chosen.has(key)) throw invalidField(`${field}.key`, `O fornecedor "${written}" tem mais de uma decisão.`);
    if (supplierId && action !== 'link') throw invalidField(`${field}.supplierId`, 'O fornecedor só é informado para vincular.');
    if (name && action !== 'create') throw invalidField(`${field}.name`, 'O nome só é informado para criar.');
    if (action === 'skip') return void chosen.set(key, null);
    if (action === 'link') {
      if (!supplierId || !supplierIds.has(supplierId)) throw invalidField(`${field}.supplierId`, supplierId ? 'Fornecedor não encontrado.' : `Escolha o fornecedor de "${written}".`);
      return void chosen.set(key, supplierId);
    }
    const finalName = name ?? written;
    let id = supplierByName.get(nameKey(finalName));
    if (!id) {
      id = randomUUID();
      supplierByName.set(nameKey(finalName), id);
      newSuppliers.push({ id, name: finalName });
    }
    chosen.set(key, id);
  });
  const undecided = [...names].filter(([key]) => !chosen.has(key)).map(([, name]) => name);
  if (undecided.length) throw invalidField('suppliers', `Escolha vincular, criar ou ignorar para os fornecedores: ${list(undecided)}.`);

  // ───── linhas (RN-155) ─────
  const checked = checkRows(rows, (key) => chosen.get(key) ?? null, catalog);
  const byLine = new Map(checked.map((r) => [r.line, r]));
  const productIds = new Set(catalog.products.map((p) => p.id));
  const decisions = new Map<number, { index: number; productId: string | null }>();
  input.rows.forEach(({ line, action, productId }, index) => {
    const field = `rows.${index}`;
    const row = byLine.get(line);
    if (!row) throw invalidField(`${field}.line`, `A linha ${line} não está na pré-visualização.`);
    if (decisions.has(line)) throw invalidField(`${field}.line`, `A linha ${line} tem mais de uma decisão.`);
    if (action === 'skip' ? productId : !productId) throw invalidField(`${field}.productId`, action === 'skip' ? 'O produto só é informado para vincular.' : `Escolha o produto da linha ${line}.`);
    if (action === 'link' && ['excluded', 'error', 'duplicate'].includes(row.status)) throw invalidField(`${field}.action`, `A linha ${line} não aceita essa decisão. ${row.reason ?? ''}`.trim());
    if (productId && !productIds.has(productId)) throw invalidField(`${field}.productId`, 'Produto não encontrado.');
    decisions.set(line, { index, productId: productId ?? null });
  });

  // ───── categorias (RN-154) ─────
  const categoryIds = new Set(catalog.categories.map((c) => c.id));
  const categoryBySlug = new Map(catalog.categories.flatMap((c) => [[c.slug, c.id], [slugify(c.name, SLUG_MAX), c.id]] as const));
  const newCategories: { id: string; name: string; slug: string; sortOrder: number }[] = [];
  let lastOrder = Math.max(0, ...catalog.categories.map((c) => c.sortOrder));
  /** Só cria a categoria que algum produto usa. */
  const categoryOf = (choice: CategoryChoice, field: string): string => {
    if ('categoryId' in choice) {
      if (!categoryIds.has(choice.categoryId)) throw invalidField(`${field}.category`, 'Categoria não encontrada.');
      return choice.categoryId;
    }
    const slug = slugify(choice.name, SLUG_MAX);
    if (!slug) throw invalidField(`${field}.category`, 'Use ao menos uma letra ou número no nome da categoria.');
    let id = categoryBySlug.get(slug);
    if (!id) {
      if (catalog.categories.length + newCategories.length >= MAX_CATEGORIES) throw Errors.unprocessable(`O limite é de ${MAX_CATEGORIES} categorias. Junte trechos ou use categorias existentes.`);
      id = randomUUID();
      lastOrder = Math.min(lastOrder + 1, MAX_SORT_ORDER);
      categoryBySlug.set(slug, id);
      newCategories.push({ id, name: choice.name, slug, sortOrder: lastOrder });
    }
    return id;
  };
  const sections = input.sections.map((s, i) => ({ ...s, field: `sections.${i}` })).sort((a, b) => a.line - b.line);
  sections.forEach((s, i) => {
    if (sections[i - 1]?.line === s.line) throw invalidField(`${s.field}.line`, `Dois trechos começam na linha ${s.line}.`);
  });
  const types = new Map(input.types.map((t, i) => [nameKey(t.type), { ...t, field: `types.${i}` }]));

  // ───── markup (RN-159) ─────
  const markups = new Map(input.markups.map((m, i) => [m.key, { ...m, field: `markups.${i}` }]));
  for (const { field, markupGroupId, markupMillis } of markups.values()) {
    if (markupGroupId && markupMillis) throw invalidField(`${field}.markupMillis`, 'Escolha um grupo ou um valor, não os dois.');
    if (markupGroupId && !catalog.markupGroupIds.includes(markupGroupId)) throw invalidField(`${field}.markupGroupId`, 'Grupo de markup não encontrado.');
  }

  // ───── o que gravar ─────
  const products: NewProduct[] = [];
  const offers: NewTableOffer[] = [];
  const updates: OfferUpdate[] = [];
  const history: PriceChange[] = [];
  const createdByName = new Map<string, string>();
  const offerOf = new Map(catalog.offers.map((o) => [offerKey(o.productId, o.supplierId), o]));
  const used = new Map<string, number>();
  const withoutCategory: number[] = [];
  const withoutMarkup = new Set<string>();
  let [unchanged, skipped, errors] = [0, 0, 0];

  for (const row of checked) {
    const decision = decisions.get(row.line);
    if (row.status === 'error') { errors++; continue; }
    const supplierId = chosen.get(nameKey(row.supplier));
    if (row.status === 'excluded' || row.status === 'duplicate' || (decision && !decision.productId) || !supplierId || row.costCents === null) { skipped++; continue; }

    let productId = decision?.productId ?? row.productId ?? createdByName.get(nameKey(row.name));
    if (!productId) {
      const type = row.type ? types.get(nameKey(row.type)) : undefined;
      const place = type ?? sections.findLast((s) => s.line <= row.line);
      const markup = row.ownMarkupMillis === null ? markups.get(row.markupKey ?? NO_MARKUP_KEY) : undefined;
      if (row.ownMarkupMillis === null && !markup) withoutMarkup.add(row.markupKey ?? NO_MARKUP_KEY);
      if (!place) { withoutCategory.push(row.line); continue; }
      productId = randomUUID();
      createdByName.set(nameKey(row.name), productId);
      products.push({
        id: productId, name: row.name, brand: null, manufacturerCode: null, ean: null,
        categoryId: categoryOf(place.category, place.field),
        markupGroupId: markup?.markupGroupId ?? null,
        markupMillis: row.ownMarkupMillis ?? markup?.markupMillis ?? null,
      });
    }

    const pair = offerKey(productId, supplierId);
    const other = used.get(pair);
    if (other !== undefined) throw invalidField(decision ? `rows.${decision.index}.productId` : 'rows', `As linhas ${other} e ${row.line} são do mesmo produto e fornecedor. Ignore uma delas.`);
    used.set(pair, row.line);
    const offer = offerOf.get(pair);
    if (!offer) {
      const id = randomUUID();
      offers.push({ id, productId, supplierId, priceCents: row.costCents, priceDate: row.date });
      history.push({ offerId: id, oldPriceCents: null, newPriceCents: row.costCents });
      continue;
    }
    const status = compareOffer(row, offer);
    if (status === 'older_quote') { skipped++; continue; }
    if (status === 'price_changed') {
      updates.push({ offerId: offer.id, priceCents: row.costCents, priceDate: row.date, priceChanged: true });
      history.push({ offerId: offer.id, oldPriceCents: offer.priceCents, newPriceCents: row.costCents });
      continue;
    }
    unchanged++;
    // O mesmo custo, cotado de novo: só a data muda. Oferta desativada volta.
    const newer = row.date !== null && row.date > (offer.priceDate ?? '');
    if (newer || !offer.active) updates.push({ offerId: offer.id, priceCents: offer.priceCents, priceDate: newer ? row.date : offer.priceDate, priceChanged: false });
  }
  if (withoutCategory.length) throw invalidField('sections', `Escolha a categoria das linhas: ${list(withoutCategory)}.`);
  if (withoutMarkup.size) throw invalidField('markups', `Escolha o markup de: ${list([...withoutMarkup])}.`);
  const aliases = [...chosen].map(([key, supplierId]) => ({ nameKey: key, supplierId }));
  return { newSuppliers, newCategories, products, offers, updates, history, aliases, unchanged, skipped, errors };
}
