import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { AuditPage } from './pages/AuditPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';

/**
 * Administração (`/admin`, F04 piloto; `docs/spec/identidade.md`). Carregada sob demanda pela rota do módulo, que já
 * conferiu `admin:view`. As ações de edição dependem de `admin:edit` em cada tela.
 * - `/admin`: usuários e permissões;
 * - `/admin/auditoria`: histórico de alterações (trilha de auditoria).
 */
export function AdminModule() {
  const { me } = useShell();
  return (
    <Routes>
      <Route index element={<UsersPage me={me} />} />
      <Route path="auditoria" element={<AuditPage />} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
