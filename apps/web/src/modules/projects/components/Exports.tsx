import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { ErrorState, LoadMore } from '../../../components/States.tsx';
import { downloadBlob } from '../../../lib/download.ts';
import { formatDateTime } from '../../../lib/format.ts';
import { CatalogTable } from '../../catalog/components/parts.tsx';
import { exportProject, exportsQuery, projectsKeys, type ExportTarget, type ProjectExport } from '../api.ts';

const TARGETS: readonly { body: ExportTarget; label: string }[] = [
  { body: { format: 'pdf', tier: 'gold' }, label: 'PDF Gold' },
  { body: { format: 'pdf', tier: 'premium' }, label: 'PDF Premium' },
  { body: { format: 'xlsx', tier: 'gold' }, label: 'Excel Gold' },
  { body: { format: 'xlsx', tier: 'premium' }, label: 'Excel Premium' },
];
/** O Excel com os dois pacotes, das versões até a 0.15, só existe no histórico. */
const labelOf = ({ tier, format }: Pick<ProjectExport, 'tier' | 'format'>) => TARGETS.find(({ body }) => body.tier === tier && body.format === format)?.label ?? 'Excel interno';

export const useExport = (projectId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ExportTarget) => exportProject(projectId, body),
    onSuccess: ({ fileName, blob }) => {
      downloadBlob(fileName, blob);
      void queryClient.invalidateQueries({ queryKey: projectsKeys.exports(projectId) });
    },
  });
};

/** Os documentos. O menu fecha com Esc, ao sair dele e ao escolher; o foco volta ao botão. */
export function ExportMenu({ disabled, run, reasonId }: { disabled: boolean; run: ReturnType<typeof useExport>; reasonId: string | undefined }) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const shown = open && !disabled;
  return (
    <div
      className="project-export"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !shown) return;
        setOpen(false);
        button.current?.focus();
      }}
    >
      <button ref={button} type="button" className="button secondary" aria-expanded={shown} aria-controls={shown ? menuId : undefined} aria-describedby={reasonId} disabled={disabled || run.isPending} onClick={() => setOpen(!shown)}>
        {run.isPending ? 'Gerando…' : 'Exportar'}
      </button>
      {shown && (
        <div id={menuId} className="project-export-menu" role="group" aria-label="Documentos">
          {TARGETS.map(({ body, label }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                button.current?.focus();
                setOpen(false);
                run.mutate(body);
              }}
            >
              {label}
              {body.format === 'xlsx' && <small>Não enviar ao cliente</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** RF-127. O arquivo não é guardado: para tê-lo de novo, exporta-se outra vez. */
export function ExportsList({ projectId, revision }: { projectId: string; revision: number }) {
  const exports = useInfiniteQuery(exportsQuery(projectId));
  const list = exports.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <section className="project-section">
      <h2 className="catalog-heading">Exportações feitas</h2>
      {exports.isError && !exports.data ? (
        <ErrorState error={exports.error} onRetry={() => void exports.refetch()} retrying={exports.isFetching} />
      ) : list.length === 0 ? (
        <p className="project-hint">{exports.isPending ? 'Carregando…' : 'Nenhuma ainda.'}</p>
      ) : (
        <>
          {exports.isRefetchError && <ErrorNotice error={exports.error} />}
          <CatalogTable caption="Exportações feitas" head={['Documento', 'Tipo', 'Exportado por', 'Data']}>
            {list.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.documentNumber}
                  {item.projectRevision < revision && <small>O projeto mudou depois</small>}
                </td>
                <td>{labelOf(item)}</td>
                <td>{item.createdByName ?? 'Usuário removido'}</td>
                <td>{formatDateTime(item.createdAt)}</td>
              </tr>
            ))}
          </CatalogTable>
          <LoadMore hasNextPage={exports.hasNextPage} isFetchingNextPage={exports.isFetchingNextPage} fetchNextPage={exports.fetchNextPage} error={exports.isFetchNextPageError ? exports.error : null} />
        </>
      )}
    </section>
  );
}
