import { useInfiniteQuery } from '@tanstack/react-query';
import { useId, useMemo, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { fieldErrors, isApiError } from '../../../api/errors.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { dayRangeIso, formatDateTime } from '../../../lib/format.ts';
import { AdminTabs } from '../components/AdminTabs.tsx';
import { auditQuery, type AuditEntry, type AuditFilters } from '../api.ts';
import { ACTION_GROUPS, actionLabel, actorLabel, describeChanges, entityLabel } from '../audit-format.ts';

/**
 * Filtros na URL (ADR-013 §2.5: ação, período e UUID não identificam pessoa). O período vai como dias (`YYYY-MM-DD`,
 * os dois inclusivos) e vira `from`/`to` em ISO-8601 só na chamada à API.
 */
type UrlFilters = { action: string; entityType: string; entityId: string; actorId: string; from: string; until: string };

function readFilters(params: URLSearchParams): UrlFilters {
  const get = (key: keyof UrlFilters) => params.get(key)?.trim() ?? '';
  return {
    action: get('action'),
    entityType: get('entityType'),
    entityId: get('entityId'),
    actorId: get('actorId'),
    from: get('from'),
    until: get('until'),
  };
}

function toApiFilters(filters: UrlFilters): AuditFilters {
  const api: AuditFilters = {};
  if (filters.action) api.action = filters.action;
  if (filters.entityType) api.entityType = filters.entityType;
  if (filters.entityId) api.entityId = filters.entityId;
  if (filters.actorId) api.actorId = filters.actorId;
  return { ...api, ...dayRangeIso(filters.from, filters.until) };
}

/** Histórico de alterações (RF-13): a trilha de auditoria da organização, paginada e com os filtros aplicados na API. */
export function AuditPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const apiFilters = useMemo(() => toApiFilters(readFilters(params)), [params]);
  const audit = useInfiniteQuery(auditQuery(apiFilters));
  const entries = audit.data?.pages.flatMap((page) => page.items) ?? [];
  const errors = fieldErrors(audit.error, 'querystring');
  const ids = { from: useId(), until: useId(), error: useId() };
  const periodError = errors.from ?? errors.to;
  const scoped = Boolean(filters.entityId || filters.actorId);
  const anyFilter = Object.values(filters).some(Boolean);
  const knownActions = ACTION_GROUPS.flatMap((group) => group.actions.map(([action]) => action));

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams(params);
    for (const key of ['action', 'from', 'until'] as const) {
      const value = String(form.get(key) ?? '').trim();
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  function clearScope() {
    const next = new URLSearchParams(params);
    for (const key of ['entityType', 'entityId', 'actorId']) next.delete(key);
    setParams(next);
  }

  const validation = isApiError(audit.error) && audit.error.code === 'VALIDATION_ERROR';

  return (
    <>
      <PageHead
        eyebrow="CONTROLE DE ACESSO"
        title="Histórico de alterações"
        subtitle="Quem fez o quê e quando, em toda a organização. O histórico não pode ser editado."
        actions={
          <button type="button" className="button secondary" disabled={audit.isFetching} onClick={() => void audit.refetch()}>
            <Icon name="refresh" size={15} /> Atualizar
          </button>
        }
      />
      <AdminTabs />
      {scoped && (
        <div className="notice blue">
          <Icon name="info" size={17} />
          <div className="notice-stack">
            <p>{filters.actorId ? 'Mostrando só o que uma pessoa fez.' : 'Mostrando só o histórico de um registro.'}</p>
            <button type="button" className="button secondary" onClick={clearScope}>
              Mostrar tudo
            </button>
          </div>
        </div>
      )}
      <form className="toolbar audit-filters" onSubmit={apply} key={params.toString()} noValidate>
        <label className="toolbar-field">
          <span>Ação</span>
          <select name="action" defaultValue={filters.action}>
            <option value="">Todas as ações</option>
            {filters.action && !knownActions.includes(filters.action) && <option value={filters.action}>{filters.action}</option>}
            {ACTION_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.actions.map(([action, label]) => (
                  <option key={action} value={action}>
                    {label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="toolbar-field" htmlFor={ids.from}>
          <span>De</span>
          <input
            id={ids.from}
            type="date"
            name="from"
            defaultValue={filters.from}
            aria-invalid={periodError ? true : undefined}
            aria-describedby={periodError ? ids.error : undefined}
          />
        </label>
        <label className="toolbar-field" htmlFor={ids.until}>
          <span>Até</span>
          <input id={ids.until} type="date" name="until" defaultValue={filters.until} />
        </label>
        <button type="submit" className="button secondary">
          Filtrar
        </button>
        {anyFilter && (
          <button type="button" className="text-link" onClick={() => setParams(new URLSearchParams())}>
            Limpar filtros
          </button>
        )}
      </form>
      {periodError && (
        <p className="form-error" id={ids.error}>
          {periodError}
        </p>
      )}

      {audit.isRefetchError && <ErrorNotice error={audit.error} />}
      {audit.isPending ? (
        <LoadingState label="Carregando o histórico…" />
      ) : audit.isError && !audit.data ? (
        validation ? (
          <ErrorNotice error={audit.error} />
        ) : (
          <ErrorState error={audit.error} onRetry={() => void audit.refetch()} retrying={audit.isFetching} />
        )
      ) : entries.length === 0 ? (
        <EmptyState title="Nenhuma alteração encontrada." icon="clock">
          {anyFilter ? 'Ajuste ou limpe os filtros.' : 'As alterações de usuários, permissões e dados aparecem aqui.'}
        </EmptyState>
      ) : (
        <>
          <section className="panel admin-audit" aria-label="Histórico de alterações">
            {entries.map((entry) => (
              <AuditRow key={entry.id} entry={entry} />
            ))}
          </section>
          <LoadMore
            hasNextPage={audit.hasNextPage}
            isFetchingNextPage={audit.isFetchingNextPage}
            fetchNextPage={audit.fetchNextPage}
            error={audit.isFetchNextPageError ? audit.error : null}
          />
        </>
      )}
    </>
  );
}

function AuditRow({ entry }: { entry: AuditEntry }) {
  const changes = describeChanges(entry.before, entry.after);
  return (
    <details className="admin-audit-row">
      <summary>
        <span>
          <strong>{actionLabel(entry.action)}</strong> · {entityLabel(entry)}
          <small>
            {actorLabel(entry)} · {formatDateTime(entry.createdAt)}
          </small>
        </span>
      </summary>
      <div>
        {changes.length ? (
          <dl className="audit-changes">
            {changes.map((change, index) => (
              <div key={`${change.label}-${index}`}>
                <dt>{change.label}</dt>
                <dd>
                  {change.before === null ? change.after : change.after === null ? `${change.before} (removido)` : `${change.before} → ${change.after}`}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>Sem detalhes de campos nesta ação.</p>
        )}
        <p className="audit-meta">
          Ação <code>{entry.action}</code> · Registro <code>{entry.entityType}</code>
          {entry.entityId && <code>{entry.entityId}</code>}
          {entry.requestId && (
            <>
              {' '}
              · Código da requisição <code>{entry.requestId}</code>
            </>
          )}
          {entry.ip && <> · IP {entry.ip}</>}
        </p>
        {entry.actorId && (
          <Link className="text-link" to={`/admin/auditoria?actorId=${encodeURIComponent(entry.actorId)}`}>
            Ver só o que {entry.actorName ?? 'esta pessoa'} fez
          </Link>
        )}
      </div>
    </details>
  );
}
