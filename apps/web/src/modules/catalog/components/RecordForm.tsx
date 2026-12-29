import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { rebaseParts, reloadedMessage } from '../../../lib/rebase.ts';
import { catalogKeys } from '../api.ts';

type Saved = { id: string; revision: number };

export type RecordFormOptions<R extends Saved, D extends object> = {
  /** `null` cadastra. */
  record: R | null;
  empty: D;
  draftOf: (record: R) => D;
  /** Partes do rascunho, com o rótulo da tela, para o aviso do `409`. */
  parts: readonly (readonly [keyof D, string])[];
  /** O que a tela confere antes de enviar, por campo. O resto é da API. */
  check?: (draft: D) => Record<string, string>;
  /** `current` é a versão lida (`null` no cadastro): a `revision` dela vai no `PATCH`. */
  save: (draft: D, current: Saved | null) => Promise<R>;
  /** Relê o registro depois do `409`. */
  reload: (id: string) => Promise<R>;
  onSaved: (record: R) => void;
  /** O que reler depois de gravar; por padrão, o Catálogo inteiro. */
  invalidate?: QueryKey;
};

/** O que a janela precisa do formulário, sem os tipos do registro. */
type FormState = {
  submit: () => void;
  dirty: boolean;
  notice: string | null;
  /** Muda a cada recusa: a janela leva o foco ao primeiro campo com erro. */
  refused: Record<string, string>;
  saving: boolean;
  saveError: Error | null;
  reloading: boolean;
  reloadError: Error | null;
  onReload: (() => void) | null;
};

/**
 * O que os formulários do Catálogo e o de novo projeto têm em comum: rascunho, erros por campo (com foco no primeiro), `409` que
 * preserva o digitado e reaplica sobre a versão atual (ADR-013 §2.5), e a confirmação antes de descartar.
 */
export function useRecordForm<R extends Saved, D extends object>({ record, empty, draftOf, parts, check, save: send, reload: fetchCurrent, onSaved, invalidate = catalogKeys.all }: RecordFormOptions<R, D>) {
  const queryClient = useQueryClient();
  const [opened, setOpened] = useState(() => ({ record, draft: record ? draftOf(record) : empty }));
  const [draft, setDraft] = useState<D>(opened.draft);
  const [refused, setRefused] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  // A pessoa pode continuar digitando enquanto a releitura corre: o rascunho é o do último desenho.
  const latest = useRef(draft);
  useLayoutEffect(() => {
    latest.current = draft;
  }, [draft]);

  const save = useMutation({
    mutationFn: (input: D) => send(input, opened.record),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: invalidate });
      onSaved(saved);
    },
  });
  const reload = useMutation({
    mutationFn: fetchCurrent,
    onSuccess: (fresh) => {
      const result = rebaseParts(opened.draft, latest.current, draftOf(fresh), parts);
      save.reset();
      setDraft(result.draft);
      setOpened({ record: fresh, draft: draftOf(fresh) });
      setNotice(reloadedMessage(result));
      void queryClient.invalidateQueries({ queryKey: invalidate });
    },
  });

  function submit() {
    if (save.isPending || reload.isPending) return;
    setNotice(null);
    save.reset();
    const found = check?.(draft) ?? {};
    setRefused(found);
    if (Object.keys(found).length === 0) save.mutate(draft);
  }

  const current = opened.record;
  const state: FormState = {
    submit,
    dirty: JSON.stringify(draft) !== JSON.stringify(opened.draft),
    notice,
    refused,
    saving: save.isPending,
    saveError: save.error,
    reloading: reload.isPending,
    reloadError: reload.error,
    onReload: current ? () => reload.mutate(current.id) : null,
  };
  return {
    draft,
    set: (patch: Partial<D>) => setDraft((current) => ({ ...current, ...patch })),
    errors: { ...fieldErrors(save.error), ...refused } as Record<string, string | undefined>,
    state,
  };
}

/** A janela do formulário. Fechar com algo digitado pede confirmação: um clique fora não pode custar o cadastro. */
export function RecordFormDialog({
  form,
  title,
  subtitle,
  submitLabel,
  onClose,
  children,
}: {
  form: FormState;
  title: string;
  subtitle?: string;
  submitLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const formId = useId();
  const [discarding, setDiscarding] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const { saveError, refused } = form;
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [saveError, refused]);

  function close() {
    if (form.saving) return;
    if (form.dirty) setDiscarding(true);
    else onClose();
  }

  return (
    <Dialog
      title={title}
      subtitle={subtitle}
      onClose={close}
      footer={
        discarding ? (
          <>
            <span role="alert" className="article-discard">
              Descartar o que você digitou?
            </span>
            <button type="button" className="button secondary" autoFocus onClick={() => setDiscarding(false)}>
              Continuar editando
            </button>
            <button type="button" className="button danger" onClick={onClose}>
              Descartar
            </button>
          </>
        ) : (
          <>
            <button type="button" className="button secondary" onClick={close}>
              Cancelar
            </button>
            <button type="submit" form={formId} className="button primary" disabled={form.saving || form.reloading}>
              {form.saving ? 'Salvando…' : submitLabel}
            </button>
          </>
        )
      }
    >
      <form
        id={formId}
        ref={formRef}
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setDiscarding(false);
          form.submit();
        }}
      >
        {children}
        {form.notice && (
          <div className="notice blue" role="status">
            {form.notice}
          </div>
        )}
        {saveError && <MutationError error={saveError} {...(form.onReload ? { onReload: form.onReload } : {})} reloading={form.reloading} />}
        {form.reloadError && <ErrorNotice error={form.reloadError} />}
      </form>
    </Dialog>
  );
}
