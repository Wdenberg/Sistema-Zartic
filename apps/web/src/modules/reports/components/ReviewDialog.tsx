import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { rebaseParts, reloadedMessage } from '../../../lib/rebase.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { fetchTechnicalDetail, operationsKeys } from '../../operations/api.ts';
import { reportQuery, reportsKeys, saveReview, withSavedReview, type Report, type ReportOperation, type ReportPeriod } from '../api.ts';
import {
  EMPTY_ITEMS,
  fillFromSuggestion,
  initialDraft,
  MAX_ITEMS,
  REVIEW_PARTS,
  reviewInput,
  suggestedDraft,
  draftFromReview,
  type ListGroup,
  type ReviewDraft,
} from '../draft.ts';
import {
  ACTION_PRIORITY_LABELS,
  ACTION_STATUS_LABELS,
  PRIORITY_LABELS,
  reportDateTime,
  RESULT_LABELS,
  STAGE_LABELS,
  SYSTEMS,
  TYPE_LABELS,
  type ActionPriority,
  type ActionStatus,
  type EvidenceStage,
  type OccurrenceResult,
  type ReviewPriority,
  type ReviewType,
  type SystemName,
} from '../labels.ts';
import { AreaField, SelectField, TextField } from './form-fields.tsx';

const entries = <T extends string>(labels: Record<T, string>) => Object.entries(labels) as [T, string][];
const SYSTEM_OPTIONS = SYSTEMS.map((system) => [system, system] as const);
const STAGE_OPTIONS: readonly (readonly [EvidenceStage, string])[] = [
  ['before', STAGE_LABELS.before],
  ['after', STAGE_LABELS.after],
  ['other', 'Complementar'],
];

const GROUPS: Record<ListGroup, { title: string; item: string; add: string }> = {
  occurrences: { title: 'Equipamentos / locais', item: 'Item / equipamento', add: 'Adicionar equipamento / local' },
  checklist: { title: 'Checklist preventivo', item: 'Inspeção', add: 'Adicionar inspeção' },
  materials: { title: 'Materiais e componentes', item: 'Material', add: 'Adicionar material' },
  evidence: { title: 'Evidências', item: 'Evidência', add: 'Adicionar evidência' },
};

/**
 * Revisão técnica de uma OS (RF-41): quem conferiu, tipo, prioridade, horários (RN-31), ocorrências, checklist,
 * materiais, evidências (links HTTPS, RN-32) e a próxima ação.
 * - Sem revisão gravada, abre com a sugerida pela análise da API (RN-37), avisando; "Preencher campos vazios" completa
 *   o rascunho com ela sem trocar o que já foi escrito (RN-34). O front não extrai nada da ficha por conta própria.
 * - "Consultar ficha do Auvo" (com `records:edit` ou `reports:edit`) grava a ficha nova; o relatório é relido.
 * - Envia a `revision` lida ao abrir. `409`: "Recarregar" relê o relatório e reaplica o rascunho sobre a revisão
 *   atual (`rebaseParts`), sem perder o que foi digitado. `400`: a mensagem da API em cada campo, com foco no primeiro.
 */
