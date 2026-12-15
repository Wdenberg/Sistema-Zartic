import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ModuleLink } from '../../../app/ModuleLink.tsx';
import { hasScope, type Me } from '../../../auth/session.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useSearchParam } from '../../../lib/use-search-param.ts';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { integrationsKeys } from '../../integrations/api.ts';
import { SyncSummary } from '../../integrations/components/SyncCoverage.tsx';
import { loadedOperations, operationsKeys, operationsQuery, type Operation, type OperationFilters, type OperationKind } from '../api.ts';
import { CustomerFilter } from '../components/CustomerFilter.tsx';
import { OperationDialog } from '../components/OperationDialog.tsx';
import { OperationList } from '../components/OperationList.tsx';

const KINDS: readonly (readonly ['' | OperationKind, string])[] = [
  ['', 'Todos os registros'],
  ['ticket', 'Chamados'],
  ['task', 'Visitas / tarefas'],
];

/** UUID de versão 1 a 8 e variante RFC 9562, como `z.uuid()` da API (que aceita também o nulo e o máximo, que nenhum cliente tem). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Dia `YYYY-MM-DD` que existe no calendário, como a API aceita (`z.iso.date()`): `2026-02-30` não passa. */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Filtros da URL (ADR-013 §2.5: tipo, dias e o UUID do cliente, nada que identifique pessoa). Valor que a API recusaria
 * é ignorado, em vez de ir para a API e voltar 400.
 */
function filtersOf(params: URLSearchParams): OperationFilters {
  const kind = params.get('kind');
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const customerId = params.get('customerId') ?? '';
  return {
    kind: kind === 'task' || kind === 'ticket' ? kind : null,
    from: isDay(from) ? from : '',
    to: isDay(to) ? to : '',
    customerId: UUID.test(customerId) ? customerId.toLowerCase() : null,
  };
}

/**
 * Atendimentos (`/records`, RF-35): chamados e visitas sincronizados do Auvo, paginados por cursor, com tipo, período
 * e cliente filtrados na API. Cada linha abre o atendimento e a ficha técnica (RF-33). A conferência mostra o que já
 * veio do Auvo; a sincronização fica em Integrações.
 */
