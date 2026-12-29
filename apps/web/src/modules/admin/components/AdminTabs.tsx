import { NavLink } from 'react-router';

const tabClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'tab active' : 'tab');

/** Abas da Administração: usuários e a trilha de auditoria (sub-rotas de `/admin`). */
export function AdminTabs() {
  return (
    <nav className="tabs" aria-label="Administração">
      <NavLink end to="/admin" className={tabClass}>
        Usuários e permissões
      </NavLink>
      <NavLink to="/admin/auditoria" className={tabClass}>
        Histórico de alterações
      </NavLink>
    </nav>
  );
}
