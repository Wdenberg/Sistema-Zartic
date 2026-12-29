import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { createProcess, PEOPLE_SECTOR, PROCESS_LIMITS, processesKeys, type Process, type ProcessTemplate } from '../api.ts';

const FORM_ID = 'process-create-form';

/**
 * Iniciar processo a partir do modelo (RF-50): nome (obrigatório) e referência (opcional). `400` vira a mensagem no
 * campo, com o foco no primeiro recusado. O botão fica desabilitado enquanto envia: um clique duplo criaria dois.
 */
export function CreateProcessDialog({
  template,
  onClose,
  onCreated,
}: {
  template: ProcessTemplate;
  onClose: () => void;
  onCreated: (process: Process) => void;
}) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState('');
  const create = useMutation({
    mutationFn: () => createProcess({ templateId: template.id, title, ...(reference.trim() ? { reference } : {}) }),
    onSuccess: (process) => {
      queryClient.setQueryData(processesKeys.detail(process.id), process);
      void queryClient.invalidateQueries({ queryKey: processesKeys.all, predicate: (query) => query.queryKey[1] !== 'detail' });
      onCreated(process);
    },
  });
  const errors = fieldErrors(create.error);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (create.error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [create.error]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!create.isPending) create.mutate();
  }

  const field = (key: 'title' | 'reference', label: string, value: string, set: (v: string) => void, max: number, placeholder: string) => {
    const id = `${idPrefix}-${key}`;
    const error = errors[key];
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          value={value}
          onChange={(event) => set(event.target.value)}
          maxLength={max}
          placeholder={placeholder}
          autoComplete="off"
          aria-required={key === 'title' ? true : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        {error && (
          <p className="form-error" id={`${id}-error`}>
            {error}
          </p>
        )}
      </div>
    );
  };

  const otherErrors = create.isError && !errors.title && !errors.reference;
  return (
    <Dialog
      title="Iniciar processo"
      subtitle={template.name}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form={FORM_ID} className="button primary" disabled={create.isPending}>
            {create.isPending ? 'Criando…' : 'Criar processo'}
          </button>
        </>
      }
    >
      <form id={FORM_ID} ref={formRef} onSubmit={onSubmit} noValidate>
        {field('title', 'Nome do processo', title, setTitle, PROCESS_LIMITS.title, 'Ex.: Instalação de CFTV — Condomínio…')}
        {field('reference', 'Cliente, colaborador ou referência (opcional)', reference, setReference, PROCESS_LIMITS.reference, 'Identificação para localizar depois')}
        <div className="notice blue">
          <Icon name="info" size={15} />
          <span>{template.steps.length} etapas serão criadas sem responsável e sem prazo. Você define os dois durante o uso.</span>
        </div>
        {template.sector === PEOPLE_SECTOR && <p className="p-muted">Este processo e seus documentos ficam restritos a quem tem acesso a Processos de DP.</p>}
        {otherErrors && <ErrorNotice error={create.error} />}
      </form>
    </Dialog>
  );
}
