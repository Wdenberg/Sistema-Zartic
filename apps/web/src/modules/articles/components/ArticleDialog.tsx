import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Dialog } from '../../../components/Dialog.tsx';
import { Icon, iconNameOf } from '../../../components/Icon.tsx';
import { ArticleFiles } from './ArticleFiles.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { articlesKeys, updateArticle, type Article } from '../api.ts';

/** O que quem tem `articles:edit` faz a partir do artigo aberto. */
export type ArticleEditing = { onEdit: () => void; onDelete: () => void; onToggled: (article: Article) => void };

/**
 * A leitura de um artigo: introdução e seções, cada uma com parágrafo ou lista numerada. Só texto, nada de HTML. Com
 * `editing`, o rodapé tem editar, desativar ou reativar (na hora, porque dá para desfazer) e excluir (com confirmação).
 */
export function ArticleDialog({ article, editing, onClose }: { article: Article; editing?: ArticleEditing | undefined; onClose: () => void }) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: articlesKeys.all });
  const toggle = useMutation({
    mutationFn: () => updateArticle(article.id, { revision: article.revision, active: !article.active }),
    onSuccess: (saved) => {
      void refresh();
      editing?.onToggled(saved);
    },
  });
  return (
    <Dialog
      title={article.title}
      subtitle={`${article.category} · ${article.minutes} min de leitura${article.active ? '' : ' · Desativado'}`}
      onClose={onClose}
      className="article-modal"
      footer={
        editing && (
          <>
            <button type="button" className="button danger" onClick={editing.onDelete}>
              Excluir
            </button>
            <button type="button" className="button secondary" disabled={toggle.isPending} onClick={() => toggle.mutate()}>
              {article.active ? 'Desativar' : 'Reativar'}
            </button>
            <button type="button" className="button primary" onClick={editing.onEdit}>
              Editar
            </button>
          </>
        )
      }
    >
      {toggle.isError && (
        <MutationError
          error={toggle.error}
          onReload={() => void refresh().then(() => toggle.reset())}
          conflictHint="Recarregue para ver a versão atual do artigo e tente de novo."
        />
      )}
      <article className="article-reading">
        <div className={article.color ? `article-art ${article.color}` : 'article-art'}>
          <Icon name={iconNameOf(article.icon, 'book')} size={50} />
        </div>
        <p className="intro">{article.intro}</p>
        {article.sections.map((section, index) => (
          <section key={`${section.title}-${index}`}>
            <h3>{section.title}</h3>
            {'items' in section ? (
              <ol>
                {section.items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ol>
            ) : (
              <p>{section.text}</p>
            )}
          </section>
        ))}
        <ArticleFiles article={article} />
      </article>
    </Dialog>
  );
}
