import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { hasScope, type Me } from '../../../auth/session.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { useDebouncedValue } from '../../../lib/use-debounced-value.ts';
import { customersQuery, loadedCustomers } from '../api.ts';
import { CustomerFormDialog } from '../components/CustomerFormDialog.tsx';
import { CustomerTable } from '../components/CustomerTable.tsx';
import { ImportDialog, importSummary } from '../components/ImportDialog.tsx';
import { wantsImport } from '../open-import.ts';

/** Filtro de situação, enviado à API (`?active`). Não identifica ninguém: pode ficar na URL (ADR-013 §2.5). */
const ACTIVE_FILTERS: readonly (readonly ['' | 'true' | 'false', string])[] = [
  ['', 'Todas as situações'],
  ['true', 'Ativos'],
  ['false', 'Inativos'],
];

const parseActive = (value: string | null): boolean | null => (value === 'true' ? true : value === 'false' ? false : null);

/** Limite da busca na API (`q` até 120 caracteres). */
const SEARCH_MAX = 120;

/**
 * Carteira de clientes (RF-20 a RF-23): lista paginada por cursor, com a busca (nome, documento, cidade ou ID de origem) e a situação
 * filtradas na API. A busca é texto livre e não vai para a URL (ADR-013 §2.5): sai da tela ao recarregar. Cadastro e
 * importação dependem de `customers:edit`; a consulta ao Auvo, também de `integrations:edit`. Vindo do "Importar
 * clientes" de Integrações (`OPEN_IMPORT_STATE`), a janela de importação já abre.
 */
export function CustomersPage({ me }: { me: Me }) {
  const canEdit = hasScope(me.scopes, 'customers', 'edit');
  const canQueryAuvo = canEdit && hasScope(me.scopes, 'integrations', 'edit');
  const searchId = useId();
  const [params, setParams] = useSearchParams();
  const active = parseActive(params.get('active'));
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const filters = useMemo(() => ({ q, active }), [q, active]);
  // Enquanto a busca nova não chega, a lista anterior continua na tela (sem piscar "Carregando" a cada tecla).
  const customers = useInfiniteQuery({ ...customersQuery(filters), placeholderData: keepPreviousData });
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState<'new' | 'import' | null>(() => (canEdit && wantsImport(location.state) ? 'import' : null));
  // O pedido de abrir a importação vale uma vez: sai do histórico, e voltar ou recarregar não abre a janela de novo.
  useEffect(() => {
    if (wantsImport(location.state)) void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [location, navigate]);
  const [flash, setFlash] = useState<string | null>(null);
  const list = loadedCustomers(customers.data);
  const filtered = q !== '' || active !== null;
  const searching = customers.isPlaceholderData || search.trim() !== q;

  function onActiveFilter(value: string) {
    const next = new URLSearchParams(params);
    const parsed = parseActive(value);
    if (parsed === null) next.delete('active');
    else next.set('active', String(parsed));
    setParams(next, { replace: true });
  }

  function openDialog(kind: 'new' | 'import') {
    setFlash(null);
    setOpen(kind);
  }

  return (
    <>
      <PageHead
        eyebrow="CARTEIRA DE CLIENTES"
        title="Clientes"
        subtitle="Cadastro centralizado para relacionar chamados, visitas e relatórios."
        actions={
          <>
            <button type="button" className="button secondary" disabled={customers.isFetching} onClick={() => void customers.refetch()}>
              <Icon name="refresh" size={15} /> Atualizar
            </button>
            {canEdit && (
              <>
                <button type="button" className="button secondary" onClick={() => openDialog('new')}>
                  <Icon name="plus" size={15} /> Novo cliente
                </button>
                <button type="button" className="button primary" onClick={() => openDialog('import')}>
                  <Icon name="refresh" size={15} /> Importar clientes
                </button>
              </>
            )}
          </>
        }
      />
      {flash && (
        <div className="notice blue" role="status">
          <Icon name="circlecheck" size={17} />
          <span>{flash}</span>
        </div>
      )}
      <div className="toolbar">
        <label className="search-wrap" htmlFor={searchId}>
          <Icon name="search" size={18} />
          <span className="sr-only">Buscar clientes</span>
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={SEARCH_MAX}
            placeholder="Buscar por nome, documento, cidade ou ID…"
            autoComplete="off"
          />
        </label>
        <label className="toolbar-field">
          <span>Situação</span>
          <select value={active === null ? '' : String(active)} onChange={(event) => onActiveFilter(event.target.value)}>
            {ACTIVE_FILTERS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {filtered && !customers.isPending && searching && (
        <p className="search-status" role="status">
          Buscando…
        </p>
      )}

      {customers.isRefetchError && <ErrorNotice error={customers.error} />}
      {customers.isPending ? (
        <LoadingState label="Carregando clientes…" />
      ) : customers.isError && !customers.data ? (
        <ErrorState error={customers.error} onRetry={() => void customers.refetch()} retrying={customers.isFetching} />
      ) : list.length === 0 ? (
        filtered ? (
          <EmptyState title="Nenhum cliente encontrado." icon="search">
            Confira a busca ou a situação escolhida.
          </EmptyState>
        ) : (
          <EmptyState title="Sua carteira, em um só lugar." icon="building">
            {canEdit
              ? 'Importe os cadastros do Auvo, carregue um CSV ou adicione um cliente. O cadastro não cria acessos no portal.'
              : 'Ainda não há clientes cadastrados.'}
          </EmptyState>
        )
      ) : (
        <>
          <CustomerTable customers={list} showReport={hasScope(me.scopes, 'reports')} />
          <LoadMore
            hasNextPage={customers.hasNextPage}
            isFetchingNextPage={customers.isFetchingNextPage}
            fetchNextPage={customers.fetchNextPage}
            error={customers.isFetchNextPageError ? customers.error : null}
          />
        </>
      )}

      {open === 'new' && (
        <CustomerFormDialog
          onClose={() => setOpen(null)}
          onSaved={(customer) => {
            setFlash(`Cliente ${customer.name} cadastrado.`);
            setOpen(null);
          }}
        />
      )}
      {open === 'import' && (
        <ImportDialog
          canQueryAuvo={canQueryAuvo}
          canOpenIntegrations={hasScope(me.scopes, 'integrations')}
          onClose={() => setOpen(null)}
          onDone={(totals) => {
            setFlash(`Importação concluída: ${importSummary(totals)}.`);
            setOpen(null);
          }}
        />
      )}
    </>
  );
}
