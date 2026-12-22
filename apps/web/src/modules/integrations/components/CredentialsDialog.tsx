import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { integrationsKeys, saveAuvoCredentials, type AuvoCredentials, type AuvoStatus } from '../api.ts';

type Field = keyof AuvoCredentials;

/** Limite da API para cada campo (RF-30). */
const MAX_LENGTH = 2000;

const EMPTY: AuvoCredentials = { apiKey: '', apiToken: '' };
const FORM_ID = 'auvo-credentials-form';

/**
 * Conectar o Auvo (RF-30): a API testa o login e uma consulta de clientes antes de gravar, cifrada, a API Key e o
 * API Token. As credenciais nunca voltam ao navegador (RN-28), então a janela sempre abre vazia, e os campos são limpos
 * a cada envio, com sucesso ou falha. O que foi digitado não vira `variables` da mutação, que o React Query guarda no
 * cache enquanto a janela está aberta: vai por uma referência que o envio lê e zera. E a mutação sai do cache ao fechar
 * a janela (`gcTime: 0`). `400` vira a mensagem no campo; o teste recusado (`502`) fica no aviso.
 */
export function CredentialsDialog({ replacing, onClose, onSaved }: { replacing: boolean; onClose: () => void; onSaved: (status: AuvoStatus) => void }) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [values, setValues] = useState(EMPTY);
  const pending = useRef<AuvoCredentials | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const body = pending.current ?? EMPTY;
      pending.current = null;
      return saveAuvoCredentials(body);
    },
    // Sem rede, o React Query pausaria o envio com a credencial guardada e o mandaria sozinho quando a rede voltasse,
    // mesmo com a janela fechada. Assim ele sai na hora e, sem rede, volta o erro de conexão.
    networkMode: 'always',
    gcTime: 0,
    onSuccess: (status) => {
      queryClient.setQueryData(integrationsKeys.auvo, status);
      onSaved(status);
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
    pending.current = { apiKey: values.apiKey, apiToken: values.apiToken };
    setValues(EMPTY);
    save.mutate();
  }

  const field = (key: Field, label: string, placeholder: string, hint?: string) => {
    const id = `${idPrefix}-${key}`;
    const error = errors[key];
    const described = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
    return (
      <div className="field full">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          name={key}
          type="password"
          value={values[key]}
          onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
          maxLength={MAX_LENGTH}
          autoComplete="new-password"
          spellCheck={false}
          placeholder={placeholder}
          disabled={save.isPending}
          aria-required
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
        />
        {hint && <small id={`${id}-hint`}>{hint}</small>}
        {error && (
          <p className="form-error" id={`${id}-error`}>
            {error}
          </p>
        )}
      </div>
    );
  };

  return (
    <Dialog
      title="Conectar sua conta Auvo"
      subtitle="Copie as credenciais em Menu > Integração dentro do Auvo."
      // Enquanto o teste corre, a janela fica: o resultado chega aqui.
      onClose={() => {
        if (!save.isPending) onClose();
      }}
      footer={
        <>
          <button type="button" className="button secondary" disabled={save.isPending} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form={FORM_ID} className="button primary" disabled={save.isPending}>
            <Icon name="shield" size={15} /> {save.isPending ? 'Testando a conexão…' : 'Testar e salvar conexão'}
          </button>
        </>
      }
    >
      <form id={FORM_ID} ref={formRef} onSubmit={onSubmit} noValidate autoComplete="off">
        <div className="form-grid">
          {field('apiKey', 'API Key / APP KEY', 'Cole a API Key da sua conta Auvo')}
          {field('apiToken', 'API Token', 'Cole o API Token da sua conta Auvo', 'Use o API Token do menu Integração, e não o JWT temporário de 30 minutos.')}
        </div>
        {errors[''] && <p className="form-error">{errors['']}</p>}
        <div className="notice blue">
          <Icon name="lock" size={16} />
          <span>
            {replacing ? 'A conexão nova substitui a atual só se passar no teste. ' : ''}O servidor testa o login e a consulta de clientes antes de
            salvar as credenciais, criptografadas. Elas não são exibidas de novo nem guardadas neste navegador, e os campos são limpos a cada
            tentativa. Nenhum dado é alterado no Auvo.
          </span>
        </div>
        {save.isPending && (
          <p className="state-loading" role="status">
            Testando a conexão com o Auvo. Pode levar alguns segundos.
          </p>
        )}
        {save.isError && <ErrorNotice error={save.error} />}
      </form>
    </Dialog>
  );
}
