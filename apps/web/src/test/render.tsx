import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { createQueryClient } from '../app/query-client.ts';

/**
 * Desenha com os provedores do app (React Query com os padrões do ADR-013 §2.5 e o router em memória). Devolve também
 * o `QueryClient`, para conferir o cache.
 */
export function renderAt(path: string, ui: ReactNode, client = createQueryClient()) {
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        {ui}
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

/** Mostra o endereço atual do router, para conferir redirecionamentos, e o `state` da entrada em `data-state`. */
function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location" data-state={JSON.stringify(location.state ?? null)}>
      {`${location.pathname}${location.search}${location.hash}`}
    </output>
  );
}

/** Põe o jsdom num caminho, sem navegar (o listener de fim de sessão não navega a partir de /login). */
export function setBrowserPath(path: string) {
  window.history.replaceState(null, '', path);
}
