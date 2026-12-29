import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { rebaseParts, reloadedMessage } from '../../../lib/rebase.ts';
import {
  ASSESSMENT_STATUSES,
  assessmentQuery,
  RECRUITMENT_LIMITS,
  recruitmentKeys,
  reviewAssessment,
  type Assessment,
  type AssessmentStatus,
} from '../api.ts';
import { Field } from '../../../components/Field.tsx';

const FORM_ID = 'recruitment-assessment-form';
/** A mensagem da API (RN-52), conferida antes do envio. */
export const REVIEW_NOTES_MESSAGE = 'Registre as evidências e a avaliação das respostas abertas.';

type ReviewDraft = { reviewStatus: AssessmentStatus; notes: string };
const PARTS: readonly (readonly [keyof ReviewDraft, string])[] = [
  ['reviewStatus', 'Revisão'],
  ['notes', 'Evidências e próximos passos'],
];
const draftOf = (a: Assessment): ReviewDraft => ({ reviewStatus: a.reviewStatus, notes: a.notes });

/**
 * Resultado de um questionário (RF-60): nota, competências, respostas abertas para a revisão humana e a conferência de
 * cada questão. A revisão vai com a `revision` lida ao abrir; o `409` recarrega sem perder o texto.
 */
export function AssessmentDialog({ id, editable, onClose, onSaved }: { id: string; editable: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const assessment = useQuery({ ...assessmentQuery(id), refetchOnMount: 'always', refetchOnWindowFocus: false });
  if (!assessment.data) {
    return (
      <Dialog title="Resultado do questionário" onClose={onClose}>
        {assessment.isError ? (
          <ErrorState error={assessment.error} onRetry={() => void assessment.refetch()} retrying={assessment.isFetching} />
        ) : (
          <LoadingState label="Carregando o resultado…" />
        )}
      </Dialog>
    );
  }
  return <AssessmentReview assessment={assessment.data} editable={editable} onClose={onClose} onSaved={onSaved} />;
}

function AssessmentReview({ assessment, editable, onClose, onSaved }: { assessment: Assessment; editable: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [opened, setOpened] = useState(() => ({ assessment, draft: draftOf(assessment) }));
  const [draft, setDraft] = useState<ReviewDraft>(opened.draft);
  const [clientError, setClientError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const latestDraft = useRef(draft);
  useLayoutEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  const save = useMutation({
    mutationFn: (body: ReviewDraft & { revision: number }) => reviewAssessment(assessment.id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: recruitmentKeys.all });
      onSaved(`Revisão do resultado de ${assessment.name} salva.`);
    },
  });
  const notesError = clientError ?? fieldErrors(save.error).notes;
  const notesRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (notesError) notesRef.current?.focus();
  }, [notesError, save.error]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending || !editable) return;
    if (draft.reviewStatus === 'Revisado' && !draft.notes.trim()) {
      save.reset();
      setClientError(REVIEW_NOTES_MESSAGE);
      return;
    }
    setClientError(null);
    setNotice(null);
    save.mutate({ ...draft, revision: opened.assessment.revision });
  }

  async function reload() {
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await queryClient.fetchQuery({ ...assessmentQuery(assessment.id), staleTime: 0 });
      const result = rebaseParts(opened.draft, latestDraft.current, draftOf(fresh), PARTS);
      save.reset();
      setDraft(result.draft);
      setOpened({ assessment: fresh, draft: draftOf(fresh) });
      setNotice(reloadedMessage(result));
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  const a = opened.assessment;
  return (
    <Dialog
      title={a.name}
      subtitle={`${a.title} · ${a.schema}`}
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
        <h3>
          {a.score}% · {a.exact}/{a.totalQuestions} correspondências exatas
        </h3>
        <p className="rc-muted">{a.scope}</p>
        <p>{a.summary}</p>
        <h3>Competências avaliadas</h3>
        {a.dimensions.map((d) => (
          <div key={d.name} className="rc-dimension">
            <span>
              {d.name} · {d.percent}% ({d.count} questões)
            </span>
            <progress max={100} value={d.percent} aria-label={`${d.name}: ${d.percent}%`} />
          </div>
        ))}
        <h3>Respostas abertas — revisão humana</h3>
        {a.open.length === 0 && <p className="rc-muted">Este questionário não tem respostas abertas.</p>}
        {a.open.map((q) => (
          <section key={q.id} className="rc-open">
            <h4>{q.question}</h4>
            <p className="rc-answer">{q.answer || 'Sem resposta.'}</p>
            {q.criteria && q.criteria.length > 0 && (
              <>
                <p>
                  <b>Critérios de conferência:</b>
                </p>
                <ul>
                  {q.criteria.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
        ))}
        <details>
          <summary>Conferência das {a.totalQuestions} questões</summary>
          {a.details.map((d) => (
            <section key={String(d.number)} className="rc-open">
              <h4>
                {d.number}. {d.question}
              </h4>
              {d.options && (
                <ol type="A">
                  {d.options.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ol>
              )}
              <p>
                Escolhas: {d.chosen} · Referência: {d.expected} · {d.points}/{d.max} pontos
              </p>
            </section>
          ))}
        </details>

        {editable ? (
          <form id={FORM_ID} onSubmit={onSubmit} noValidate>
            <Field id={`${idPrefix}-status`} label="Revisão">
              {(props) => (
                <select {...props} value={draft.reviewStatus} onChange={(event) => setDraft((d) => ({ ...d, reviewStatus: event.target.value as AssessmentStatus }))}>
                  {ASSESSMENT_STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              id={`${idPrefix}-notes`}
              label="Evidências, respostas abertas e próximos passos"
              error={notesError}
              full
              required={draft.reviewStatus === 'Revisado'}
            >
              {(props) => (
                <textarea
                  {...props}
                  ref={notesRef}
                  value={draft.notes}
                  maxLength={RECRUITMENT_LIMITS.notes}
                  onChange={(event) => setDraft((d) => ({ ...d, notes: event.target.value }))}
                />
              )}
            </Field>
            {notice && (
              <div className="notice blue" role="status">
                {notice}
              </div>
            )}
            {save.isError && !notesError && <MutationError error={save.error} onReload={() => void reload()} reloading={reloading} />}
            {reloadError ? <ErrorNotice error={reloadError} /> : null}
          </form>
        ) : (
          <>
            <h3>Revisão</h3>
            <p>{a.notes || 'Ainda sem revisão registrada.'}</p>
          </>
        )}
        {a.reviewedBy && (
          <p className="rc-muted">
            Revisado por {a.reviewedBy}
            {a.reviewedAt ? ` em ${formatDateTime(a.reviewedAt)}` : ''}.
          </p>
        )}
      </div>
    </Dialog>
  );
}
