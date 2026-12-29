import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { catalogKeys, categoriesQuery, updateCategory, type Category } from '../api.ts';
import { moveCategory } from '../catalog.ts';
import { BulkBar, PickCell, useSelection } from '../components/bulk.tsx';
import { CategoryFormDialog } from '../components/CategoryFormDialog.tsx';
import { ActiveChip, CatalogHead, CatalogTable, Flash } from '../components/parts.tsx';

/**
 * RF-102. A ordem é a da grade do projeto e da proposta. Reordenar é por botões, que funcionam igual com mouse, toque e
 * teclado; a nova posição é anunciada, e o foco fica no botão.
 */
export function CategoriesPage({ canEdit }: { canEdit: boolean }) {
  const queryClient = useQueryClient();
  const categories = useQuery(categoriesQuery());
  const [open, setOpen] = useState<{ category: Category | null } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const list = categories.data ?? [];
  const selection = useSelection('');

  const move = useMutation({
    mutationFn: async ({ category, delta }: { category: Category; delta: -1 | 1 }) => {
      for (const change of moveCategory(list, category.id, delta)) {
        await updateCategory(change.category.id, { revision: change.category.revision, sortOrder: change.sortOrder });
      }
    },
    // Falha no meio também relê: a tela mostra a ordem que ficou gravada, e mover de novo a corrige.
    onSettled: () => queryClient.invalidateQueries({ queryKey: catalogKeys.categories }),
    onSuccess: (_, { category, delta }) => setFlash(`${category.name} agora é a ${list.findIndex((c) => c.id === category.id) + delta + 1}ª de ${list.length}.`),
  });

  const show = (category: Category | null) => {
    setFlash(null);
    move.reset();
    setOpen({ category });
  };
  const arrow = (category: Category, delta: -1 | 1, blocked: boolean) => (
    <button
      type="button"
      className="button secondary"
      aria-label={`Mover ${category.name} para ${delta < 0 ? 'cima' : 'baixo'}`}
      // Não usa `disabled`: o foco se perderia ao chegar na ponta.
      aria-disabled={blocked || move.isPending || undefined}
      onClick={() => {
        if (!blocked && !move.isPending) move.mutate({ category, delta });
      }}
    >
      {delta < 0 ? '↑' : '↓'}
    </button>
  );

  return (
    <>
      <CatalogHead
        subtitle="Agrupam os produtos no projeto e na proposta, nesta ordem."
        actions={
          canEdit && (
            <button type="button" className="button primary" onClick={() => show(null)}>
              <Icon name="plus" size={15} /> Nova categoria
            </button>
          )
        }
      />
      <Flash>{flash}</Flash>
      {move.isError && <ErrorNotice error={move.error} />}
      {categories.isRefetchError && <ErrorNotice error={categories.error} />}
      {categories.isPending ? (
        <LoadingState label="Carregando categorias…" />
      ) : !categories.data ? (
        <ErrorState error={categories.error} onRetry={() => void categories.refetch()} retrying={categories.isFetching} />
      ) : list.length === 0 ? (
        <EmptyState title="Nenhuma categoria ainda.">{canEdit ? 'Crie a primeira para cadastrar produtos.' : 'Ainda não há categorias.'}</EmptyState>
      ) : (
        <>
          {canEdit && <BulkBar kind="categories" selection={selection} loadIds={async () => list.map((c) => c.id)} onDone={setFlash} />}
          <CatalogTable caption="Categorias" head={[...(canEdit ? [<span className="sr-only">Marcar</span>] : []), 'Categoria', 'Identificador', 'Situação', ...(canEdit ? [<span className="sr-only">Ações</span>] : [])]}>
            {list.map((category, i) => (
              <tr key={category.id}>
                {canEdit && <PickCell selection={selection} id={category.id} name={category.name} />}
                <td>
                  <strong>{category.name}</strong>
                </td>
                <td>{category.slug}</td>
                <td>
                  <ActiveChip active={category.active} feminine />
                </td>
                {canEdit && (
                  <td>
                    <div className="catalog-actions">
                      {arrow(category, -1, i === 0)}
                      {arrow(category, 1, i === list.length - 1)}
                      <button type="button" className="button secondary" aria-label={`Editar ${category.name}`} onClick={() => show(category)}>
                        Editar
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </CatalogTable>
        </>
      )}
      {open && (
        <CategoryFormDialog
          category={open.category}
          onClose={() => setOpen(null)}
          onSaved={(category) => {
            setFlash(`Categoria ${category.name} salva.`);
            setOpen(null);
          }}
        />
      )}
    </>
  );
}
