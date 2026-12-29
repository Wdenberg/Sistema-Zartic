import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { reloadedMessage } from '../../../lib/rebase.ts';
import {
  assigneesQuery,
  PROCESS_LIMITS,
  processesKeys,
  processQuery,
  STEP_STATUSES,
  updateStep,
  type Process,
  type ProcessStep,
  type UpdateStepInput,
} from '../api.ts';
import { assigneeLabel } from '../status.ts';
import { draftFromStep, rebaseStep, reasonsRequired, stepPatch, type StepDraft } from '../step-draft.ts';
import { StepFiles } from './StepFiles.tsx';

type FieldKey = keyof StepDraft;

/**
 * Formulário de uma etapa (RF-51): responsável, status, prazo (hora de Recife), horas, justificativa e registro da
 * execução, e os anexos (RF-52), que são gravados na hora e não mudam a `revision`.
 * - O `PATCH` leva só o que mudou e a `revision` lida ao abrir. `409`: "Recarregar" relê o processo e reaplica o
 *   rascunho sobre a etapa atual (`rebaseStep`), sem perder o que foi digitado. `400`: a mensagem em cada campo.
 * - Concluir sem anexo → `422` (RN-41), com a mensagem da API.
 * - Sem permissão de alterar o setor (RN-47), os campos ficam só para leitura e os anexos só para baixar.
 */
