import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useId, useRef, useState, type FormEvent } from 'react';
import { fieldErrors, isApiError, userMessage } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { FIRST_PERIOD, periodLabel, periodOf } from '../../../lib/period.ts';
import { operationsKeys } from '../../operations/api.ts';
import { integrationsKeys, syncAuvo, type SyncResource } from '../api.ts';
import { outcomeChip, RESOURCE_LABELS, SYNC_ORDER, type SyncOutcome } from '../sync-state.ts';

type Scope = 'all' | SyncResource;

const SCOPES: readonly (readonly [Scope, string])[] = [
  ['all', 'Chamados e visitas'],
  ['tasks', 'Somente visitas / tarefas'],
  ['tickets', 'Somente chamados'],
];

const PROGRESS: Record<SyncResource, string> = {
  tickets: 'Consultando chamados AuvoDesk…',
  tasks: 'Consultando visitas e tarefas Auvo…',
};

const FORM_ID = 'auvo-sync-form';

/**
 * Pede as etapas em sequência (RN-24: uma não bloqueia a outra). O `400` é do formulário (competência inválida) e vale
 * para as duas: para na primeira e volta como erro. Os outros erros (`422` sem credencial, `409` com outra execução,
 * `502` do Auvo) ficam no resultado da etapa, e a próxima é pedida mesmo assim, como no legado.
 */
export async function runSync(
  period: string,
  resources: readonly SyncResource[],
  sync: (resource: SyncResource, period: string) => Promise<Awaited<ReturnType<typeof syncAuvo>>>,
  onStep: (resource: SyncResource) => void,
): Promise<SyncOutcome[]> {
  const outcomes: SyncOutcome[] = [];
  for (const resource of resources) {
    onStep(resource);
    try {
      outcomes.push({ resource, ok: true, state: await sync(resource, period) });
    } catch (error) {
      if (isApiError(error) && error.code === 'VALIDATION_ERROR') throw error;
      outcomes.push({ resource, ok: false, error });
    }
  }
  return outcomes;
}

/**
 * Sincronizar atendimentos (RF-31): escolhe a competência e o que consultar; a API lê o Auvo (somente leitura) e
 * atualiza os atendimentos sem duplicar nem apagar fichas e revisões (RN-26). A chamada é síncrona e pode levar alguns
 * segundos por etapa: enquanto corre, a janela não fecha. No fim, o resultado de cada etapa fica na janela, e a
 * conferência e as listas de Atendimentos são relidas.
 */
