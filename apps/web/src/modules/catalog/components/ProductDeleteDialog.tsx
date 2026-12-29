import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '../../projects/components/parts.tsx';
import { catalogKeys, deleteProduct, type Product } from '../api.ts';

/** RN-104. Em algum projeto, a API recusa e a janela mostra o motivo. */
export function ProductDeleteDialog({ product, onClose, onDeleted }: { product: Product; onClose: () => void; onDeleted: () => void }) {
  const queryClient = useQueryClient();
  return (
    <ConfirmDialog
      title={`Excluir o produto ${product.name}?`}
      confirmLabel="Excluir produto"
      danger
      action={() => deleteProduct(product.id)}
      onDone={() => {
        onDeleted();
        // Este produto não existe mais: só o resto do Catálogo é relido.
        void queryClient.invalidateQueries({ queryKey: catalogKeys.all, predicate: ({ queryKey }) => !queryKey.includes(product.id) });
      }}
      onClose={onClose}
    >
      {product.offers.length > 0 && 'Os custos dele em todos os fornecedores e o histórico também serão excluídos. '}
      Não dá para desfazer. Um produto que já está em algum projeto não pode ser excluído, só desativado.
    </ConfirmDialog>
  );
}
