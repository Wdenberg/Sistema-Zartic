import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useShell } from '../../app/shell-context.ts';
import { hasScope } from '../../auth/session.ts';
import { LoadingState } from '../../components/States.tsx';
import { CategoriesPage } from './pages/CategoriesPage.tsx';
import { ProductPage } from './pages/ProductPage.tsx';
import { ProductsPage } from './pages/ProductsPage.tsx';
import { SuppliersPage } from './pages/SuppliersPage.tsx';

// Usada de vez em quando: não pesa na abertura do Catálogo.
const ImportPage = lazy(() => import('./import/ImportPage.tsx').then((module) => ({ default: module.ImportPage })));

/**
 * Catálogo (`/catalog`, F09; `docs/spec/catalogo-projetos.md` §7). A rota do módulo já conferiu `catalog:view`; as ações
 * dependem de `catalog:edit`. Nada é apagado: desativa-se (RN-104).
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
