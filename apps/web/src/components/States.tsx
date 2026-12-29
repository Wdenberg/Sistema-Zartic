import type { ReactNode } from 'react';
import { ErrorNotice } from './ErrorNotice.tsx';
import { Icon, type IconName } from './Icon.tsx';

/**
 * Estados das telas (ADR-013 §2.11): carregando, vazio, erro com nova tentativa e "carregar mais" das listas por
 * cursor. Toda tela que lê da API mostra um deles enquanto não tem o que listar.
 */

export function LoadingState({ label }: { label: string }) {
  return (
    <p className="state-loading" role="status">
      {label}
    </p>
  );
}

export function EmptyState({ title, children, icon = 'info' }: { title: string; children?: ReactNode; icon?: IconName }) {
  return (
    <div className="empty">
      <Icon name={icon} size={30} />
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

/** Falha ao ler: a mensagem da API (com o código em "Detalhes") e o botão de nova tentativa. */
export function ErrorState({ error, onRetry, retrying }: { error: unknown; onRetry: () => void; retrying: boolean }) {
  return (
    <ErrorNotice error={error}>
      <button type="button" className="button secondary" disabled={retrying} onClick={onRetry}>
        {retrying ? 'Tentando…' : 'Tentar novamente'}
      </button>
    </ErrorNotice>
  );
}

/**
 * "Carregar mais" de uma lista paginada por cursor (`useInfiniteQuery`): some na última página. Falha ao buscar a
 * página seguinte mostra o aviso aqui, sem apagar o que já foi carregado.
 */
export function LoadMore({
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  error,
}: {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
  error: unknown;
}) {
  if (!hasNextPage) return null;
  return (
    <div className="load-more">
      {error ? <ErrorNotice error={error} /> : null}
      <button type="button" className="button secondary" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
        {isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
      </button>
    </div>
  );
}