export function SyncDialog({ now, onClose }: { now: Date; onClose: () => void }) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const current = periodOf(now);
  const [period, setPeriod] = useState(current);
  const [scope, setScope] = useState<Scope>('all');
  const [step, setStep] = useState<SyncResource | null>(null);
  // O botão que iniciou a consulta some com o resultado (e "Sincronizar outra competência" some com o formulário): o
  // foco vai para o título do resultado e, na volta, para a competência, em vez de cair no <body>.
  const focusResult = useCallback((element: HTMLHeadingElement | null) => element?.focus(), []);
  const backToForm = useRef(false);
  const focusPeriod = useCallback((element: HTMLInputElement | null) => {
    if (!element || !backToForm.current) return;
    backToForm.current = false;
    element.focus();
  }, []);
  const run = useMutation({
    mutationFn: (job: { period: string; resources: readonly SyncResource[] }) => runSync(job.period, job.resources, syncAuvo, setStep),
    onSettled: () => {
      setStep(null);
      void queryClient.invalidateQueries({ queryKey: integrationsKeys.syncState });
      void queryClient.invalidateQueries({ queryKey: operationsKeys.all });
    },
  });
  const errors = fieldErrors(run.error);
  const outcomes = run.data;
  const failures = outcomes?.filter((outcome) => !outcome.ok).length ?? 0;
  const periodId = `${idPrefix}-period`;
  const scopeId = `${idPrefix}-scope`;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (run.isPending) return;
    run.mutate({ period, resources: scope === 'all' ? SYNC_ORDER : [scope] });
  }

  return (
    <Dialog
      title="Sincronizar atendimentos"
      subtitle="Escolha o mês. Uma falha nos chamados não bloqueia as visitas."
      onClose={() => {
        if (!run.isPending) onClose();
      }}
      footer={
        outcomes ? (
          <>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                backToForm.current = true;
                run.reset();
              }}
            >
              Sincronizar outra competência
            </button>
            <button type="button" className="button primary" onClick={onClose}>
              Fechar
            </button>
          </>
        ) : (
          <>
            <button type="button" className="button secondary" disabled={run.isPending} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" form={FORM_ID} className="button primary" disabled={run.isPending}>
              <Icon name="refresh" size={15} /> {run.isPending ? 'Sincronizando…' : 'Iniciar sincronização'}
            </button>
          </>
        )
      }
    >
      {outcomes ? (
        <section aria-label="Resultado da sincronização">
          <h3 className="sync-outcome-title" tabIndex={-1} ref={focusResult}>
            {failures === 0
              ? 'Consultas concluídas para conferência'
              : failures < outcomes.length
                ? 'Sincronização parcial'
                : 'A sincronização precisa de conferência'}{' '}
            · {periodLabel(run.variables?.period ?? period)}
          </h3>
          {outcomes.map((outcome) => {
            const chip = outcomeChip(outcome);
            return (
              <div className="sync-result" key={outcome.resource}>
                <span>
                  <strong>{RESOURCE_LABELS[outcome.resource]}</strong>
                  <small>
                    {outcome.ok
                      ? `${(outcome.state.count ?? 0).toLocaleString('pt-BR')} ${outcome.state.count === 1 ? 'registro recebido' : 'registros recebidos'}`
                      : userMessage(outcome.error).message}
                  </small>
                </span>
                <span className={`chip ${chip.color}`}>{chip.label}</span>
              </div>
            );
          })}
          <div className={`notice${failures ? '' : ' blue'}`} role="status">
            <Icon name="info" size={16} />
            <span>
              {failures
                ? 'A etapa com falha não é tratada como zero registros. As etapas concluídas já estão em Atendimentos, e os relatórios mostram o que ainda está incompleto.'
                : 'Os dados foram recebidos. Os campos de primeiro atendimento, encerramento e prazo ainda precisam de validação antes dos indicadores oficiais.'}
            </span>
          </div>
        </section>
      ) : (
        <form id={FORM_ID} onSubmit={onSubmit} noValidate>
          <div className="form-grid">
            <div className="field">
              <label htmlFor={periodId}>Competência</label>
              <input
                ref={focusPeriod}
                id={periodId}
                name="period"
                type="month"
                value={period}
                min={FIRST_PERIOD}
                max={current}
                onChange={(event) => setPeriod(event.target.value)}
                disabled={run.isPending}
                aria-invalid={errors.period ? true : undefined}
                aria-describedby={errors.period ? `${periodId}-error` : undefined}
              />
              {errors.period && (
                <p className="form-error" id={`${periodId}-error`}>
                  {errors.period}
                </p>
              )}
            </div>
            <div className="field">
              <label htmlFor={scopeId}>Dados a consultar</label>
              <select id={scopeId} name="scope" value={scope} onChange={(event) => setScope(event.target.value as Scope)} disabled={run.isPending}>
                {SCOPES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="notice blue">
            <Icon name="info" size={16} />
            <span>
              A consulta usa apenas a competência escolhida. Os atendimentos já gravados são preservados, com as fichas técnicas e as
              revisões, e os existentes são atualizados pelo ID do Auvo.
            </span>
          </div>
          {run.isPending && step && (
            <p className="state-loading" role="status">
              {PROGRESS[step]}
            </p>
          )}
          {run.isError && !errors.period && <ErrorNotice error={run.error} />}
        </form>
      )}
    </Dialog>
  );
}
