import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { articlesKeys, deleteArticle, type Article } from '../api.ts';

/** Confirmação da exclusão definitiva (RF-74). */
export function DeleteArticleDialog({ article, onClose, onDeleted }: { article: Article; onClose: () => void; onDeleted: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteArticle(article.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: articlesKeys.all });
      onDeleted();
    },
  });
  return (
    <Dialog
      title="Excluir artigo"
      subtitle={article.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            Manter artigo
          </button>
          <button type="button" className="button danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Excluindo…' : 'Excluir de vez'}
          </button>
        </>
      }
    >
      <p>O texto é apagado e não pode ser recuperado.{article.active && ' Para só tirar do ar, volte e use "Desativar".'}</p>
      {remove.isError && <ErrorNotice error={remove.error} />}
    </Dialog>
  );
}
