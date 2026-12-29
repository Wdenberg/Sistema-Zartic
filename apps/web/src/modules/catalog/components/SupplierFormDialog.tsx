import { useId } from 'react';
import { Field } from '../../../components/Field.tsx';
import { createSupplier, listSuppliers, updateSupplier, type Supplier } from '../api.ts';
import { formatCnpj } from '../catalog.ts';
import { CheckField } from './parts.tsx';
import { RecordFormDialog, useRecordForm } from './RecordForm.tsx';

const draftOf = (s: Supplier) => ({ name: s.name, document: s.document ? formatCnpj(s.document) : '', active: s.active });
const EMPTY = { name: '', document: '', active: true };

/** Não há rota de um fornecedor só: relê a lista. */
async function current(id: string): Promise<Supplier> {
  const found = (await listSuppliers()).find((supplier) => supplier.id === id);
  if (!found) throw new Error('Fornecedor ausente na lista.');
  return found;
}

/** RF-101. A API confere os dígitos do CNPJ e a repetição dele. */
export function SupplierFormDialog({ supplier, onDelete, onClose, onSaved }: { supplier: Supplier | null; onDelete: () => void; onClose: () => void; onSaved: (supplier: Supplier) => void }) {
  const id = useId();
  const form = useRecordForm({
    record: supplier,
    empty: EMPTY,
    draftOf,
    parts: [['name', 'Nome'], ['document', 'CNPJ'], ['active', 'Situação']],
    save: (draft, opened) => (opened ? updateSupplier(opened.id, { ...draft, revision: opened.revision }) : createSupplier(draft)),
    reload: current,
    onSaved,
  });
  const { draft, set, errors } = form;
  return (
    <RecordFormDialog form={form.state} title={supplier ? 'Editar fornecedor' : 'Novo fornecedor'} subtitle={supplier ? `Código ${supplier.code}` : 'O código é gerado ao salvar, em sequência no ano.'} submitLabel="Salvar fornecedor" onClose={onClose}>
      <div className="form-grid">
        <Field id={`${id}-name`} label="Nome do fornecedor" error={errors.name} full required>
          {(props) => <input {...props} maxLength={180} autoComplete="off" value={draft.name} onChange={(event) => set({ name: event.target.value })} />}
        </Field>
        <Field id={`${id}-document`} label="CNPJ (opcional)" error={errors.document}>
          {(props) => <input {...props} maxLength={20} autoComplete="off" value={draft.document} onChange={(event) => set({ document: event.target.value })} />}
        </Field>
      </div>
      {supplier && (
        <>
          <CheckField label="Ativo. Desativado, ele não aparece em projetos novos." checked={draft.active} onChange={(active) => set({ active })} />
          <p className="catalog-delete">
            Cadastrou por engano?{' '}
            <button type="button" className="link-button" onClick={onDelete}>
              Excluir fornecedor
            </button>
          </p>
        </>
      )}
    </RecordFormDialog>
  );
}
