import { useId } from 'react';
import { Field } from '../../../components/Field.tsx';
import { RecordFormDialog, useRecordForm } from '../../catalog/components/RecordForm.tsx';
import { createProject, getProject, projectsKeys, type Project } from '../api.ts';
import { draftOf, EMPTY_TEXTS, textErrors, textsBody, type ProjectTexts } from '../draft.ts';
import { CustomerLink } from './CustomerFields.tsx';

/** RF-121: o projeto nasce em rascunho, com o número do ano. O resto dos dados fica na tela do projeto. */
export function NewProjectDialog({ canLinkCustomer, onClose, onCreated }: { canLinkCustomer: boolean; onClose: () => void; onCreated: (project: Project) => void }) {
  const id = useId();
  const { draft, set, errors, state } = useRecordForm<Project, ProjectTexts>({
    record: null,
    empty: EMPTY_TEXTS,
    draftOf,
    parts: [],
    invalidate: projectsKeys.lists,
    check: textErrors,
    save: (texts) => createProject(textsBody(texts)),
    reload: getProject,
    onSaved: onCreated,
  });
  const text = (key: 'name' | 'customerName', path: string, label: string) => (
    <Field id={`${id}-${key}`} label={label} error={errors[path]} full required>
      {(props) => <input {...props} maxLength={180} autoComplete="off" value={draft[key]} onChange={(event) => set({ [key]: event.target.value })} />}
    </Field>
  );
  return (
    <RecordFormDialog form={state} title="Iniciar projeto" subtitle="O número é dado ao criar. Os itens vêm depois." submitLabel="Criar projeto" onClose={onClose}>
      <div className="form-grid">
        {text('name', 'name', 'Nome do projeto')}
        {canLinkCustomer && (
          <div className="field full">
            <CustomerLink customerId={draft.customerId} onChange={set} />
          </div>
        )}
        {text('customerName', 'customer.name', 'Nome do cliente')}
      </div>
      {errors['customer.email'] && <p className="form-error">O e-mail do cadastro do cliente não é válido. Desvincule e digite o nome.</p>}
    </RecordFormDialog>
  );
}
