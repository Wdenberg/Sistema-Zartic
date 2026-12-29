import { useId } from 'react';
import { Field } from '../../../components/Field.tsx';
import { createCategory, listCategories, updateCategory, type Category } from '../api.ts';
import { CheckField } from './parts.tsx';
import { RecordFormDialog, useRecordForm } from './RecordForm.tsx';

type Block = NonNullable<Category['quoteBlock']>;
/** RN-168: os blocos do modelo do Excel, na ordem dele. */
const BLOCKS: readonly (readonly [Block, string])[] = [
  ['cctv', 'CFTV'],
  ['alarm', 'Alarme'],
  ['electric_fence', 'Cerca elétrica'],
  ['pedestrian_access', 'Acesso de pedestres'],
  ['vehicle_access', 'Acesso de veículos'],
  ['traffic_light', 'Semáforo'],
  ['guard_tour', 'Bastão de ronda'],
];

const draftOf = (c: Category) => ({ name: c.name, slug: c.slug, quoteBlock: c.quoteBlock, active: c.active });
const EMPTY = { name: '', slug: '', quoteBlock: null as Block | null, active: true };

async function current(id: string): Promise<Category> {
  const found = (await listCategories()).find((category) => category.id === id);
  if (!found) throw new Error('Categoria ausente na lista.');
  return found;
}

/** RF-102. A posição muda na lista, não aqui. */
export function CategoryFormDialog({ category, onClose, onSaved }: { category: Category | null; onClose: () => void; onSaved: (category: Category) => void }) {
  const id = useId();
  const form = useRecordForm({
    record: category,
    empty: EMPTY,
    draftOf,
    parts: [['name', 'Nome'], ['slug', 'Identificador'], ['quoteBlock', 'Bloco na cotação'], ['active', 'Situação']],
    save: ({ slug, ...draft }, opened) => {
      const body = { ...draft, ...(slug.trim() ? { slug: slug.trim() } : {}) };
      return opened ? updateCategory(opened.id, { ...body, revision: opened.revision }) : createCategory(body);
    },
    reload: current,
    onSaved,
  });
  const { draft, set, errors } = form;
  return (
    <RecordFormDialog
      form={form.state}
      title={category ? 'Editar categoria' : 'Nova categoria'}
      {...(category ? {} : { subtitle: 'Ela entra no fim da lista. Depois, mude a posição pelas setas.' })}
      submitLabel="Salvar categoria"
      onClose={onClose}
    >
      <div className="form-grid">
        <Field id={`${id}-name`} label="Nome da categoria" error={errors.name} required>
          {(props) => <input {...props} maxLength={80} autoComplete="off" value={draft.name} onChange={(event) => set({ name: event.target.value })} />}
        </Field>
        <Field id={`${id}-slug`} label="Identificador (opcional)" error={errors.slug} hint={`Reconhece a categoria nas planilhas. Vazio, ${category ? 'continua o atual' : 'sai do nome'}.`}>
          {(props) => <input {...props} maxLength={60} autoComplete="off" value={draft.slug} onChange={(event) => set({ slug: event.target.value })} />}
        </Field>
        <Field id={`${id}-block`} label="Bloco na cotação" error={errors.quoteBlock} hint="Onde os itens entram no Excel do projeto. Sem ele, o Excel não é gerado.">
          {(props) => (
            <select {...props} value={draft.quoteBlock ?? ''} onChange={(event) => set({ quoteBlock: (event.target.value || null) as Block | null })}>
              <option value="">Escolher depois</option>
              {BLOCKS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {category && <CheckField label="Ativa. Desativada, ela não aparece no cadastro de produtos." checked={draft.active} onChange={(active) => set({ active })} />}
    </RecordFormDialog>
  );
}
