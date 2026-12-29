import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { ReportsPage } from './pages/ReportsPage.tsx';

/**
 * Relatórios técnicos (`/reports`, F04; `docs/spec/relatorios.md`). Carregado sob demanda pela rota do módulo, que já
 * conferiu `reports:view`. Revisão das fichas e notas do período dependem de `reports:edit`, como na API.
 */
export function ReportsModule() {
  const { me } = useShell();
  return (
    <Routes>
      <Route index element={<ReportsPage me={me} />} />
      <Route path="*" element={<Navigate to="/reports" replace />} />
    </Routes>
  );
}
