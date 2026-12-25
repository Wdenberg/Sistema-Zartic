import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { hasScope } from '../../auth/session.ts';
import { PhotosPage } from './pages/PhotosPage.tsx';
import { ProjectPage } from './pages/ProjectPage.tsx';
import { ProjectsPage } from './pages/ProjectsPage.tsx';

/** Projetos (`/projects`, F11; `docs/spec/catalogo-projetos.md` §7). A rota já conferiu `projects:view`; as ações dependem de `projects:edit`. */
export function ProjectsModule() {
  const { me } = useShell();
  const access = {
    canEdit: hasScope(me.scopes, 'projects', 'edit'),
    /** A busca de clientes da API pede um destes dois. */
    canLinkCustomer: hasScope(me.scopes, 'customers') || hasScope(me.scopes, 'reports'),
  };
  return (
    <Routes>
      <Route index element={<ProjectsPage {...access} />} />
      <Route path=":id" element={<ProjectPage {...access} />} />
      <Route path=":id/fotos" element={<PhotosPage />} />
      <Route path="*" element={<Navigate to="/projects" replace />} />
    </Routes>
  );
}