export function ReviewDialog({
  report,
  period,
  opened,
  canFetchDetail,
  onClose,
  onSaved,
}: {
  report: Report;
  period: ReportPeriod;
  /** O atendimento como estava ao abrir; a ficha do Auvo e a análise vêm do relatório mais recente. */
  opened: ReportOperation;
  canFetchDetail: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const operation = report.operations.find((op) => op.id === opened.id) ?? opened;
  const [base, setBase] = useState(() => ({ revision: opened.review?.revision, draft: initialDraft(opened, report.analysis) }));
  const [draft, setDraft] = useState<ReviewDraft>(base.draft);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  // O rascunho da última renderização: o `reload()` o lê depois do `await` (a pessoa pode continuar digitando).
  const latestDraft = useRef(draft);
  useLayoutEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  const save = useMutation({
    mutationFn: (body: Parameters<typeof saveReview>[1]) => saveReview(opened.id, body),
    onSuccess: (saved) => {
      queryClient.setQueriesData<Report>({ queryKey: reportsKeys.all }, (current) => withSavedReview(current, saved));
      void queryClient.invalidateQueries({ queryKey: reportsKeys.all });
      onSaved(`Ficha da OS ${opened.sourceId} conferida e salva. O relatório foi atualizado.`);
    },
  });
  const detail = useMutation({
    mutationFn: () => fetchTechnicalDetail(opened.id),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: reportsKeys.all });
      void queryClient.invalidateQueries({ queryKey: operationsKeys.all });
      const answers = updated.technicalDetail?.answers.length ?? 0;
      setNotice(`Ficha consultada: ${answers} ${answers === 1 ? 'resposta reconhecida' : 'respostas reconhecidas'} para conferência.`);
    },
  });
  const source = detail.data?.technicalDetail ?? operation.technicalDetail;

  const errors = { ...fieldErrors(save.error), ...clientErrors };
  const formRef = useRef<HTMLFormElement>(null);
  // 400 ou data inválida: o foco vai para o primeiro campo recusado.
  useEffect(() => {
    if (save.error || Object.keys(clientErrors).length) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [save.error, clientErrors]);

  const update = (patch: Partial<ReviewDraft>) => setDraft((current) => ({ ...current, ...patch }));
  function updateItem<G extends ListGroup>(group: G, index: number, patch: Partial<ReviewDraft[G][number]>) {
    setDraft((current) => ({ ...current, [group]: (current[group] as ReviewDraft[G][number][]).map((item, i) => (i === index ? { ...item, ...patch } : item)) }));
  }
  function addItem(group: ListGroup) {
    setDraft((current) => (current[group].length >= MAX_ITEMS ? current : { ...current, [group]: [...current[group], EMPTY_ITEMS[group]()] }));
  }
  function removeItem(group: ListGroup, index: number) {
    setDraft((current) => ({ ...current, [group]: current[group].filter((_, i) => i !== index) }));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const input = reviewInput(draft);
    if (input.errors) {
      save.reset();
      setClientErrors(input.errors);
      return;
    }
    setClientErrors({});
    save.mutate(base.revision === undefined ? { review: input.review } : { revision: base.revision, review: input.review });
  }

  async function reload() {
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await queryClient.fetchQuery({ ...reportQuery(report.customer.id, period), staleTime: 0 });
      const saved = fresh.operations.find((op) => op.id === opened.id)?.review ?? null;
      const current = saved ? draftFromReview(saved.review) : base.draft;
      const result = rebaseParts(base.draft, latestDraft.current, current, REVIEW_PARTS);
      save.reset();
      setDraft(result.draft);
      setBase({ revision: saved?.revision, draft: current });
      setNotice(reloadedMessage(result));
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  function fillSuggestions() {
    const result = fillFromSuggestion(latestDraft.current, suggestedDraft(operation, report.analysis));
    setDraft(result.draft);
    setNotice(
      result.filled
        ? `${result.filled} ${result.filled === 1 ? 'campo preenchido' : 'campos preenchidos'} com as sugestões da análise. Confira antes de salvar.`
        : 'Nenhum campo vazio para preencher com as sugestões da análise.',
    );
  }

  const suggestedActions = report.analysis.actions.filter((action) => action.operationId === opened.id && action.suggested);
  const busy = save.isPending || detail.isPending;
  const formId = `review-${opened.id}`;

  return (
    <Dialog
      title={`Ficha técnica · OS ${opened.sourceId}`}
      subtitle={`${report.customer.name} · ${opened.title}`}
      className="technical-modal"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form id={formId} ref={formRef} onSubmit={onSubmit} noValidate>
        <div className="notice blue">
          <Icon name="info" size={16} />
          <span>
            A análise fica vinculada à OS na Zartic. Registre somente informações conferidas. Estes campos serão usados no relatório; não inclua
            senhas ou dados de moradores.
          </span>
        </div>
        {!opened.review && (
          <div className="notice">
            <Icon name="alert" size={16} />
            <span>
              Esta OS ainda não tem ficha conferida. Os campos abaixo vêm da análise automática (ficha do Auvo e texto da OS) e precisam ser
              conferidos antes de salvar.
            </span>
          </div>
        )}

        <details className="review-source" open={Boolean(source)}>
          <summary>Informações técnicas da origem Auvo</summary>
          <p>
            {source
              ? `Consulta em ${reportDateTime(source.collectedAt)}`
              : 'O histórico atual contém descrição, programação, técnico, tipo e status. Diagnóstico, execução, testes e resultado ainda precisam ser consultados na OS.'}
          </p>
          <div className="review-source-actions">
            {canFetchDetail && operation.kind === 'task' && (
              <button type="button" className="button secondary" disabled={busy} onClick={() => detail.mutate()}>
                <Icon name="refresh" size={15} /> {detail.isPending ? 'Consultando o Auvo…' : 'Consultar ficha / questionário no Auvo'}
              </button>
            )}
            {!opened.review && (
              <button type="button" className="button secondary" disabled={busy} onClick={fillSuggestions}>
                Preencher campos vazios com as sugestões
              </button>
            )}
          </div>
          {detail.isError && <ErrorNotice error={detail.error} />}
          {source?.report && (
            <>
              <h4>Relato da origem</h4>
              <p className="report-text">{source.report}</p>
            </>
          )}
          {source?.answers.map((answer, index) => (
            <div className="review-source-answer" key={index}>
              <strong>{answer.question}</strong>
              <p>{answer.answer}</p>
            </div>
          ))}
          {source && !source.answers.length && (
            <p>A resposta consultada não trouxe perguntas e respostas reconhecidas. Confira o questionário no Auvo e complete os campos abaixo.</p>
          )}
          {source && source.times.length > 0 && (
            <>
              <h4>Horários retornados — conferir antes de usar</h4>
              {source.times.map((time, index) => (
                <p key={index}>
                  {time.label}: {reportDateTime(time.value)}
                </p>
              ))}
            </>
          )}
        </details>

        <div className="form-grid">
          <TextField
            label="Conferido por"
            value={draft.reviewedBy}
            onChange={(reviewedBy) => update({ reviewedBy })}
            error={errors['review.reviewedBy']}
            max={150}
            wide
            required
          />
          <SelectField<ReviewType> label="Tipo de atendimento" value={draft.type} options={entries(TYPE_LABELS)} onChange={(type) => update({ type })} />
          <SelectField<ReviewPriority>
            label="Prioridade contratual confirmada"
            value={draft.priority}
            options={entries(PRIORITY_LABELS)}
            onChange={(priority) => update({ priority })}
          />
        </div>

        <section className="review-section" aria-label="Horários reais para indicadores">
          <h3>Horários reais para indicadores</h3>
          <p>
            Recebimento da demanda e primeiro atendimento não são a data de cadastro nem a programação da OS. Considere também eventual atendimento
            remoto anterior à visita. Os horários entram nas médias e no SLA só depois de conferidos (hora de Recife).
          </p>
          <div className="form-grid">
            <TextField type="datetime-local" label="Demanda recebida em" value={draft.demandAt} onChange={(demandAt) => update({ demandAt })} error={errors['review.demandAt']} />
            <TextField
              type="datetime-local"
              label="Primeiro atendimento remoto / presencial"
              value={draft.firstServiceAt}
              onChange={(firstServiceAt) => update({ firstServiceAt })}
              error={errors['review.firstServiceAt']}
            />
            <TextField type="datetime-local" label="Início efetivo da visita" value={draft.startedAt} onChange={(startedAt) => update({ startedAt })} error={errors['review.startedAt']} />
            <TextField type="datetime-local" label="Término efetivo da visita" value={draft.endedAt} onChange={(endedAt) => update({ endedAt })} error={errors['review.endedAt']} />
          </div>
          <label className="review-checkbox">
            <input type="checkbox" checked={draft.timingVerified} onChange={(event) => update({ timingVerified: event.target.checked })} />
            Conferi os horários informados com os registros do atendimento.
          </label>
        </section>

        <ListSection group="occurrences" draft={draft} errors={errors} onAdd={addItem} onRemove={removeItem}>
          {(index) => {
            const item = draft.occurrences[index]!;
            const path = `review.occurrences.${index}`;
            const set = (patch: Partial<ReviewDraft['occurrences'][number]>) => updateItem('occurrences', index, patch);
            return (
              <>
                <SelectField<SystemName> label="Sistema" value={item.system} options={SYSTEM_OPTIONS} onChange={(system) => set({ system })} />
                <TextField label="Local específico" value={item.location} onChange={(location) => set({ location })} max={180} error={errors[`${path}.location`]} />
                <TextField
                  label="Equipamento / identificação"
                  value={item.equipment}
                  onChange={(equipment) => set({ equipment })}
                  max={180}
                  error={errors[`${path}.equipment`]}
                />
                <SelectField<OccurrenceResult> label="Resultado técnico" value={item.result} options={entries(RESULT_LABELS)} onChange={(result) => set({ result })} />
                <AreaField label="Problema / condição encontrada" value={item.problem} onChange={(problem) => set({ problem })} max={1500} error={errors[`${path}.problem`]} />
                <AreaField
                  label="Diagnóstico / causa identificada"
                  value={item.diagnosis}
                  onChange={(diagnosis) => set({ diagnosis })}
                  max={1500}
                  error={errors[`${path}.diagnosis`]}
                />
                <AreaField label="Serviço efetivamente executado" value={item.service} onChange={(service) => set({ service })} max={1500} error={errors[`${path}.service`]} />
                <AreaField
                  label="Testes realizados e evidências do funcionamento"
                  value={item.tests}
                  onChange={(tests) => set({ tests })}
                  max={1000}
                  error={errors[`${path}.tests`]}
                />
              </>
            );
          }}
        </ListSection>

        <ListSection group="checklist" draft={draft} errors={errors} onAdd={addItem} onRemove={removeItem}>
          {(index) => {
            const item = draft.checklist[index]!;
            const path = `review.checklist.${index}`;
            const set = (patch: Partial<ReviewDraft['checklist'][number]>) => updateItem('checklist', index, patch);
            return (
              <>
                <TextField label="Item inspecionado" value={item.item} onChange={(value) => set({ item: value })} max={150} error={errors[`${path}.item`]} />
                <TextField label="Condição encontrada" value={item.condition} onChange={(condition) => set({ condition })} max={300} error={errors[`${path}.condition`]} />
                <AreaField label="Ação realizada" value={item.action} onChange={(action) => set({ action })} max={600} error={errors[`${path}.action`]} />
                <TextField label="Resultado observado" value={item.result} onChange={(result) => set({ result })} max={300} error={errors[`${path}.result`]} />
              </>
            );
          }}
        </ListSection>

        <ListSection group="materials" draft={draft} errors={errors} onAdd={addItem} onRemove={removeItem}>
          {(index) => {
            const item = draft.materials[index]!;
            const path = `review.materials.${index}`;
            const set = (patch: Partial<ReviewDraft['materials'][number]>) => updateItem('materials', index, patch);
            return (
              <>
                <TextField
                  label="Descrição do material"
                  value={item.description}
                  onChange={(description) => set({ description })}
                  max={250}
                  error={errors[`${path}.description`]}
                />
                <TextField label="Quantidade" value={item.quantity} onChange={(quantity) => set({ quantity })} max={30} error={errors[`${path}.quantity`]} />
                <TextField label="Unidade" value={item.unit} onChange={(unit) => set({ unit })} max={30} error={errors[`${path}.unit`]} />
                <TextField label="Equipamento / local" value={item.equipment} onChange={(equipment) => set({ equipment })} max={180} error={errors[`${path}.equipment`]} />
                <AreaField label="Observação" value={item.note} onChange={(note) => set({ note })} max={300} error={errors[`${path}.note`]} />
              </>
            );
          }}
        </ListSection>

        <ListSection group="evidence" draft={draft} errors={errors} onAdd={addItem} onRemove={removeItem}>
          {(index) => {
            const item = draft.evidence[index]!;
            const path = `review.evidence.${index}`;
            const set = (patch: Partial<ReviewDraft['evidence'][number]>) => updateItem('evidence', index, patch);
            return (
              <>
                <TextField label="Legenda do registro real" value={item.label} onChange={(label) => set({ label })} max={180} error={errors[`${path}.label`]} />
                <SelectField<EvidenceStage> label="Momento" value={item.stage} options={STAGE_OPTIONS} onChange={(stage) => set({ stage })} />
                <TextField type="url" label="Link HTTPS da evidência" value={item.url} onChange={(url) => set({ url })} max={2000} error={errors[`${path}.url`]} wide />
              </>
            );
          }}
        </ListSection>

        <section className="review-section" aria-label="Pendência / próxima ação">
          <h3>Pendência / próxima ação</h3>
          {suggestedActions.map((action, index) => (
            <div className="notice" key={index}>
              <Icon name="info" size={16} />
              <span>
                Plano sugerido pela análise (não é gravado; registre só o que valer): {action.description}
                {action.reason && ` · ${action.reason}`}
              </span>
            </div>
          ))}
          <div className="form-grid">
            <AreaField
              label="Providência necessária"
              value={draft.action.description}
              onChange={(description) => update({ action: { ...draft.action, description } })}
              max={1200}
              error={errors['review.action.description'] ?? errors['review.action']}
            />
            <AreaField
              label="Motivo / dependência (material, orçamento, cliente, retorno...)"
              value={draft.action.reason}
              onChange={(reason) => update({ action: { ...draft.action, reason } })}
              max={700}
              error={errors['review.action.reason']}
            />
            <TextField
              label="Responsável pela providência"
              value={draft.action.owner}
              onChange={(owner) => update({ action: { ...draft.action, owner } })}
              max={180}
              error={errors['review.action.owner']}
            />
            <TextField
              type="datetime-local"
              label="Prazo acordado"
              value={draft.action.dueAt}
              onChange={(dueAt) => update({ action: { ...draft.action, dueAt } })}
              error={errors['review.action.dueAt']}
            />
            <SelectField<ActionStatus>
              label="Situação da providência"
              value={draft.action.status}
              options={entries(ACTION_STATUS_LABELS)}
              onChange={(status) => update({ action: { ...draft.action, status } })}
            />
            <SelectField<ActionPriority>
              label="Prioridade da providência"
              value={draft.action.priority}
              options={entries(ACTION_PRIORITY_LABELS)}
              onChange={(priority) => update({ action: { ...draft.action, priority } })}
            />
          </div>
          <p>Ao registrar uma providência, informe responsável e prazo. A conclusão desta ação não altera o chamado no AuvoDesk.</p>
        </section>

        {notice && !save.isError && (
          <div className="notice blue" role="status">
            <Icon name="info" size={16} />
            <span>{notice}</span>
          </div>
        )}
        {reloadError ? <ErrorNotice error={reloadError} /> : null}
        {save.isError && <MutationError error={save.error} onReload={() => void reload()} reloading={reloading} />}

        <div className="admin-form-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {save.isPending ? 'Salvando…' : 'Salvar ficha conferida'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Uma lista da revisão (até 20 itens, RN-33), com "Adicionar" e "Remover item". */
function ListSection({
  group,
  draft,
  errors,
  onAdd,
  onRemove,
  children,
}: {
  group: ListGroup;
  draft: ReviewDraft;
  errors: Record<string, string>;
  onAdd: (group: ListGroup) => void;
  onRemove: (group: ListGroup, index: number) => void;
  children: (index: number) => ReactNode;
}) {
  const { title, item, add } = GROUPS[group];
  const count = draft[group].length;
  const listError = errors[`review.${group}`];
  return (
    <section className="review-section" aria-label={title}>
      <h3>{title}</h3>
      {Array.from({ length: count }, (_, index) => (
        <fieldset className="review-item" key={index}>
          <legend>
            {item} {index + 1}
          </legend>
          <div className="form-grid">{children(index)}</div>
          <button type="button" className="text-link" onClick={() => onRemove(group, index)}>
            Remover {item.toLowerCase()} {index + 1}
          </button>
        </fieldset>
      ))}
      {listError && <p className="form-error">{listError}</p>}
      <button type="button" className="button secondary" disabled={count >= MAX_ITEMS} onClick={() => onAdd(group)}>
        {add}
      </button>
      {count >= MAX_ITEMS && <p>Limite de {MAX_ITEMS} itens nesta seção.</p>}
    </section>
  );
}
