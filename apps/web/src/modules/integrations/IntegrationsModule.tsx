import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { IntegrationsPage } from './pages/IntegrationsPage.tsx';

/**
 * Integrações (`/integrations`, F04; `docs/spec/auvo-atendimentos.md`). Carregado sob demanda pela rota do módulo, que
 * já conferiu `integrations:view`. Configurar e sincronizar dependem de `integrations:edit`.
 */
export function IntegrationsModule() {
  const { me } = useShell();
  return (
    <Routes>
      <Route index element={<IntegrationsPage me={me} />} />
      <Route path="*" element={<Navigate to="/integrations" replace />} />
    </Routes>
  );
}
