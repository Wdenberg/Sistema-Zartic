import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { hasScope, type Me } from '../../../auth/session.ts';
import { Icon, iconNameOf } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { articlesQuery, matchesArticle, type Article } from '../api.ts';
import { ArticleDialog } from '../components/ArticleDialog.tsx';
import { ArticleFormDialog } from '../components/ArticleFormDialog.tsx';
import { DeleteArticleDialog } from '../components/DeleteArticleDialog.tsx';

type Status = 'active' | 'inactive' | 'all';

export const ARTICLE_NOT_FOUND = 'Artigo não encontrado.';

/**
 * Artigos 360 (`/articles`, RF-70). A busca filtra no navegador os artigos que a API entrega (até 200) e não vai
 * para a URL. Cada artigo abre em `/articles/<id>` (o id é do conteúdo, não de uma pessoa), para o link poder ser
 * compartilhado com a equipe. Com `articles:edit`, a lista traz também os desativados, filtrados aqui pela situação, e
 * aparecem as ações de criar, editar, desativar e excluir.
 */
export function ArticlesPage({ me }: { me: Me }) {
  const canEdit = hasScope(me.scopes, 'articles', 'edit');
  const searchId = useId();
  const navigate = useNavigate();
  const { id } = useParams();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status>('active');
  const [open, setOpen] = useState<'new' | 'edit' | 'delete' | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const articles = useQuery(articlesQuery(canEdit));
  const listed = (articles.data ?? []).filter((article) => status === 'all' || article.active === (status === 'active'));
  const found = listed.filter((article) => matchesArticle(article, search));
  const opened = id ? articles.data?.find((article) => article.id === id) : undefined;

  /** Terminou uma ação: fecha as janelas, volta à lista e avisa. */
  function done(message: string) {
    setOpen(null);
    setFlash(message);
    if (id) void navigate('/articles');
  }

  return (
    <section>
      <PageHead
        eyebrow="CONHECIMENTO QUE CONECTA"
        title="Artigos 360"
        subtitle="Base interna de orientações para apoiar a equipe e o atendimento."
        actions={
          canEdit && (
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setFlash(null);
                setOpen('new');
              }}
            >
              <Icon name="plus" size={15} /> Novo artigo
            </button>
          )
        }
      />
      {flash && (
        <div className="notice blue" role="status">
          <Icon name="circlecheck" size={17} />
          <span>{flash}</span>
        </div>
      )}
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
        {canEdit && (
          <label className="toolbar-field">
            <span>Situação</span>
            <select value={status} onChange={(event) => setStatus(event.target.value as Status)}>
              <option value="active">Ativos</option>
              <option value="inactive">Desativados</option>
              <option value="all">Todos</option>
            </select>
          </label>
        )}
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
      ) : listed.length === 0 ? (
        <EmptyState title={status === 'inactive' ? 'Nenhum artigo desativado.' : 'Nenhum artigo publicado.'} icon="book" />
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
      {opened && !open && (
        <ArticleDialog
          article={opened}
          editing={
            canEdit
              ? {
                  onEdit: () => setOpen('edit'),
                  onDelete: () => setOpen('delete'),
                  onToggled: ({ title, active }) => done(active ? `Artigo "${title}" reativado.` : `Artigo "${title}" desativado. Ele continua na situação "Desativados".`),
                }
              : undefined
          }
          onClose={() => void navigate('/articles')}
        />
      )}
      {open === 'new' && (
        <ArticleFormDialog
          article={null}
          onClose={() => setOpen(null)}
          onSaved={({ title }) => {
            setSearch('');
            setStatus('active');
            done(`Artigo "${title}" criado.`);
          }}
        />
      )}
      {open === 'edit' && opened && (
        <ArticleFormDialog article={opened} onClose={() => setOpen(null)} onSaved={({ title }) => done(`Artigo "${title}" salvo.`)} />
      )}
      {open === 'delete' && opened && (
        <DeleteArticleDialog article={opened} onClose={() => setOpen(null)} onDeleted={() => done(`Artigo "${opened.title}" excluído.`)} />
      )}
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
        <span className="article-category">
          {article.category}
          {!article.active && ' · Desativado'}
        </span>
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
