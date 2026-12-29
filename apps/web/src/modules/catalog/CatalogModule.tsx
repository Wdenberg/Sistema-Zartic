import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { hasScope } from '../../auth/session.ts';
import { LoadingState } from '../../components/States.tsx';
import { CategoriesPage } from './pages/CategoriesPage.tsx';
import { ProductPage } from './pages/ProductPage.tsx';
import { ProductsPage } from './pages/ProductsPage.tsx';
import { SuppliersPage } from './pages/SuppliersPage.tsx';

// Usadas de vez em quando: não pesam na abertura do Catálogo.
const MarkupPage = lazy(() => import('./pages/MarkupPage.tsx').then((module) => ({ default: module.MarkupPage })));
const TablePage = lazy(() => import('./import/TablePage.tsx').then((module) => ({ default: module.TablePage })));
const ImportPage = lazy(() => import('./import/ImportPage.tsx').then((module) => ({ default: module.ImportPage })));

/**
 * Catálogo (`/catalog`, F09; `docs/spec/catalogo-projetos.md` §7). A rota do módulo já conferiu `catalog:view`; as ações
 * dependem de `catalog:edit`. Nada é apagado, só desativado (RN-104), menos o markup.
 */
export function CatalogModule() {
  const { me } = useShell();
  const canEdit = hasScope(me.scopes, 'catalog', 'edit');
  return (
    <Routes>
      <Route index element={<ProductsPage canEdit={canEdit} />} />
      <Route path="produtos/:id" element={<ProductPage canEdit={canEdit} />} />
      <Route path="fornecedores" element={<SuppliersPage canEdit={canEdit} />} />
      <Route path="categorias" element={<CategoriesPage canEdit={canEdit} />} />
      <Route
        path="markup"
        element={
          <Suspense fallback={<LoadingState label="Carregando…" />}>
            <MarkupPage canEdit={canEdit} />
          </Suspense>
        }
      />
      {canEdit && (
        <Route
          path="importar-tabela"
          element={
            <Suspense fallback={<LoadingState label="Carregando…" />}>
              <TablePage />
            </Suspense>
          }
        />
      )}
      {canEdit && (
        <Route
          path="importar"
          element={
            <Suspense fallback={<LoadingState label="Carregando…" />}>
              <ImportPage />
            </Suspense>
          }
        />
      )}
      <Route path="*" element={<Navigate to="/catalog" replace />} />
    </Routes>
  );
}
