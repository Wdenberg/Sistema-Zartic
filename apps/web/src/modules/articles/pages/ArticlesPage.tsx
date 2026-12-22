import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Icon, iconNameOf } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { articlesQuery, matchesArticle, type Article } from '../api.ts';
import { ArticleDialog } from '../components/ArticleDialog.tsx';

export const ARTICLE_NOT_FOUND = 'Artigo não encontrado.';

/**
 * Artigos 360 (`/articles`, RF-70). A busca filtra no navegador os poucos artigos fixos que a API entrega e não vai
 * para a URL. Cada artigo abre em `/articles/<id>` (o id é do conteúdo, não de uma pessoa), para o link poder ser
 * compartilhado com a equipe.
 */
export function ArticlesPage() {
  const searchId = useId();
  const navigate = useNavigate();
  const { id } = useParams();
  const [search, setSearch] = useState('');
  const articles = useQuery(articlesQuery());
  const found = (articles.data ?? []).filter((article) => matchesArticle(article, search));
  const opened = id ? articles.data?.find((article) => article.id === id) : undefined;

  return (
    <section>
      <PageHead eyebrow="CONHECIMENTO QUE CONECTA" title="Artigos 360" subtitle="Base interna de orientações para apoiar a equipe e o atendimento." />
      <div className="toolbar">
        <label className="search-wrap" htmlFor={searchId}>
          <Icon name="search" size={18} />
          <span className="sr-only">Pesquisar artigos</span>
          <input
            id={searchId}
            type="search"
            value={search}
            maxLength={100}
            placeholder="Buscar orientação por tema..."
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {/* A lista muda a cada tecla: o resultado da busca é anunciado a quem usa leitor de tela. */}
      <p className="sr-only" role="status">
        {search.trim() && articles.data ? (found.length === 1 ? '1 artigo encontrado.' : `${found.length} artigos encontrados.`) : ''}
      </p>
      {id && articles.data && !opened && (
        <div className="notice" role="alert">
          <Icon name="info" size={17} />
          <span>{ARTICLE_NOT_FOUND} Escolha um dos artigos abaixo.</span>
        </div>
      )}
      {articles.isPending ? (
        <LoadingState label="Carregando os artigos…" />
      ) : articles.isError ? (
        <ErrorState error={articles.error} onRetry={() => void articles.refetch()} retrying={articles.isFetching} />
      ) : articles.data.length === 0 ? (
        <EmptyState title="Nenhum artigo publicado." icon="book" />
      ) : found.length === 0 ? (
        <EmptyState title="Nenhum artigo encontrado." icon="search">
          Ajuste a busca.
        </EmptyState>
      ) : (
        <div className="article-library">
          <div className="article-grid">
            {found.map((article) => (
              <ArticleCard key={article.id} article={article} />
            ))}
          </div>
        </div>
      )}
      {opened && <ArticleDialog article={opened} onClose={() => void navigate('/articles')} />}
    </section>
  );
}

function ArticleCard({ article }: { article: Article }) {
  return (
    <Link to={`/articles/${encodeURIComponent(article.id)}`} className="article-card">
      <div className={article.color ? `article-art ${article.color}` : 'article-art'}>
        <Icon name={iconNameOf(article.icon, 'book')} size={42} />
      </div>
      <div className="article-body">
        <span className="article-category">{article.category}</span>
        <h3>{article.title}</h3>
        <p>{article.summary}</p>
        <div className="article-foot">
          <span>{article.minutes} min de leitura</span>
          <Icon name="arrow" size={14} />
        </div>
      </div>
    </Link>
  );
}
