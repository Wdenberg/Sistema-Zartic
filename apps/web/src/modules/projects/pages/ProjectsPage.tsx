import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { formatBrl } from '../../../lib/money.ts';
import { useDebouncedValue } from '../../../lib/use-debounced-value.ts';
import { useSearchParam } from '../../../lib/use-search-param.ts';
import { CatalogTable, CheckField, Flash } from '../../catalog/components/parts.tsx';
import { archiveProject, deleteProject, projectsKeys, projectsQuery, type ProjectSummary } from '../api.ts';
import { NewProjectDialog } from '../components/NewProjectDialog.tsx';
import { ConfirmDialog, StatusChip } from '../components/parts.tsx';

const parseStatus = (value: string | null): ProjectSummary['status'] | null => (value === 'draft' || value === 'finalized' ? value : null);

/** RF-120: do atualizado por último ao mais antigo. A busca, texto livre, não vai para a URL (ADR-013 §2.5). */
export function ProjectsPage({ canEdit, canLinkCustomer }: { canEdit: boolean; canLinkCustomer: boolean }) {
  const searchId = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParam] = useSearchParam();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [asking, setAsking] = useState<{ kind: 'delete' | 'archive'; project: ProjectSummary } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const q = useDebouncedValue(search.trim());
  const filters = { q, status: parseStatus(params.get('status')), archived: params.get('archived') === 'true' };
  const projects = useInfiniteQuery({ ...projectsQuery(filters), placeholderData: keepPreviousData });
  const list = projects.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = q !== '' || filters.status !== null || filters.archived;

  function done(message: string) {
    setAsking(null);
    setFlash(message);
    void queryClient.invalidateQueries({ queryKey: projectsKeys.lists });
  }

  return (
    <>
      <PageHead
        eyebrow="CFTV E INFRA"
        title="Projetos"
        subtitle="Monte as propostas Gold e Premium com os preços do catálogo."
        actions={
          canEdit && (
            <button type="button" className="button primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={15} /> Iniciar projeto
            </button>
          )
        }
      />
      <div className="toolbar">
        <label className="search-wrap" htmlFor={searchId}>
          <Icon name="search" size={18} />
          <span className="sr-only">Buscar projetos</span>
          <input id={searchId} type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120} placeholder="Buscar por nome, número ou cliente…" autoComplete="off" />
        </label>
        <label className="toolbar-field">
          <span>Status</span>
          <select value={filters.status ?? ''} onChange={(event) => setParam('status', event.target.value)}>
            <option value="">Todos</option>
            <option value="draft">Rascunho</option>
            <option value="finalized">Finalizado</option>
          </select>
        </label>
        <div className="project-archived">
          <CheckField label="Arquivados" checked={filters.archived} onChange={(on) => setParam('archived', on ? 'true' : '')} />
        </div>
      </div>
      <Flash>{flash}</Flash>
      {!projects.isPending && (projects.isPlaceholderData || search.trim() !== q) && (
        <p className="search-status" role="status">
          Buscando…
        </p>
      )}
      {projects.isRefetchError && <ErrorNotice error={projects.error} />}
      {projects.isPending ? (
        <LoadingState label="Carregando projetos…" />
      ) : projects.isError && !projects.data ? (
        <ErrorState error={projects.error} onRetry={() => void projects.refetch()} retrying={projects.isFetching} />
      ) : list.length === 0 ? (
        filtered ? (
          <EmptyState title="Nenhum projeto encontrado." icon="search">
            Confira a busca e os filtros.
          </EmptyState>
        ) : (
          <EmptyState title="Ainda não há projetos." icon="network">
            {canEdit ? 'Comece pelo nome do projeto e do cliente.' : 'Os projetos da equipe aparecem aqui.'}
          </EmptyState>
        )
      ) : (
        <>
          <CatalogTable caption="Projetos" head={['Número', 'Projeto', 'Status', 'Atualizado em', 'Gold', 'Premium', <span className="sr-only">Ações</span>]}>
            {list.map((project) => (
              <tr key={project.id}>
                <td className="project-nowrap">{project.number}</td>
                <td>
                  <Link className="catalog-link" to={`/projects/${project.id}`} state={{ search: location.search }}>
                    {project.name}
                  </Link>
                  <small>{project.customerName}</small>
                </td>
                <td>
                  <StatusChip project={project} />
                </td>
                <td>{formatDateTime(project.updatedAt)}</td>
                <td className="project-nowrap">{formatBrl(project.subtotalGoldCents)}</td>
                <td className="project-nowrap">{formatBrl(project.subtotalPremiumCents)}</td>
                <td>
                  <div className="catalog-actions">
                    <Link className="button secondary" to={`/projects/${project.id}`} state={{ search: location.search }} aria-label={`Abrir ${project.number}`}>
                      Abrir
                    </Link>
                    {canEdit && project.status === 'draft' && (
                      <button type="button" className="button secondary" aria-label={`Apagar ${project.number}`} onClick={() => setAsking({ kind: 'delete', project })}>
                        Apagar
                      </button>
                    )}
                    {canEdit && project.status === 'finalized' && !project.archivedAt && (
                      <button type="button" className="button secondary" aria-label={`Arquivar ${project.number}`} onClick={() => setAsking({ kind: 'archive', project })}>
                        Arquivar
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </CatalogTable>
          <LoadMore hasNextPage={projects.hasNextPage} isFetchingNextPage={projects.isFetchingNextPage} fetchNextPage={projects.fetchNextPage} error={projects.isFetchNextPageError ? projects.error : null} />
        </>
      )}
      {creating && (
        <NewProjectDialog canLinkCustomer={canLinkCustomer} onClose={() => setCreating(false)} onCreated={(project) => void navigate(`/projects/${project.id}`, { state: { search: location.search } })} />
      )}
      {asking?.kind === 'delete' && (
        <ConfirmDialog
          title={`Apagar o projeto ${asking.project.number}?`}
          confirmLabel="Apagar projeto"
          danger
          action={() => deleteProject(asking.project.id)}
          onDone={() => done(`Projeto ${asking.project.number} apagado.`)}
          onClose={() => setAsking(null)}
        >
          <strong>{asking.project.name}</strong> será apagado com os itens, as fotos e o histórico de exportações. Não dá para desfazer, e o número não será usado de novo.
        </ConfirmDialog>
      )}
      {asking?.kind === 'archive' && (
        <ConfirmDialog
          title={`Arquivar o projeto ${asking.project.number}?`}
          confirmLabel="Arquivar projeto"
          action={() => archiveProject(asking.project.id, asking.project.revision)}
          onDone={() => done(`Projeto ${asking.project.number} arquivado.`)}
          onClose={() => setAsking(null)}
        >
          Ele sai da lista e continua no filtro “Arquivados”. Para trazê-lo de volta, reabra o projeto.
        </ConfirmDialog>
      )}
    </>
  );
}
