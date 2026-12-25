import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { uuidOrNull } from '../../../lib/uuid.ts';
import { projectQuery } from '../api.ts';
import { ProjectEditor } from '../components/ProjectEditor.tsx';

export function ProjectPage({ canEdit, canLinkCustomer }: { canEdit: boolean; canLinkCustomer: boolean }) {
  const id = uuidOrNull(useParams().id ?? null);
  const project = useQuery({ ...projectQuery(id ?? ''), enabled: id !== null });
  if (id === null) return <Navigate to="/projects" replace />;
  if (project.isPending) return <LoadingState label="Carregando projeto…" />;
  if (project.isError) return <ErrorState error={project.error} onRetry={() => void project.refetch()} retrying={project.isFetching} />;
  return <ProjectEditor key={id} opened={project.data} canEdit={canEdit} canLinkCustomer={canLinkCustomer} />;
}
