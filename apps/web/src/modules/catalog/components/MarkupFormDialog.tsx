import { useId } from 'react';
import { Field } from '../../../components/Field.tsx';
import { formatMarkup, MARKUP_ERROR, parseMarkup } from '../../../lib/markup.ts';
import { createMarkupGroup, listMarkupGroups, updateMarkupGroup, type MarkupGroup } from '../api.ts';
import { RecordFormDialog, useRecordForm } from './RecordForm.tsx';

const draftOf = (group: MarkupGroup) => ({ name: group.name, markupMillis: formatMarkup(group.markupMillis) });
const EMPTY = { name: '', markupMillis: '' };

async function current(id: string): Promise<MarkupGroup> {
  const found = (await listMarkupGroups()).find((group) => group.id === id);
  if (!found) throw new Error('Markup ausente na lista.');
  return found;
}

/** RF-112. O valor é digitado como número (`1,6`) e vai em milésimos. */
export function MarkupFormDialog({ group, onClose, onSaved }: { group: MarkupGroup | null; onClose: () => void; onSaved: (group: MarkupGroup) => void }) {
  const id = useId();
  const form = useRecordForm({
    record: group,
    empty: EMPTY,
    draftOf,
    parts: [['name', 'Nome'], ['markupMillis', 'Markup']],
    check: (draft): Record<string, string> => (parseMarkup(draft.markupMillis) === null ? { markupMillis: MARKUP_ERROR } : {}),
    save: (draft, opened) => {
      const body = { name: draft.name, markupMillis: parseMarkup(draft.markupMillis)! };
      return opened ? updateMarkupGroup(opened.id, { ...body, revision: opened.revision }) : createMarkupGroup(body);
    },
    reload: current,
    onSaved,
  });
  const { draft, set, errors } = form;
  return (
    <RecordFormDialog
      form={form.state}
      title={group ? 'Editar markup' : 'Novo markup'}
      {...(group ? { subtitle: 'O valor novo vale para os próximos itens. Os projetos existentes não mudam.' } : {})}
      submitLabel="Salvar markup"
      onClose={onClose}
    >
      <div className="form-grid">
        <Field id={`${id}-name`} label="Nome do grupo" error={errors.name} hint="Por exemplo: Geral, HDs, Cabos." required>
          {(props) => <input {...props} maxLength={80} autoComplete="off" value={draft.name} onChange={(event) => set({ name: event.target.value })} />}
        </Field>
        <Field id={`${id}-markup`} label="Markup" error={errors.markupMillis} hint="Multiplica o preço do fornecedor. Com 1,6, R$ 100,00 vira R$ 160,00." required>
          {(props) => <input {...props} inputMode="decimal" maxLength={6} autoComplete="off" value={draft.markupMillis} onChange={(event) => set({ markupMillis: event.target.value })} />}
        </Field>
      </div>
    </RecordFormDialog>
  );
}
