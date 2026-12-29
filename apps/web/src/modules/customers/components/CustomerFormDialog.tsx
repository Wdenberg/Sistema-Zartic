import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { createCustomer, customersKeys, type Customer, type NewCustomer } from '../api.ts';

type Field = 'name' | 'document' | 'address' | 'city' | 'contact' | 'email' | 'phone';

/** Campos do cadastro, na ordem da tela, com os limites da API (`docs/spec/clientes.md`, "Campos e limites"). */
const FIELDS: readonly { key: Field; label: string; max: number; full?: boolean; optional?: boolean }[] = [
  { key: 'name', label: 'Nome do cliente', max: 250, full: true },
  { key: 'document', label: 'CNPJ / documento', max: 30, optional: true },
  { key: 'city', label: 'Cidade', max: 250, optional: true },
  { key: 'address', label: 'Endereço', max: 250, full: true, optional: true },
  { key: 'contact', label: 'Contato responsável', max: 250, optional: true },
  { key: 'email', label: 'E-mail', max: 250, optional: true },
  { key: 'phone', label: 'Telefone', max: 250, optional: true },
];

const EMPTY: Record<Field, string> = { name: '', document: '', address: '', city: '', contact: '', email: '', phone: '' };

const FORM_ID = 'customer-form';

/**
 * Cadastro manual (RF-21): `source = manual`, ativo. A API valida: `400` vira a mensagem em cada campo, com o foco no
 * primeiro recusado. Campo vazio não vai (a API grava "sem valor" do mesmo jeito). Dois cadastros iguais são dois
 * clientes: o botão fica desabilitado enquanto envia, para um clique duplo não criar o segundo.
 */
export function CustomerFormDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (customer: Customer) => void }) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [values, setValues] = useState(EMPTY);
  const save = useMutation({
    mutationFn: (input: NewCustomer) => createCustomer(input),
    onSuccess: (customer) => {
      void queryClient.invalidateQueries({ queryKey: customersKeys.all });
      onSaved(customer);
    },
  });
  const errors = fieldErrors(save.error);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (save.error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [save.error]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const input: NewCustomer = { name: values.name };
    for (const { key } of FIELDS) {
      if (key !== 'name' && values[key].trim()) input[key] = values[key];
    }
    save.mutate(input);
  }

  return (
    <Dialog
      title="Cadastrar cliente"
      subtitle="O cadastro não cria acesso para o cliente."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form={FORM_ID} className="button primary" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Cadastrar cliente'}
          </button>
        </>
      }
    >
      <form id={FORM_ID} ref={formRef} onSubmit={onSubmit} noValidate>
        <div className="form-grid">
          {FIELDS.map(({ key, label, max, full, optional }) => {
            const id = `${idPrefix}-${key}`;
            const error = errors[key];
            return (
              <div key={key} className={`field${full ? ' full' : ''}`}>
                <label htmlFor={id}>
                  {label}
                  {optional && <span> (opcional)</span>}
                </label>
                <input
                  id={id}
                  name={key}
                  value={values[key]}
                  onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                  maxLength={max}
                  autoComplete="off"
                  // O formulário não usa a validação do navegador (noValidate): quem diz o que falta é a API (400 no campo).
                  type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
                  aria-required={optional ? undefined : true}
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
          })}
        </div>
        <div className="notice blue">
          <Icon name="info" size={15} />
          <span>Para clientes que já estão no Auvo, prefira a importação: ela preserva o vínculo pelo ID do Auvo.</span>
        </div>
        {save.isError && <ErrorNotice error={save.error} />}
      </form>
    </Dialog>
  );
}
