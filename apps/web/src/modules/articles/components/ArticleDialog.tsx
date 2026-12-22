import { Dialog } from '../../../components/Dialog.tsx';
import { Icon, iconNameOf } from '../../../components/Icon.tsx';
import type { Article } from '../api.ts';

/** A leitura de um artigo: introdução e seções, cada uma com parágrafo ou lista numerada. Só texto, nada de HTML. */
export function ArticleDialog({ article, onClose }: { article: Article; onClose: () => void }) {
  return (
    <Dialog title={article.title} subtitle={`${article.category} · ${article.minutes} min de leitura`} onClose={onClose} className="article-modal">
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
      </article>
    </Dialog>
  );
}
