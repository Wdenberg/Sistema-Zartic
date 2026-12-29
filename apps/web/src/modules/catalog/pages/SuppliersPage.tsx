import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { ConfirmDialog } from '../../projects/components/parts.tsx';
import { catalogKeys, deleteSupplier, suppliersQuery, type Supplier } from '../api.ts';
import { formatCnpj } from '../catalog.ts';
import { BulkBar, PickCell, useSelection } from '../components/bulk.tsx';
import { ActiveChip, CatalogHead, CatalogTable, Flash } from '../components/parts.tsx';
import { SupplierFormDialog } from '../components/SupplierFormDialog.tsx';

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** RF-101. A lista vem inteira (são poucos), e a busca é na tela. */
export function SuppliersPage({ canEdit }: { canEdit: boolean }) {
  const searchId = useId();
  const queryClient = useQueryClient();
  const suppliers = useQuery(suppliersQuery());
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<{ supplier: Supplier | null } | null>(null);
  const [deleting, setDeleting] = useState<Supplier | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const term = plain(search.trim());
  const code = term.replace(/[./-]/g, '');
  const list = (suppliers.data ?? []).filter((s) => plain(s.name).includes(term) || s.code.includes(term) || (code !== '' && s.document?.toLowerCase().includes(code)));
  const selection = useSelection(term);
  const show = (supplier: Supplier | null) => {
    setFlash(null);
    setOpen({ supplier });
  };

  return (
    <>
      <CatalogHead
        subtitle="Quem vende os produtos. Um fornecedor desativado fica no histórico e sai dos projetos novos."
        actions={
          canEdit && (
            <>
              <Link className="button secondary" to="/catalog/importar-tabela">
                Importar planilha
              </Link>
              <button type="button" className="button primary" onClick={() => show(null)}>
                <Icon name="plus" size={15} /> Novo fornecedor
              </button>
            </>
          )
        }
      />
      <Flash>{flash}</Flash>
      {suppliers.isRefetchError && <ErrorNotice error={suppliers.error} />}
      {suppliers.isPending ? (
        <LoadingState label="Carregando fornecedores…" />
      ) : !suppliers.data ? (
        <ErrorState error={suppliers.error} onRetry={() => void suppliers.refetch()} retrying={suppliers.isFetching} />
      ) : suppliers.data.length === 0 ? (
        <EmptyState title="Nenhum fornecedor ainda." icon="building">
          {canEdit ? 'Cadastre o primeiro para incluir preços nos produtos.' : 'Ainda não há fornecedores cadastrados.'}
        </EmptyState>
      ) : (
        <>
          <div className="toolbar">
            <label className="search-wrap" htmlFor={searchId}>
              <Icon name="search" size={18} />
              <span className="sr-only">Buscar fornecedores</span>
              <input id={searchId} type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120} placeholder="Buscar por nome, código ou CNPJ…" autoComplete="off" />
            </label>
          </div>
          {list.length === 0 ? (
            <EmptyState title="Nenhum fornecedor encontrado." icon="search">
              Confira a busca.
            </EmptyState>
          ) : (
            <>
              {canEdit && <BulkBar kind="suppliers" selection={selection} loadIds={async () => list.map((s) => s.id)} onDone={setFlash} />}
              <CatalogTable caption="Fornecedores" head={[...(canEdit ? [<span className="sr-only">Marcar</span>] : []), 'Código', 'Fornecedor', 'CNPJ', 'Situação', ...(canEdit ? [<span className="sr-only">Ações</span>] : [])]}>
                {list.map((supplier) => (
                  <tr key={supplier.id}>
                    {canEdit && <PickCell selection={selection} id={supplier.id} name={supplier.name} />}
                    <td>{supplier.code}</td>
                    <td>
                      <strong>{supplier.name}</strong>
                    </td>
                    <td>{supplier.document ? formatCnpj(supplier.document) : '—'}</td>
                    <td>
                      <ActiveChip active={supplier.active} />
                    </td>
                    {canEdit && (
                      <td>
                        <div className="catalog-actions">
                          <button type="button" className="button secondary" aria-label={`Editar ${supplier.name}`} onClick={() => show(supplier)}>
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
        </>
      )}
      {open && (
        <SupplierFormDialog
          supplier={open.supplier}
          onDelete={() => {
            setDeleting(open.supplier);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
          onSaved={(supplier) => {
            setFlash(`Fornecedor ${supplier.name} salvo${open.supplier ? '' : ` com o código ${supplier.code}`}.`);
            setOpen(null);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Excluir o fornecedor ${deleting.name}?`}
          confirmLabel="Excluir fornecedor"
          danger
          action={() => deleteSupplier(deleting.id)}
          onDone={() => {
            void queryClient.invalidateQueries({ queryKey: catalogKeys.all });
            setFlash(`Fornecedor ${deleting.name} excluído.`);
            selection.clear();
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        >
          {deleting.offersCount > 0 &&
            `${deleting.offersCount === 1 ? 'O custo que ele tem em 1 produto e o histórico também serão excluídos' : `Os custos que ele tem em ${deleting.offersCount.toLocaleString('pt-BR')} produtos e o histórico também serão excluídos`}. Os produtos ficam no catálogo. `}
          Não dá para desfazer. Quem já está em algum projeto não pode ser excluído, só desativado.
        </ConfirmDialog>
      )}
    </>
  );
}
