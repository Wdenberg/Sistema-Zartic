import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { uuidOrNull } from '../../../lib/uuid.ts';
import { projectQuery } from '../api.ts';

/** O passo seguinte do projeto. O envio e a organização das fotos chegam na F12. */
export function PhotosPage() {
  const id = uuidOrNull(useParams().id ?? null);
  const project = useQuery({ ...projectQuery(id ?? ''), enabled: id !== null });
  if (id === null) return <Navigate to="/projects" replace />;
  if (project.isPending) return <LoadingState label="Carregando projeto…" />;
  if (project.isError) return <ErrorState error={project.error} onRetry={() => void project.refetch()} retrying={project.isFetching} />;
  return (
    <>
      <Link className="text-link catalog-back" to={`/projects/${id}`}>
        ← Projeto
      </Link>
      <PageHead eyebrow={`PROJETO ${project.data.number}`} title="Fotos" subtitle={project.data.name} />
      <EmptyState title="O envio de fotos ainda não está disponível." icon="camera">
        Os itens e os valores do projeto já estão salvos.
      </EmptyState>
    </>
  );
}
