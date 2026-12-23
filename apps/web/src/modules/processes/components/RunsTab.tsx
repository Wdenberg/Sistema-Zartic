import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { useDebouncedValue } from '../../../lib/use-debounced-value.ts';
import { assigneesQuery, loadedProcesses, processesQuery, SITUATION_FILTERS, type ProcessCatalog, type ProcessSituation } from '../api.ts';
import { eligibleIds, processSituation, runOverview } from '../status.ts';
import { SectorSelect } from './SectorSelect.tsx';

/**
 * Processos em acompanhamento (`GET /api/processes`): por cursor, com "Carregar mais". Busca, setor e situação são
 * filtrados na API, sobre todos os processos (RF-54). A busca é texto livre e não vai para a URL (ADR-013 §2.5). A
 * situação mostrada em cada linha é calculada aqui, sobre as etapas daquele processo, com as mesmas regras.
 */
/** Limite da busca na API (`q` até 120 caracteres). */
const SEARCH_MAX = 120;

export function RunsTab({
  catalog,
  sector,
  onSector,
  situation,
  onSituation,
  onChooseTemplate,
}: {
  catalog: ProcessCatalog | undefined;
  sector: string;
  onSector: (sector: string) => void;
  situation: ProcessSituation | '';
  onSituation: (situation: string) => void;
  onChooseTemplate: () => void;
}) {
  const searchId = useId();
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const filtered = q !== '' || sector !== '' || situation !== '';
  const runs = useInfiniteQuery({ ...processesQuery({ q, sector, situation }), placeholderData: keepPreviousData });
  const assignees = useQuery(assigneesQuery());
  const list = loadedProcesses(runs.data);
  const eligible = eligibleIds(assignees.data);
  const searching = runs.isPlaceholderData || search.trim() !== q;
  // A situação é a do momento da leitura, a mesma para todas as linhas.
  const [lastRead, setLastRead] = useState(() => Date.now());
  if (runs.dataUpdatedAt > lastRead) setLastRead(runs.dataUpdatedAt);
  const now = runs.dataUpdatedAt || lastRead;

  return (
    <>
      <div className="toolbar p-toolbar">
        <label className="search-wrap" htmlFor={searchId}>
          <Icon name="search" size={18} />
          <span className="sr-only">Buscar processos</span>
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={SEARCH_MAX}
            placeholder="Buscar por processo, referência ou modelo…"
            autoComplete="off"
          />
        </label>
        <SectorSelect catalog={catalog} value={sector} onChange={onSector} />
        <select aria-label="Filtrar situação" value={situation} onChange={(event) => onSituation(event.target.value)}>
          <option value="">Todas as situações</option>
          {SITUATION_FILTERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {filtered && !runs.isPending && searching && (
        <p className="search-status" role="status">
          Buscando…
        </p>
      )}
      {runs.isRefetchError && <ErrorNotice error={runs.error} />}
      {runs.isPending ? (
        <LoadingState label="Carregando processos…" />
      ) : runs.isError && !runs.data ? (
        <ErrorState error={runs.error} onRetry={() => void runs.refetch()} retrying={runs.isFetching} />
      ) : list.length === 0 ? (
        q || situation ? (
          <EmptyState title="Nenhum processo encontrado." icon="search">
            Confira o texto da busca ou mude os filtros.
          </EmptyState>
        ) : sector ? (
          <EmptyState title="Nenhum processo neste setor." icon="search">
            Escolha outro setor ou todos os setores.
          </EmptyState>
        ) : (
          <section className="panel p-empty">
            <h2>Comece pelo seu primeiro processo</h2>
            <p>Os modelos já estão incluídos. Escolha um, dê um nome e acompanhe as etapas reais da empresa.</p>
            <button type="button" className="button primary" onClick={onChooseTemplate}>
              Escolher um modelo
            </button>
          </section>
        )
      ) : (
        <>
          <div className="p-run-table" tabIndex={0} role="region" aria-label="Tabela de processos">
            <table>
              <thead>
                <tr>
                  <th scope="col">Processo / referência</th>
                  <th scope="col">Responsáveis</th>
                  <th scope="col">Próximo prazo</th>
                  <th scope="col">Progresso</th>
                  <th scope="col">Situação</th>
                  <th scope="col">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((run) => {
                  const { done, total, nextDue, owners } = runOverview(run, assignees.data);
                  const situation = processSituation(run.steps, eligible, now);
                  return (
                    <tr key={run.id}>
                      <td>
                        <strong>{run.title}</strong>
                        <small>
                          {run.sector} · {run.reference || run.templateName}
                        </small>
                      </td>
                      <td>{owners.join(', ') || 'Etapas concluídas'}</td>
                      <td>{nextDue ? formatDateTime(nextDue) : 'Sem prazo definido'}</td>
                      <td>
                        <strong>
                          {done}/{total}
                        </strong>
                        <progress max={total} value={done} aria-label={`Etapas concluídas de ${run.title}`} />
                      </td>
                      <td>
                        <span className={`chip ${situation.tone}`}>{situation.label}</span>
                      </td>
                      <td>
                        <Link className="button secondary" to={`/processes/${run.id}`} aria-label={`Abrir ${run.title}`}>
                          Abrir
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <LoadMore hasNextPage={runs.hasNextPage} isFetchingNextPage={runs.isFetchingNextPage} fetchNextPage={runs.fetchNextPage} error={runs.isFetchNextPageError ? runs.error : null} />
        </>
      )}
    </>
  );
}
