import { useId } from 'react';
import { Field } from '../../../components/Field.tsx';
import { createProduct, getProduct, updateProduct, type Category, type Product } from '../api.ts';
import { CheckField } from './parts.tsx';
import { RecordFormDialog, useRecordForm } from './RecordForm.tsx';

/** `otherIds` não inclui a principal: ela entra sempre em `categoryIds` ao salvar (RN-103). */
const draftOf = (p: Product) => ({
  name: p.name,
  description: p.description ?? '',
  brand: p.brand ?? '',
  manufacturerCode: p.manufacturerCode ?? '',
  ean: p.ean ?? '',
  primaryCategoryId: p.primaryCategoryId,
  otherIds: p.categoryIds.filter((id) => id !== p.primaryCategoryId),
  active: p.active,
});
type ProductDraft = ReturnType<typeof draftOf>;
const EMPTY: ProductDraft = { name: '', description: '', brand: '', manufacturerCode: '', ean: '', primaryCategoryId: '', otherIds: [], active: true };

const PARTS: readonly (readonly [keyof ProductDraft, string])[] = [
  ['name', 'Nome'],
  ['description', 'Descrição'],
  ['brand', 'Marca'],
  ['manufacturerCode', 'Modelo'],
  ['ean', 'EAN'],
  ['primaryCategoryId', 'Categoria principal'],
  ['otherIds', 'Outras categorias'],
  ['active', 'Situação'],
];

/** RF-104. As ofertas ficam na página do produto. */
export function ProductFormDialog({
  product,
  categories,
  onClose,
  onSaved,
}: {
  product: Product | null;
  categories: readonly Category[];
  onClose: () => void;
  onSaved: (product: Product) => void;
}) {
  const id = useId();
  const form = useRecordForm({
    record: product,
    empty: EMPTY,
    draftOf,
    parts: PARTS,
    check: (draft): Record<string, string> => (draft.primaryCategoryId ? {} : { primaryCategoryId: 'Escolha a categoria principal.' }),
    save: ({ otherIds, ...draft }, opened) => {
      const body = { ...draft, categoryIds: [...new Set([draft.primaryCategoryId, ...otherIds])] };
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
        <Field id={`${id}-description`} label="Descrição (opcional)" error={errors.description} full>
          {(props) => <textarea {...props} rows={3} maxLength={1000} value={draft.description} onChange={(event) => set({ description: event.target.value })} />}
        </Field>
      </div>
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
      {product && <CheckField label="Ativo. Desativado, ele não aparece em projetos novos." checked={draft.active} onChange={(active) => set({ active })} />}
    </RecordFormDialog>
  );
}
