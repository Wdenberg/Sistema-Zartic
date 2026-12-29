import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { Field } from '../../../components/Field.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { formatMarkup, MARKUP_ERROR, parseMarkup } from '../../../lib/markup.ts';
import { createProduct, getProduct, markupGroupsQuery, updateProduct, type Category, type Product } from '../api.ts';
import { CheckField } from './parts.tsx';
import { RecordFormDialog, useRecordForm } from './RecordForm.tsx';

/** No seletor de markup, `''` é nenhum e `OWN` é um valor só deste produto; o resto é o id do grupo (RN-138). */
const OWN = 'own';

/** `otherIds` não inclui a principal: ela entra sempre em `categoryIds` ao salvar (RN-103). */
const draftOf = (p: Product) => ({
  name: p.name,
  description: p.description ?? '',
  brand: p.brand ?? '',
  manufacturerCode: p.manufacturerCode ?? '',
  ean: p.ean ?? '',
  primaryCategoryId: p.primaryCategoryId,
  otherIds: p.categoryIds.filter((id) => id !== p.primaryCategoryId),
  markup: p.markupMillis === null ? (p.markupGroupId ?? '') : OWN,
  ownMarkup: p.markupMillis === null ? '' : formatMarkup(p.markupMillis),
  active: p.active,
});
type ProductDraft = ReturnType<typeof draftOf>;
const EMPTY: ProductDraft = { name: '', description: '', brand: '', manufacturerCode: '', ean: '', primaryCategoryId: '', otherIds: [], markup: '', ownMarkup: '', active: true };

const PARTS: readonly (readonly [keyof ProductDraft, string])[] = [
  ['name', 'Nome'],
  ['description', 'Descrição'],
  ['brand', 'Marca'],
  ['manufacturerCode', 'Modelo'],
  ['ean', 'EAN'],
  ['primaryCategoryId', 'Categoria principal'],
  ['otherIds', 'Outras categorias'],
  ['markup', 'Markup'],
  ['ownMarkup', 'Valor do markup'],
  ['active', 'Situação'],
];

