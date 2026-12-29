import { useMutation } from '@tanstack/react-query';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Field } from '../../../components/Field.tsx';
import type { ProjectSummary } from '../api.ts';

export function StatusChip({ project }: { project: Pick<ProjectSummary, 'status' | 'archivedAt'> }) {
  if (project.archivedAt) return <span className="chip blue">Arquivado</span>;
  return project.status === 'draft' ? <span className="chip yellow">Rascunho</span> : <span className="chip green">Finalizado</span>;
}

/** Confirmação de uma ação; com `reason`, pede a justificativa. A janela só fecha quando a ação dá certo. */
export function ConfirmDialog({
  title,
  confirmLabel,
  danger = false,
  reason,
  action,
  onDone,
  onClose,
  children,
}: {
  title: string;
  confirmLabel: string;
  danger?: boolean;
  reason?: { label: string; hint: string; min: number; max: number };
  action: (reason: string) => Promise<unknown>;
  onDone: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const run = useMutation({ mutationFn: action, onSuccess: onDone });
  const short = reason !== undefined && text.trim().length < reason.min;
  const invalid = tried && short;
  useEffect(() => {
    if (invalid) document.getElementById(id)?.focus();
  }, [invalid, id]);
  const close = () => {
    if (!run.isPending) onClose();
  };
  return (
    <Dialog
      title={title}
      onClose={close}
      footer={
        <>
          <button type="button" className="button secondary" onClick={close}>
            Cancelar
          </button>
          <button
            type="button"
            className={`button ${danger ? 'danger' : 'primary'}`}
            disabled={run.isPending}
            onClick={() => {
              setTried(true);
              if (!short) run.mutate(text.trim());
            }}
          >
            {run.isPending ? 'Aguarde…' : confirmLabel}
          </button>
        </>
      }
    >
      <p>{children}</p>
      {reason && (
        <Field id={id} label={reason.label} hint={reason.hint} error={invalid ? `Explique em ao menos ${reason.min} caracteres.` : undefined} full required>
          {(props) => <textarea {...props} rows={3} maxLength={reason.max} value={text} onChange={(event) => setText(event.target.value)} />}
        </Field>
      )}
      {run.error && <ErrorNotice error={run.error} />}
    </Dialog>
  );
}
