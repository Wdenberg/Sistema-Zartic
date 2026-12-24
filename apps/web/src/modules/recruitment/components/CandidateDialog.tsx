import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { reloadedMessage } from '../../../lib/rebase.ts';
import { safeExternalUrl } from '../../../lib/safe-url.ts';
import {
  BASES,
  CANDIDATE_STATUSES,
  candidateQuery,
  DECISION_STATUSES,
  RECRUITMENT_LIMITS,
  recruitmentKeys,
  updateCandidate,
  type Base,
  type TriageCandidate,
  type UpdateCandidateInput,
} from '../api.ts';
import { candidatePatch, draftFromCandidate, draftKeyOf, rebaseCandidate, type CandidateDraft, type DraftKey } from '../candidate-draft.ts';
import { educationLabel, interviewPoints, stabilityLabel } from '../labels.ts';
import { Field } from '../../../components/Field.tsx';

const FORM_ID = 'recruitment-candidate-form';

/**
 * Análise do candidato e revisão humana (RF-60, RN-51, RN-52). A janela lê o candidato atual da API (com a pontuação
 * e o grupo até a base escolhida). Sem `recruitment:edit`, tudo fica só para leitura.
 */
export function CandidateDialog({
  id,
  base,
  editable,
  onClose,
  onSaved,
}: {
  id: string;
  base: Base;
  editable: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const candidate = useQuery({ ...candidateQuery(id, base), refetchOnMount: 'always', refetchOnWindowFocus: false });
  if (!candidate.data) {
    return (
      <Dialog title="Análise do candidato" onClose={onClose}>
        {candidate.isError ? (
          <ErrorState error={candidate.error} onRetry={() => void candidate.refetch()} retrying={candidate.isFetching} />
        ) : (
          <LoadingState label="Carregando a análise…" />
        )}
      </Dialog>
    );
  }
  return <CandidateReview candidate={candidate.data} base={base} editable={editable} onClose={onClose} onSaved={onSaved} />;
}

function CandidateReview({
  candidate,
  base,
  editable,
  onClose,
  onSaved,
}: {
  candidate: TriageCandidate;
  base: Base;
  editable: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  // A versão de quando a janela abriu (ou do último "Recarregar"): a `revision` e o formulário partem dela.
  const [opened, setOpened] = useState(() => ({ candidate, draft: draftFromCandidate(candidate) }));
  const [draft, setDraft] = useState<CandidateDraft>(opened.draft);
  const [clientErrors, setClientErrors] = useState<Partial<Record<DraftKey | 'form', string>>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const latestDraft = useRef(draft);
  useLayoutEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  const save = useMutation({
    mutationFn: (body: UpdateCandidateInput) => updateCandidate(candidate.id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: recruitmentKeys.all });
      onSaved(`Revisão de ${candidate.name} salva.`);
    },
  });

  const apiErrors: Partial<Record<DraftKey | 'form', string>> = {};
  for (const [field, message] of Object.entries(fieldErrors(save.error))) {
    const key = draftKeyOf(field);
    if (key !== 'form' && !(key in apiErrors)) apiErrors[key] = message;
  }
  const errors = { ...apiErrors, ...clientErrors };
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (save.error || Object.keys(clientErrors).length) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [save.error, clientErrors]);

  const update = (patch: Partial<CandidateDraft>) => setDraft((current) => ({ ...current, ...patch }));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending || !editable) return;
    const result = candidatePatch(opened.draft, draft, opened.candidate.revision);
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
      const fresh = await queryClient.fetchQuery({ ...candidateQuery(candidate.id, base), staleTime: 0 });
      const result = rebaseCandidate(opened.draft, latestDraft.current, fresh);
      save.reset();
      setDraft(result.draft);
      setOpened({ candidate: fresh, draft: result.opened });
      setNotice(reloadedMessage(result));
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  const shown = opened.candidate;
  const decision = DECISION_STATUSES.includes(draft.reviewStatus);
  const fieldId = (key: string) => `${idPrefix}-${key}`;
  const showApiError = save.isError && Object.keys(apiErrors).length === 0;

  return (
    <Dialog
      title={shown.name}
      subtitle="Análise profissional · revisão humana"
      onClose={onClose}
      className="rc-modal"
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            {editable ? 'Cancelar' : 'Fechar'}
          </button>
          {editable && (
            <button type="submit" form={FORM_ID} className="button primary" disabled={save.isPending || reloading}>
              {save.isPending ? 'Salvando…' : 'Salvar revisão'}
            </button>
          )}
        </>
      }
    >
      <div className="rc-detail">
        <div className="rc-tags">
          <span>{shown.score}/100</span>
          <span>{stabilityLabel(shown.stability)}</span>
          <span>{educationLabel(shown.education)}</span>
          {shown.location && <span>{shown.location}</span>}
          {shown.preference && <span>Preferência: {shown.preference}</span>}
        </div>
        {shown.summary ? <p>{shown.summary}</p> : <p className="rc-muted">Sem resumo da análise.</p>}
        <h3>Pontos para validar na entrevista</h3>
        <ul>
          {interviewPoints(shown, base).map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <h3>Fontes ({shown.sources.length})</h3>
        {shown.sources.length === 0 && <p className="rc-muted">{shown.origin === 'manual' ? 'Cadastro manual, sem e-mail de origem.' : 'Nenhuma fonte registrada.'}</p>}
        {shown.sources.map((source, index) => {
          const href = safeExternalUrl(source.url);
          const label = `Abrir e-mail · ${source.subject || 'sem assunto'}`;
          return (
            <p key={`${source.url}-${index}`}>
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {label}
                </a>
              ) : (
                <span>{label} (link inválido)</span>
              )}
              <small>
                {source.received ? ` · ${source.received}` : ''}
                {source.files.length ? ` · ${source.files.join(', ')}` : ''}
              </small>
            </p>
          );
        })}
        <details>
          <summary>Texto extraído para conferência</summary>
          <pre>{shown.text || 'Nenhum texto disponível. Consulte a origem.'}</pre>
        </details>

        <form id={FORM_ID} ref={formRef} onSubmit={onSubmit} noValidate>
          <fieldset disabled={!editable}>
            <legend>Revisão humana</legend>
            <div className="rc-two">
              {BASES.map((b) => (
                <div key={b} className="rc-base-fields">
                  <Field id={fieldId(`distance${b}`)} label={`Distância até ${b} (km)`} error={errors[`distance${b}`]}>
                    {(props) => (
                      <input
                        {...props}
                        inputMode="decimal"
                        value={draft[`distance${b}`]}
                        onChange={(event) => update({ [`distance${b}`]: event.target.value })}
                        placeholder="Em branco = a medir"
                      />
                    )}
                  </Field>
                  <Field id={fieldId(`evidence${b}`)} label={`Fonte, trajeto e data · ${b}`} error={errors[`evidence${b}`]}>
                    {(props) => (
                      <input
                        {...props}
                        value={draft[`evidence${b}`]}
                        maxLength={RECRUITMENT_LIMITS.evidence}
                        onChange={(event) => update({ [`evidence${b}`]: event.target.value })}
                        placeholder="Link da rota + data da verificação"
                      />
                    )}
                  </Field>
                </div>
              ))}
            </div>
            <Field id={fieldId('reviewStatus')} label="Etapa da seleção" error={errors.reviewStatus}>
              {(props) => (
                <select {...props} value={draft.reviewStatus} onChange={(event) => update({ reviewStatus: event.target.value as CandidateDraft['reviewStatus'] })}>
                  {CANDIDATE_STATUSES.map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              id={fieldId('notes')}
              label={decision ? 'Observações / justificativa da decisão — obrigatória' : 'Observações / justificativa da decisão'}
              error={errors.notes}
              full
              required={decision}
            >
              {(props) => <textarea {...props} value={draft.notes} maxLength={RECRUITMENT_LIMITS.notes} onChange={(event) => update({ notes: event.target.value })} />}
            </Field>
          </fieldset>
          {!editable && <p className="rc-muted">Acesso de consulta: você vê a análise, mas não altera a revisão.</p>}
          {errors.form && (
            <p className="form-error" role="alert">
              {errors.form}
            </p>
          )}
          {notice && (
            <div className="notice blue" role="status">
              {notice}
            </div>
          )}
          {showApiError && <MutationError error={save.error} onReload={() => void reload()} reloading={reloading} />}
          {reloadError ? <ErrorNotice error={reloadError} /> : null}
        </form>

        <details>
          <summary>Histórico da avaliação</summary>
          {shown.history.length === 0 && <p className="rc-muted">Sem registros.</p>}
          {[...shown.history].reverse().map((entry, index) => (
            <p key={`${entry.at}-${index}`}>
              {formatDateTime(entry.at)} · {entry.actor} · {entry.action}
              {entry.status ? ` · ${entry.status}` : ''}
            </p>
          ))}
        </details>
      </div>
    </Dialog>
  );
}
