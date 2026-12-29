import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { formatMarkup } from '../../../lib/markup.ts';
import { ConfirmDialog } from '../../projects/components/parts.tsx';
import { catalogKeys, deleteMarkupGroup, markupGroupsQuery, type MarkupGroup } from '../api.ts';
import { MarkupFormDialog } from '../components/MarkupFormDialog.tsx';
import { CatalogHead, CatalogTable, Flash } from '../components/parts.tsx';

/** RF-112. Só um markup sem produtos pode ser apagado (RN-137); com produtos, a API recusa e a janela mostra o motivo. */
export function MarkupPage({ canEdit }: { canEdit: boolean }) {
  const queryClient = useQueryClient();
  const groups = useQuery(markupGroupsQuery());
  const [open, setOpen] = useState<{ group: MarkupGroup | null } | null>(null);
  const [deleting, setDeleting] = useState<MarkupGroup | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const show = (group: MarkupGroup | null) => {
    setFlash(null);
    setOpen({ group });
  };

  return (
    <>
      <CatalogHead
        subtitle="Multiplicam o preço do fornecedor para chegar ao valor de venda no projeto."
        actions={
          canEdit && (
            <button type="button" className="button primary" onClick={() => show(null)}>
              <Icon name="plus" size={15} /> Novo markup
            </button>
          )
        }
      />
      <Flash>{flash}</Flash>
      {groups.isRefetchError && <ErrorNotice error={groups.error} />}
      {groups.isPending ? (
        <LoadingState label="Carregando markups…" />
      ) : !groups.data ? (
        <ErrorState error={groups.error} onRetry={() => void groups.refetch()} retrying={groups.isFetching} />
      ) : groups.data.length === 0 ? (
        <EmptyState title="Nenhum markup ainda.">{canEdit ? 'Crie o primeiro e escolha-o no cadastro dos produtos.' : 'Ainda não há markups.'}</EmptyState>
      ) : (
        <CatalogTable caption="Markup" head={['Grupo', 'Markup', 'Produtos', ...(canEdit ? [<span className="sr-only">Ações</span>] : [])]}>
          {groups.data.map((group) => (
            <tr key={group.id}>
              <td>
                <strong>{group.name}</strong>
              </td>
              <td>{formatMarkup(group.markupMillis)}</td>
              <td>{group.productsCount}</td>
              {canEdit && (
                <td>
                  <div className="catalog-actions">
                    <button type="button" className="button secondary" aria-label={`Editar ${group.name}`} onClick={() => show(group)}>
                      Editar
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      aria-label={`Apagar ${group.name}`}
                      onClick={() => {
                        setFlash(null);
                        setDeleting(group);
                      }}
                    >
                      Apagar
                    </button>
                  </div>
                </td>
              )}
            </tr>
          ))}
        </CatalogTable>
      )}
      {open && (
        <MarkupFormDialog
          group={open.group}
          onClose={() => setOpen(null)}
          onSaved={(group) => {
            setFlash(`Markup ${group.name} salvo.`);
            setOpen(null);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Apagar o markup ${deleting.name}?`}
          confirmLabel="Apagar markup"
          danger
          action={() => deleteMarkupGroup(deleting.id)}
          onDone={() => {
            void queryClient.invalidateQueries({ queryKey: catalogKeys.all });
            setFlash(`Markup ${deleting.name} apagado.`);
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        >
          Os projetos existentes guardam o markup de cada item e não mudam.
        </ConfirmDialog>
      )}
    </>
  );
}
