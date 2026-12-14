import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { InvitePage } from '../auth/InvitePage.tsx';
import { LoginPage } from '../auth/LoginPage.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { createQueryClient } from './query-client.ts';
import { MODULE_IDS } from './routes.ts';
import { SessionGate } from './SessionGate.tsx';

/**
 * Rotas do app (ADR-013 §2.6), as mesmas do `routes.ts`, que o proxy confere:
 * - `/login` e `/convite`, sem sessão;
 * - `/`: bootstrap da sessão e shell, com as telas legadas em `/#/<módulo>`;
 * - `/<módulo>`: nenhum módulo migrou ainda, então vai para a tela legada (`/#/<módulo>`). A F04 de cada módulo troca
 *   este redirecionamento pela rota em React e passa a redirecionar o `/#/<módulo>` antigo para ela.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/convite" element={<InvitePage />} />
      {MODULE_IDS.map((id) => (
        <Route key={id} path={`/${id}/*`} element={<Navigate to={`/#/${id}`} replace />} />
      ))}
      <Route path="/" element={<SessionGate />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