export function RecordsPage({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const [params, setParam] = useSearchParam();
  const urlFilters = filtersOf(params);
  const { kind, from, to, customerId } = urlFilters;
  const filters = useMemo<OperationFilters>(() => ({ kind, from, to, customerId }), [kind, from, to, customerId]);
  const invalidRange = from !== '' && to !== '' && from > to;
  const operations = useInfiniteQuery({ ...operationsQuery(filters), placeholderData: keepPreviousData, enabled: !invalidRange });
  const [chosenName, setChosenName] = useState<{ id: string; name: string } | null>(null);
  const [open, setOpen] = useState<Operation | null>(null);
  const list = loadedOperations(operations.data);
  const filtered = kind !== null || from !== '' || to !== '' || customerId !== null;
  const canFilterCustomer = hasScope(me.scopes, 'customers') || hasScope(me.scopes, 'reports');
  const canSeeIntegrations = hasScope(me.scopes, 'integrations');
  const canFetchDetail = hasScope(me.scopes, 'records', 'edit') || hasScope(me.scopes, 'reports', 'edit');
  // O nome do cliente do filtro: o escolhido nesta tela ou, vindo da URL, o dos atendimentos (todos são dele).
  const customerName =
    customerId === null ? null : chosenName?.id === customerId ? chosenName.name : (list.find((op) => op.customerId === customerId)?.customerName ?? null);
  // A situação (atrasado, concluído) é a do momento da leitura, a mesma para todas as linhas. Enquanto a lista do filtro
  // anterior fica na tela, a leitura nova ainda não tem hora: vale a última leitura (ou a abertura da tela).
  const [lastRead, setLastRead] = useState(() => Date.now());
  if (operations.dataUpdatedAt > lastRead) setLastRead(operations.dataUpdatedAt);
  const now = operations.dataUpdatedAt || lastRead;

  // Mudanças seguidas (limpar o tipo e logo escolher uma data) não se desfazem: `useSearchParam`.
  const setFilter = (key: 'kind' | 'from' | 'to' | 'customerId', value: string) => setParam(key, value);

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: operationsKeys.all });
    void queryClient.invalidateQueries({ queryKey: integrationsKeys.syncState });
  }

  return (
    <>
      <PageHead
        eyebrow="HISTÓRICO DA OPERAÇÃO"
        title="Atendimentos"
        subtitle="O chamado acompanha a solução. A tarefa registra a visita ou atividade."
        actions={
          <>
            <button type="button" className="button secondary" disabled={operations.isFetching} onClick={refresh}>
              <Icon name="refresh" size={15} /> Atualizar
            </button>
            {canSeeIntegrations && (
              <ModuleLink id="integrations" className="button secondary">
                <Icon name="grid" size={15} /> Integrações
              </ModuleLink>
            )}
          </>
        }
      />
      <div className="toolbar records-toolbar">
        <label className="toolbar-field">
          <span>Tipo</span>
          <select value={kind ?? ''} onChange={(event) => setFilter('kind', event.target.value)}>
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="toolbar-field">
          <span>De</span>
          <input type="date" value={from} onChange={(event) => setFilter('from', event.target.value)} />
        </label>
        <label className="toolbar-field">
          <span>Até</span>
          <input type="date" value={to} onChange={(event) => setFilter('to', event.target.value)} />
        </label>
        {canFilterCustomer && (
          <CustomerFilter
            selected={customerId === null ? null : { id: customerId, name: customerName }}
            onSelect={(customer) => {
              setChosenName(customer ? { id: customer.id, name: customer.name } : null);
              setFilter('customerId', customer?.id ?? '');
            }}
          />
        )}
      </div>
      {filtered && !invalidRange && !operations.isPending && operations.isPlaceholderData && (
        <p className="search-status" role="status">
          Buscando…
        </p>
      )}

      <SyncSummary
        footer={
          canSeeIntegrations ? (
            <ModuleLink id="integrations" className="text-link">
              Ver em Integrações
            </ModuleLink>
          ) : undefined
        }
      />

      {invalidRange ? (
        <div className="notice" role="alert">
          <Icon name="alert" size={17} />
          <span>A data inicial precisa ser anterior ou igual à final.</span>
        </div>
      ) : (
        <>
          {operations.isRefetchError && <ErrorNotice error={operations.error} />}
          {operations.isPending ? (
            <LoadingState label="Carregando atendimentos…" />
          ) : operations.isError && !operations.data ? (
            <ErrorState error={operations.error} onRetry={() => void operations.refetch()} retrying={operations.isFetching} />
          ) : list.length === 0 ? (
            filtered ? (
              <EmptyState title="Nenhum atendimento nesta seleção." icon="search">
                Ajuste os filtros ou sincronize a competência em Integrações.
              </EmptyState>
            ) : (
              <EmptyState title="Nenhum atendimento sincronizado." icon="ticket">
                {canSeeIntegrations ? (
                  <>
                    Sincronize uma competência em{' '}
                    <ModuleLink id="integrations" className="text-link">
                      Integrações
                    </ModuleLink>{' '}
                    para trazer chamados e visitas do Auvo.
                  </>
                ) : (
                  'Os chamados e as visitas aparecem aqui depois da sincronização com o Auvo.'
                )}
              </EmptyState>
            )
          ) : (
            <>
              <OperationList operations={list} now={now} onOpen={setOpen} />
              <p className="data-note">Chamados e visitas são registros separados: uma visita não conclui um chamado.</p>
              <LoadMore
                hasNextPage={operations.hasNextPage}
                isFetchingNextPage={operations.isFetchingNextPage}
                fetchNextPage={operations.fetchNextPage}
                error={operations.isFetchNextPageError ? operations.error : null}
              />
            </>
          )}
        </>
      )}

      {open && <OperationDialog key={open.id} operation={open} canFetchDetail={canFetchDetail} onClose={() => setOpen(null)} />}
    </>
  );
}
