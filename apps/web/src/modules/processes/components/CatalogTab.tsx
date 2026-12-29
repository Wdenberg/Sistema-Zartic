import type { UseQueryResult } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Me } from '../../../auth/session.ts';
import { Icon } from '../../../components/Icon.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { canEditSector } from '../access.ts';
import type { ProcessCatalog, ProcessTemplate } from '../api.ts';
import { CreateProcessDialog } from './CreateProcessDialog.tsx';
import { SectorSelect } from './SectorSelect.tsx';
import { TemplateDialog } from './TemplateDialog.tsx';

/** Texto sem acento e em minúsculas, para a busca nos modelos. */
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * Os modelos do catálogo (RF-50). O catálogo é estático e pequeno (vem inteiro da API e muda só com deploy): a busca
 * e o setor filtram na tela, sem ir à API. A busca não vai para a URL.
 */
export function CatalogTab({
  me,
  catalog,
  sector,
  onSector,
}: {
  me: Me;
  catalog: UseQueryResult<ProcessCatalog>;
  sector: string;
  onSector: (sector: string) => void;
}) {
  const navigate = useNavigate();
  const searchId = useId();
  const [search, setSearch] = useState('');
  const [viewing, setViewing] = useState<ProcessTemplate | null>(null);
  const [starting, setStarting] = useState<ProcessTemplate | null>(null);

  const term = fold(search.trim());
  const templates = (catalog.data?.templates ?? []).filter(
    (t) => (!sector || t.sector === sector) && fold(`${t.name} ${t.sector} ${t.trigger}`).includes(term),
  );

  return (
    <>
      <div className="toolbar p-toolbar">
        <label className="search-wrap" htmlFor={searchId}>
          <Icon name="search" size={18} />
          <span className="sr-only">Buscar modelos</span>
          <input id={searchId} type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} placeholder="Buscar modelo ou setor" />
        </label>
        <SectorSelect catalog={catalog.data} value={sector} onChange={onSector} />
      </div>
      {catalog.isPending ? (
        <LoadingState label="Carregando os modelos…" />
      ) : catalog.isError ? (
        <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} retrying={catalog.isFetching} />
      ) : templates.length === 0 ? (
        <EmptyState title="Nenhum modelo encontrado." icon="search">
          Ajuste a busca ou o setor.
        </EmptyState>
      ) : (
        <div className="p-grid">
          {templates.map((t) => (
            <article key={t.id} className="p-template">
              <div className="p-card-top">
                <span>{t.sector}</span>
                <small>{t.id}</small>
              </div>
              <h2>{t.name}</h2>
              <p>Início: {t.trigger}</p>
              <div className="p-card-meta">
                <span>{t.steps.length} etapas</span>
                <span>Responsável a definir</span>
              </div>
              <div className="p-card-actions">
                <button type="button" className="button secondary" onClick={() => setViewing(t)} aria-label={`Ver etapas de ${t.name}`}>
                  Ver etapas
                </button>
                {canEditSector(me.scopes, t.sector) ? (
                  <button type="button" className="button primary" onClick={() => setStarting(t)} aria-label={`Iniciar processo de ${t.name}`}>
                    Iniciar processo
                  </button>
                ) : (
                  <small>Acesso de consulta</small>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {viewing && (
        <TemplateDialog
          template={viewing}
          canStart={canEditSector(me.scopes, viewing.sector)}
          onClose={() => setViewing(null)}
          onStart={() => {
            setStarting(viewing);
            setViewing(null);
          }}
        />
      )}
      {starting && (
        <CreateProcessDialog
          template={starting}
          onClose={() => setStarting(null)}
          onCreated={(process) => void navigate(`/processes/${process.id}`, { state: { created: true } })}
        />
      )}
    </>
  );
}
