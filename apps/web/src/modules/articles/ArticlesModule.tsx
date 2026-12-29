import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { ArticlesPage } from './pages/ArticlesPage.tsx';

/**
 * Artigos 360 (`/articles`, F04; `docs/spec/artigos-visao-geral.md`). Carregado sob demanda pela rota do módulo, que já
 * conferiu `articles:view`. O artigo aberto fica em `/articles/<id>`.
 */
export function ArticlesModule() {
  const { me } = useShell();
  return (
    <Routes>
      <Route index element={<ArticlesPage me={me} />} />
      <Route path=":id" element={<ArticlesPage me={me} />} />
      <Route path="*" element={<Navigate to="/articles" replace />} />
    </Routes>
  );
}