export function StepDialog({
  process,
  step,
  editable,
  onClose,
  onSaved,
}: {
  process: Process;
  /** A etapa no processo mais recente; o formulário parte da que estava gravada ao abrir. */
  step: ProcessStep;
  editable: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  // A lista de responsáveis é relida ao abrir: alguém suspenso em outra aba sai das opções (RN-48).
  const assignees = useQuery({ ...assigneesQuery(), refetchOnMount: 'always' });
  const [base, setBase] = useState(() => ({ revision: process.revision, step, opened: draftFromStep(step) }));
  const [draft, setDraft] = useState<StepDraft>(base.opened);
  const [clientErrors, setClientErrors] = useState<Partial<Record<FieldKey | 'form', string>>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  // O rascunho da última renderização: o `reload()` o lê depois do `await` (a pessoa pode continuar digitando).
  const latestDraft = useRef(draft);
  useLayoutEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  const save = useMutation({
    mutationFn: (body: UpdateStepInput) => updateStep(process.id, step.id, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(processesKeys.detail(process.id), updated);
      void queryClient.invalidateQueries({ queryKey: processesKeys.all, predicate: (query) => query.queryKey[1] !== 'detail' });
      onSaved(`Etapa "${step.title}" salva.`);
    },
  });

  const errors: Partial<Record<FieldKey | 'form', string>> = { ...fieldErrors(save.error), ...clientErrors };
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (save.error || Object.keys(clientErrors).length) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [save.error, clientErrors]);

  const update = (patch: Partial<StepDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const reasons = reasonsRequired(base.step, base.opened, draft);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending || !editable) return;
    const result = stepPatch(base.step, base.opened, draft, base.revision);
    if (result.errors) {
      save.reset();
      setClientErrors(result.errors);
      return;
    }
    setClientErrors({});
    setNotice(null);
    save.mutate(result.body);
  }

  async function reload() {
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await queryClient.fetchQuery({ ...processQuery(process.id), staleTime: 0 });
      const current = fresh.steps.find((s) => s.id === step.id);
      if (!current) throw new Error('A etapa não existe mais neste processo.');
      const result = rebaseStep(base.opened, latestDraft.current, current);
      save.reset();
      setDraft(result.draft);
      setBase({ revision: fresh.revision, step: current, opened: result.opened });
      setNotice(reloadedMessage(result));
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  // Responsável gravado que saiu da lista (suspenso, removido): continua como opção, marcado, para a pessoa ver.
  const listed = assignees.data ?? [];
  const missing = draft.assignee !== '' && !listed.some((a) => a.id === draft.assignee);
  const missingLabel = assigneeLabel(draft.assignee, draft.assignee === base.step.assignee ? base.step.assigneeName : null, assignees.data);

  const control = (key: FieldKey, label: ReactNode, input: (props: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode, hint?: ReactNode, full = false) => {
    const id = `${idPrefix}-${key}`;
    const error = errors[key];
    return (
      <div className={`field${full ? ' full' : ''}`}>
        <label htmlFor={id}>{label}</label>
        {input({ id, ...(error ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {}) })}
        {hint}
        {error && (
          <p className="form-error" id={`${id}-error`}>
            {error}
          </p>
        )}
      </div>
    );
  };

  const formId = `${idPrefix}-form`;
  return (
    <Dialog
      title={step.title}
      subtitle={process.title}
      onClose={onClose}
      className="p-step-modal"
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            {editable ? 'Cancelar' : 'Fechar'}
          </button>
          {editable && (
            <button type="submit" form={formId} className="button primary" disabled={save.isPending || reloading}>
              {save.isPending ? 'Salvando…' : 'Salvar etapa'}
            </button>
          )}
        </>
      }
    >
      <form id={formId} ref={formRef} onSubmit={onSubmit} noValidate>
        {!editable && <p className="p-muted">Acesso de consulta: você vê a etapa e baixa os documentos, mas não altera.</p>}
        <div className="form-grid">
          {control('assignee', 'Responsável', (props) => (
            <select {...props} value={draft.assignee} disabled={!editable} onChange={(event) => update({ assignee: event.target.value })}>
              <option value="">A definir</option>
              {missing && <option value={draft.assignee}>{`${missingLabel} (sem acesso)`}</option>}
              {listed.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          ), missing && assignees.data && editable ? (
            <small className="p-field-hint">O responsável foi removido ou suspenso. Selecione um usuário ativo ou deixe A definir.</small>
          ) : undefined)}
          {control('status', 'Status', (props) => (
            <select {...props} value={draft.status} disabled={!editable} onChange={(event) => update({ status: event.target.value as StepDraft['status'] })}>
              {STEP_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          ))}
          {control('due', 'Prazo (horário de Recife)', (props) => (
            <input {...props} type="datetime-local" value={draft.due} disabled={!editable} onChange={(event) => update({ due: event.target.value })} />
          ))}
          {control('hours', 'Horas realizadas acumuladas', (props) => (
            <input
              {...props}
              type="number"
              inputMode="decimal"
              min={0}
              max={PROCESS_LIMITS.maxHours}
              step={0.25}
              value={draft.hours}
              disabled={!editable}
              onChange={(event) => update({ hours: event.target.value })}
            />
          ))}
        </div>
        <p className="p-muted">
          <b>Sugestão:</b> {step.guidance}
          <br />
          <b>Dependência:</b> {step.dependency}
          {base.step.originalDue && (
            <>
              <br />
              <b>Prazo original preservado:</b> {formatDateTime(base.step.originalDue)}
            </>
          )}
          {base.step.reason && (
            <>
              <br />
              <b>Última justificativa:</b> {base.step.reason}
            </>
          )}
        </p>
        {editable &&
          control(
            'reason',
            reasons.length ? `Motivo (${reasons.join(', ')}) — obrigatório` : 'Motivo do bloqueio, alteração de prazo ou reabertura',
            (props) => (
              <textarea
                {...props}
                value={draft.reason}
                maxLength={PROCESS_LIMITS.reason}
                aria-required={reasons.length ? true : undefined}
                onChange={(event) => update({ reason: event.target.value })}
              />
            ),
            undefined,
            true,
          )}
        {control(
          'notes',
          'Registro da execução / observações',
          (props) => <textarea {...props} value={draft.notes} maxLength={PROCESS_LIMITS.notes} disabled={!editable} onChange={(event) => update({ notes: event.target.value })} />,
          undefined,
          true,
        )}
        <StepFiles process={process} step={step} editable={editable} />
        {notice && (
          <div className="notice blue" role="status">
            <Icon name="info" size={15} />
            <span>{notice}</span>
          </div>
        )}
        {errors.form && (
          <p className="form-error" role="alert">
            {errors.form}
          </p>
        )}
        {reloadError ? <ErrorNotice error={reloadError} /> : null}
        {save.isError && !Object.keys(fieldErrors(save.error)).length && <MutationError error={save.error} onReload={() => void reload()} reloading={reloading} />}
      </form>
    </Dialog>
  );
}
