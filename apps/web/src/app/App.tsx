import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { InvitePage } from '../auth/InvitePage.tsx';
import { LoginPage } from '../auth/LoginPage.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { LegacyRoute } from './LegacyRoute.tsx';
import { ModuleRoute } from './ModuleRoute.tsx';
import { createQueryClient } from './query-client.ts';
import { isMigrated, MODULE_IDS } from './routes.ts';
import { SessionGate } from './SessionGate.tsx';

// Um chunk por módulo migrado, carregado só quando a rota abre (ADR-013 §2.6).
const AdminModule = lazy(() => import('../modules/admin/AdminModule.tsx').then((module) => ({ default: module.AdminModule })));
const CustomersModule = lazy(() =>
  import('../modules/customers/CustomersModule.tsx').then((module) => ({ default: module.CustomersModule })),
);
const OperationsModule = lazy(() =>
  import('../modules/operations/OperationsModule.tsx').then((module) => ({ default: module.OperationsModule })),
);
const ReportsModule = lazy(() => import('../modules/reports/ReportsModule.tsx').then((module) => ({ default: module.ReportsModule })));
const ProcessesModule = lazy(() =>
  import('../modules/processes/ProcessesModule.tsx').then((module) => ({ default: module.ProcessesModule })),
);
const RecruitmentModule = lazy(() =>
  import('../modules/recruitment/RecruitmentModule.tsx').then((module) => ({ default: module.RecruitmentModule })),
);
const IntegrationsModule = lazy(() =>
  import('../modules/integrations/IntegrationsModule.tsx').then((module) => ({ default: module.IntegrationsModule })),
);

/**
 * Rotas do app (ADR-013 §2.6), as mesmas do `routes.ts`, que o proxy confere:
 * - `/login` e `/convite`, sem sessão;
 * - com sessão (`SessionGate`, que desenha o shell): `/`, com as telas legadas em `/#/<módulo>` (`LegacyRoute`), e os
 *   módulos migrados em `/<módulo>/*` (`ModuleRoute`);
 * - `/<módulo>` ainda não migrado vai para a tela legada (`/#/<módulo>`).
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/convite" element={<InvitePage />} />
      <Route element={<SessionGate />}>
        <Route index element={<LegacyRoute />} />
        <Route
          path="admin/*"
          element={
            <ModuleRoute id="admin">
              <AdminModule />
            </ModuleRoute>
          }
        />
        <Route
          path="customers/*"
          element={
            <ModuleRoute id="customers">
              <CustomersModule />
            </ModuleRoute>
          }
        />
        <Route
          path="records/*"
          element={
            <ModuleRoute id="records">
              <OperationsModule />
            </ModuleRoute>
          }
        />
        <Route
          path="reports/*"
          element={
            <ModuleRoute id="reports">
              <ReportsModule />
            </ModuleRoute>
          }
        />
        <Route
          path="processes/*"
          element={
            <ModuleRoute id="processes">
              <ProcessesModule />
            </ModuleRoute>
          }
        />
        <Route
          path="recruitment/*"
          element={
            <ModuleRoute id="recruitment">
              <RecruitmentModule />
            </ModuleRoute>
          }
        />
        <Route
          path="integrations/*"
          element={
            <ModuleRoute id="integrations">
              <IntegrationsModule />
            </ModuleRoute>
          }
        />
      </Route>
      {MODULE_IDS.filter((id) => !isMigrated(id)).map((id) => (
        <Route key={id} path={`/${id}/*`} element={<Navigate to={`/#/${id}`} replace />} />
      ))}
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
