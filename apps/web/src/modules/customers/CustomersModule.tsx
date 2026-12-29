import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { CustomersPage } from './pages/CustomersPage.tsx';

/**
 * Clientes (`/customers`, F04; `docs/spec/clientes.md`). Carregado sob demanda pela rota do módulo, que já conferiu
 * `customers:view`. Cadastro e importação dependem de `customers:edit`.
 */
export function CustomersModule() {
  const { me } = useShell();
  return (
    <Routes>
      <Route index element={<CustomersPage me={me} />} />
      <Route path="*" element={<Navigate to="/customers" replace />} />
    </Routes>
  );
}
