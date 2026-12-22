import { Navigate, Route, Routes, useParams } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { uuidOrNull } from '../../lib/uuid.ts';
import { ProcessDetailPage } from './pages/ProcessDetailPage.tsx';
import { ProcessesPage } from './pages/ProcessesPage.tsx';

/**
 * Processos e prazos (`/processes`, F04; `docs/spec/processos.md`). Carregado sob demanda pela rota do módulo, que já
 * conferiu `processes:view`. Criar processo e alterar etapa dependem de `processes:edit` e, nos processos de DP, de
 * `peopleProcesses` (RN-47), como na API.
 */
export function ProcessesModule() {
  const { me } = useShell();
  return (
    <Routes>
      <Route index element={<ProcessesPage me={me} />} />
      <Route path=":id" element={<DetailRoute />} />
      <Route path="*" element={<Navigate to="/processes" replace />} />
    </Routes>
  );
}

/** Só UUID no endereço: outro valor volta para a lista, sem ir à API. */
function DetailRoute() {
  const { me } = useShell();
  const id = uuidOrNull(useParams().id ?? '');
  return id ? <ProcessDetailPage key={id} me={me} id={id} /> : <Navigate to="/processes" replace />;
}
