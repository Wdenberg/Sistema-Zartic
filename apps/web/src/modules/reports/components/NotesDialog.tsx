import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { reportQuery, reportsKeys, saveNotes, type Report } from '../api.ts';
import { rebaseParts, reloadedMessage } from '../../../lib/rebase.ts';
import { EMPTY_NOTES, NOTES_PARTS, type NotesDraft } from '../draft.ts';
import { dayLabel } from '../labels.ts';
import { AreaField, TextField } from './form-fields.tsx';

/**
 * Revisão do relatório (RF-42): responsável técnico, quem revisou, escopo, resumo e conclusão, só deste cliente e
 * período exato. Mesmo tratamento de `409` e `400` da revisão técnica: "Recarregar" relê o relatório e reaplica o que
 * foi digitado sobre as notas atuais.
 */
export function NotesDialog({ report, onClose, onSaved }: { report: Report; onClose: () => void; onSaved: (message: string) => void }) {
  const queryClient = useQueryClient();
  const period = { from: report.from, to: report.to };
  const [base, setBase] = useState(() => ({ revision: report.notes?.revision, draft: { ...EMPTY_NOTES, ...report.notes?.notes } }));
  const [draft, setDraft] = useState<NotesDraft>(base.draft);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const latestDraft = useRef(draft);
  useLayoutEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  const save = useMutation({
    mutationFn: ({ revision, notes }: { revision: number | undefined; notes: NotesDraft }) =>
      saveNotes(report.customer.id, { startDate: report.from, endDate: report.to, ...(revision === undefined ? {} : { revision }), notes }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: reportsKeys.all });
      onSaved('Revisão do relatório salva para este cliente e período.');
    },
  });
  const errors = fieldErrors(save.error);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (save.error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [save.error]);

  const set = (patch: Partial<NotesDraft>) => setDraft((current) => ({ ...current, ...patch }));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!save.isPending) save.mutate({ revision: base.revision, notes: draft });
  }

  async function reload() {
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await queryClient.fetchQuery({ ...reportQuery(report.customer.id, period), staleTime: 0 });
      const current = { ...EMPTY_NOTES, ...fresh.notes?.notes };
      const result = rebaseParts(base.draft, latestDraft.current, current, NOTES_PARTS);
      save.reset();
      setDraft(result.draft);
      setBase({ revision: fresh.notes?.revision, draft: current });
      setNotice(reloadedMessage(result));
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  return (
    <Dialog
      title="Revisão do relatório"
      subtitle={report.customer.name}
      className="technical-modal"
      onClose={() => {
        if (!save.isPending) onClose();
      }}
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate>
        <div className="form-grid">
          <TextField label="Responsável técnico" value={draft.responsible} onChange={(responsible) => set({ responsible })} max={150} error={errors['notes.responsible']} />
          <TextField label="Revisão do relatório por" value={draft.reviewedBy} onChange={(reviewedBy) => set({ reviewedBy })} max={150} error={errors['notes.reviewedBy']} />
          <AreaField label="Escopo contratado / sistemas cobertos" value={draft.scope} onChange={(scope) => set({ scope })} max={2000} error={errors['notes.scope']} />
          <AreaField label="Resumo gerencial revisado (opcional)" value={draft.summary} onChange={(summary) => set({ summary })} max={3000} error={errors['notes.summary']} />
          <AreaField
            label="Conclusão técnica e recomendações"
            value={draft.conclusion}
            onChange={(conclusion) => set({ conclusion })}
            max={4000}
            error={errors['notes.conclusion']}
          />
        </div>
        <p className="data-note">
          Período: {dayLabel(report.from)} a {dayLabel(report.to)}. O texto se aplica somente a este cliente e intervalo. Em branco, o relatório
          usa o resumo e a conclusão automáticos.
        </p>
        {(errors.startDate || errors.endDate) && <p className="form-error">{errors.startDate ?? errors.endDate}</p>}
        {notice && !save.isError && (
          <div className="notice blue" role="status">
            <Icon name="info" size={16} />
            <span>{notice}</span>
          </div>
        )}
        {reloadError ? <ErrorNotice error={reloadError} /> : null}
        {save.isError && <MutationError error={save.error} onReload={() => void reload()} reloading={reloading} />}
        <div className="admin-form-actions">
          <button type="button" className="button secondary" disabled={save.isPending} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="button primary" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar revisão do relatório'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
