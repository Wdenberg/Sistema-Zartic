import { Navigate, Route, Routes } from 'react-router';
import { ArticlesPage } from './pages/ArticlesPage.tsx';

/**
 * Artigos 360 (`/articles`, F04; `docs/spec/artigos-visao-geral.md`). Carregado sob demanda pela rota do módulo, que já
 * conferiu `articles:view`. O artigo aberto fica em `/articles/<id>`.
 */
export function ArticlesModule() {
  return (
    <Routes>
      <Route index element={<ArticlesPage />} />
      <Route path=":id" element={<ArticlesPage />} />
      <Route path="*" element={<Navigate to="/articles" replace />} />
    </Routes>
  );
}
