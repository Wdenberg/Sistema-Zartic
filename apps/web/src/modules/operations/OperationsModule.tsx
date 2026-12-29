import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { RecordsPage } from './pages/RecordsPage.tsx';

/**
 * Atendimentos (`/records`, F04; `docs/spec/auvo-atendimentos.md`). Carregado sob demanda pela rota do módulo, que já
 * conferiu `records:view`. A consulta da ficha técnica depende de `records:edit` ou `reports:edit`, como na API.
 */
export function OperationsModule() {
  const { me } = useShell();
  return (
    <Routes>
      <Route index element={<RecordsPage me={me} />} />
      <Route path="*" element={<Navigate to="/records" replace />} />
    </Routes>
  );
}
