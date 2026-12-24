import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { createCandidate, RECRUITMENT_LIMITS, recruitmentKeys, type CreateCandidateInput, type Selection } from '../api.ts';
import { Field } from '../../../components/Field.tsx';

const FORM_ID = 'recruitment-create-form';
type Key = 'name' | 'email' | 'location' | 'selection' | 'stability' | 'operations' | 'education' | 'preference' | 'summary' | 'text';
type Draft = Record<Key, string>;
const EMPTY: Draft = { name: '', email: '', location: '', selection: '', stability: '', operations: '0', education: '', preference: '', summary: '', text: '' };

/** O corpo do cadastro: texto vazio e critério "a confirmar" não vão (a API usa o padrão). */
export function createBody(draft: Draft): CreateCandidateInput {
  const text = (key: Exclude<Key, 'selection' | 'stability' | 'operations' | 'education'>) => (draft[key].trim() ? { [key]: draft[key] } : {});
  return {
    name: draft.name,
    ...text('email'),
    ...text('location'),
    ...text('preference'),
    ...text('summary'),
    ...text('text'),
    ...(draft.selection ? { selection: draft.selection } : {}),
    ...(draft.stability ? { stability: Number(draft.stability) as 0 | 1 } : {}),
    operations: Number(draft.operations) as 0 | 1 | 2 | 3,
    ...(draft.education ? { education: Number(draft.education) as 0 | 1 | 2 } : {}),
  };
}

/**
 * Cadastro manual de candidato (RF-60): entra na etapa "A revisar", sem e-mail de origem. Os critérios ausentes ficam a
 * confirmar e pesam zero na triagem (RN-54). `400` vai para o campo, com o foco no primeiro recusado.
 */
export function CreateCandidateDialog({ selections, onClose, onCreated }: { selections: readonly Selection[]; onClose: () => void; onCreated: (name: string) => void }) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const create = useMutation({
    mutationFn: () => createCandidate(createBody(draft)),
    onSuccess: (candidate) => {
      void queryClient.invalidateQueries({ queryKey: recruitmentKeys.all });
      onCreated(candidate.name);
    },
  });
  const errors = fieldErrors(create.error);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (create.error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [create.error]);

  const set = (key: Key) => (event: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: event.target.value }));
  const id = (key: Key) => `${idPrefix}-${key}`;
  const known: readonly string[] = ['name', 'email', 'location', 'selection', 'stability', 'operations', 'education', 'preference', 'summary', 'text'];
  const otherError = create.isError && !Object.keys(errors).some((key) => known.includes(key));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!create.isPending) create.mutate();
  }

  return (
    <Dialog
      title="Cadastrar candidato"
      subtitle="Entra na etapa A revisar. Nenhuma decisão é automática."
      onClose={onClose}
      className="rc-modal"
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form={FORM_ID} className="button primary" disabled={create.isPending}>
            {create.isPending ? 'Cadastrando…' : 'Cadastrar candidato'}
          </button>
        </>
      }
    >
      <form id={FORM_ID} ref={formRef} onSubmit={onSubmit} noValidate className="form-grid">
        <Field id={id('name')} label="Nome" error={errors.name} required>
          {(props) => <input {...props} value={draft.name} maxLength={RECRUITMENT_LIMITS.name} autoComplete="off" onChange={set('name')} />}
        </Field>
        <Field id={id('email')} label="E-mail (opcional)" error={errors.email}>
          {(props) => <input {...props} type="email" value={draft.email} maxLength={RECRUITMENT_LIMITS.email} autoComplete="off" onChange={set('email')} />}
        </Field>
        <Field id={id('location')} label="Bairro e cidade (opcional)" error={errors.location}>
          {(props) => <input {...props} value={draft.location} maxLength={RECRUITMENT_LIMITS.location} autoComplete="off" onChange={set('location')} />}
        </Field>
        <Field id={id('selection')} label="Seleção" error={errors.selection}>
          {(props) => (
            <select {...props} value={draft.selection} onChange={set('selection')}>
              <option value="">Sem seleção</option>
              {selections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id={id('stability')} label="Vínculo de 24 meses" error={errors.stability}>
          {(props) => (
            <select {...props} value={draft.stability} onChange={set('stability')}>
              <option value="">A confirmar</option>
              <option value="1">Ao menos um vínculo de 24 meses</option>
              <option value="0">Nenhum vínculo de 24 meses</option>
            </select>
          )}
        </Field>
        <Field id={id('operations')} label="Experiência operacional" error={errors.operations}>
          {(props) => (
            <select {...props} value={draft.operations} onChange={set('operations')}>
              <option value="0">Nível 0 de 3 · nenhuma informada</option>
              <option value="1">Nível 1 de 3</option>
              <option value="2">Nível 2 de 3</option>
              <option value="3">Nível 3 de 3 · experiência operacional direta</option>
            </select>
          )}
        </Field>
        <Field id={id('education')} label="Formação" error={errors.education}>
          {(props) => (
            <select {...props} value={draft.education} onChange={set('education')}>
              <option value="">A confirmar</option>
              <option value="2">Superior concluído</option>
              <option value="1">Superior cursando</option>
              <option value="0">Sem superior</option>
            </select>
          )}
        </Field>
        <Field id={id('preference')} label="Preferência de base (opcional)" error={errors.preference}>
          {(props) => <input {...props} value={draft.preference} maxLength={RECRUITMENT_LIMITS.preference} autoComplete="off" onChange={set('preference')} />}
        </Field>
        <Field id={id('summary')} label="Resumo da análise (opcional)" error={errors.summary} full>
          {(props) => <textarea {...props} value={draft.summary} maxLength={RECRUITMENT_LIMITS.summary} onChange={set('summary')} />}
        </Field>
        <Field id={id('text')} label="Texto do currículo (opcional)" error={errors.text} full>
          {(props) => <textarea {...props} value={draft.text} maxLength={RECRUITMENT_LIMITS.text} onChange={set('text')} />}
        </Field>
        {otherError && (
          <div className="full">
            <ErrorNotice error={create.error} />
          </div>
        )}
      </form>
    </Dialog>
  );
}