/** RF-104. As ofertas ficam na página do produto. */
export function ProductFormDialog({
  product,
  categories,
  onDelete,
  onClose,
  onSaved,
}: {
  product: Product | null;
  categories: readonly Category[];
  /** Só na edição. */
  onDelete?: () => void;
  onClose: () => void;
  onSaved: (product: Product) => void;
}) {
  const id = useId();
  const markups = useQuery(markupGroupsQuery());
  const form = useRecordForm({
    record: product,
    empty: EMPTY,
    draftOf,
    parts: PARTS,
    check: (draft): Record<string, string> => ({
      ...(draft.primaryCategoryId ? {} : { primaryCategoryId: 'Escolha a categoria principal.' }),
      ...(draft.markup === OWN && parseMarkup(draft.ownMarkup) === null ? { markupMillis: MARKUP_ERROR } : {}),
    }),
    save: ({ otherIds, markup, ownMarkup, ...draft }, opened) => {
      const own = markup === OWN;
      const body = { ...draft, markupGroupId: own ? null : markup || null, markupMillis: own ? parseMarkup(ownMarkup) : null, categoryIds: [...new Set([draft.primaryCategoryId, ...otherIds])] };
      return opened ? updateProduct(opened.id, { ...body, revision: opened.revision }) : createProduct(body);
    },
    reload: getProduct,
    onSaved,
  });
  const { draft, set, errors } = form;
  // Categoria desativada só aparece se o produto já está nela.
  const choices = categories.filter((c) => c.active || c.id === draft.primaryCategoryId || draft.otherIds.includes(c.id) || product?.categoryIds.includes(c.id));
  const label = (c: Category) => (c.active ? c.name : `${c.name} (desativada)`);
  const text = (key: 'name' | 'brand' | 'manufacturerCode' | 'ean', title: string, max: number, options: { full?: boolean; required?: boolean; hint?: string } = {}) => (
    <Field id={`${id}-${key}`} label={title} error={errors[key]} hint={options.hint} full={options.full ?? false} required={options.required ?? false}>
      {(props) => <input {...props} maxLength={max} autoComplete="off" value={draft[key]} onChange={(event) => set({ [key]: event.target.value })} />}
    </Field>
  );

  return (
    <RecordFormDialog
      form={form.state}
      title={product ? 'Editar produto' : 'Novo produto'}
      {...(product ? {} : { subtitle: 'Depois de salvar, cadastre os preços de cada fornecedor.' })}
      submitLabel="Salvar produto"
      onClose={onClose}
    >
      <div className="form-grid">
        {text('name', 'Nome do produto', 250, { full: true, required: true })}
        {text('brand', 'Marca (opcional)', 80)}
        {text('manufacturerCode', 'Modelo (opcional)', 80, { hint: 'O código do fabricante.' })}
        {text('ean', 'EAN (opcional)', 14, { hint: 'O número do código de barras.' })}
        <Field id={`${id}-primary`} label="Categoria principal" error={errors.primaryCategoryId ?? errors.categoryIds} hint="Define onde o produto aparece no projeto e na proposta." required>
          {(props) => (
            <select
              {...props}
              value={draft.primaryCategoryId}
              onChange={(event) => set({ primaryCategoryId: event.target.value, otherIds: draft.otherIds.filter((other) => other !== event.target.value) })}
            >
              <option value="">Escolha…</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {label(c)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id={`${id}-markup`} label="Markup" error={errors.markupGroupId} hint="Com que markup o produto entra num projeto. Lá, ele pode ser trocado.">
          {(props) => (
            <select {...props} value={draft.markup} onChange={(event) => set({ markup: event.target.value })}>
              <option value="">Sem markup (1)</option>
              {/* Sem a lista (carregando ou com erro), o grupo atual continua escolhido. */}
              {!markups.data && draft.markup !== '' && draft.markup !== OWN && <option value={draft.markup}>Grupo atual</option>}
              {markups.data?.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name} ({formatMarkup(group.markupMillis)})
                </option>
              ))}
              <option value={OWN}>Valor próprio…</option>
            </select>
          )}
        </Field>
        {draft.markup === OWN && (
          <Field id={`${id}-own-markup`} label="Valor do markup" error={errors.markupMillis} required>
            {(props) => <input {...props} inputMode="decimal" maxLength={6} autoComplete="off" placeholder="1,6" value={draft.ownMarkup} onChange={(event) => set({ ownMarkup: event.target.value })} />}
          </Field>
        )}
        <Field id={`${id}-description`} label="Descrição (opcional)" error={errors.description} full>
          {(props) => <textarea {...props} rows={3} maxLength={1000} value={draft.description} onChange={(event) => set({ description: event.target.value })} />}
        </Field>
      </div>
      {markups.error && <ErrorNotice error={markups.error} />}
      {choices.length > 1 && (
        <fieldset className="catalog-categories">
          <legend>Outras categorias (opcional)</legend>
          {choices
            .filter((c) => c.id !== draft.primaryCategoryId)
            .map((c) => (
              <CheckField
                key={c.id}
                label={label(c)}
                checked={draft.otherIds.includes(c.id)}
                // Na ordem da lista: marcar e desmarcar volta ao rascunho original, sem pedir confirmação ao fechar.
                onChange={(on) => set({ otherIds: categories.map((item) => item.id).filter((item) => (item === c.id ? on : draft.otherIds.includes(item))) })}
              />
            ))}
        </fieldset>
      )}
      {product && (
        <>
          <CheckField label="Ativo. Desativado, ele não aparece em projetos novos." checked={draft.active} onChange={(active) => set({ active })} />
          <p className="catalog-delete">
            Cadastrou por engano?{' '}
            <button type="button" className="link-button" onClick={onDelete}>
              Excluir produto
            </button>
          </p>
        </>
      )}
    </RecordFormDialog>
  );
}
