import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { onSessionEnded } from '../../../api/client.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { LeaveGuard } from '../../../components/LeaveGuard.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { downloadBlob } from '../../../lib/download.ts';
import { uuidOrNull } from '../../../lib/uuid.ts';
import { Flash } from '../../catalog/components/parts.tsx';
import { deletePhoto, downloadPhoto, getProject, projectQuery, projectsKeys, updatePhoto, uploadPhoto, type Photo, type Project } from '../api.ts';
import { ConfirmDialog, StatusChip } from '../components/parts.tsx';
import { PhotoGrid } from './PhotoGrid.tsx';
import { PhotoList } from './photo-list.ts';
import { ACCEPT, formatSize, MAX_PHOTOS, MAX_PROPOSAL_PHOTOS, movePhoto, selectPhotos, type Refused } from './photos.ts';
import { UploadQueue } from './queue.ts';
import { QueuePanel } from './QueuePanel.tsx';

export function PhotosPage({ canEdit }: { canEdit: boolean }) {
  const id = uuidOrNull(useParams().id ?? null);
  // Relê sempre ao abrir: o cache do projeto não sabe do que foi enviado depois da última saída daqui.
  const project = useQuery({ ...projectQuery(id ?? ''), enabled: id !== null, refetchOnMount: 'always' });
  if (id === null) return <Navigate to="/projects" replace />;
  if (project.isPending || !project.isFetchedAfterMount) return <LoadingState label="Carregando projeto…" />;
  if (!project.data) return <ErrorState error={project.error} onRetry={() => void project.refetch()} retrying={project.isFetching} />;
  return <ProjectPhotos key={id} project={project.data} canEdit={canEdit} />;
}

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

/** RF-140 a RF-142. As fotos mudam também em projeto finalizado (RN-129) e não mexem na `revision`. */
function ProjectPhotos({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const { id } = project;
  const [list] = useState(() => new PhotoList(project.photos));
  const photos = useSyncExternalStore(list.subscribe, list.get);
  const queryClient = useQueryClient();
  const inputId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [refused, setRefused] = useState<Refused[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Photo | null>(null);
  const [dropping, setDropping] = useState(false);

  // Ir ao projeto e voltar usa o cache.
  useEffect(() => {
    queryClient.setQueryData<Project>(projectsKeys.project(id), (current) => current && { ...current, photos: [...photos] });
  }, [queryClient, id, photos]);
  const readPhotos = async () => (await getProject(id)).photos;
  const reread = () => void list.restore(readPhotos).catch(() => {});

  // Uma por vez, na ordem dos cliques: a posição de uma depende da anterior.
  const move = useMutation({
    scope: { id: `photos-${id}` },
    mutationFn: ({ photo, to }: { photo: Photo; to: number }) => updatePhoto(id, photo.id, { sortOrder: to }),
    onError: reread,
  });
  const { mutate: saveMove } = move;
  const [queue] = useState(
    () =>
      new UploadQueue({
        send: (file, options) => uploadPhoto(id, file, options),
        onUploaded: (photo, own, found) => {
          const to = list.arrive(photo, own, found);
          if (to !== null) saveMove({ photo, to });
        },
        find: async (file) => list.match(await readPhotos(), file),
        discard: async (photo) => {
          await deletePhoto(id, photo.id);
          list.remove(photo.id);
        },
        // O que outra pessoa enviou, ou um cancelamento que não deu tempo, aparece aqui.
        onIdle: () => void list.complete(readPhotos).catch(() => {}),
      }),
  );
  const uploads = useSyncExternalStore(queue.subscribe, queue.getState);
  useEffect(() => () => queue.cancelAll(), [queue]);
  useEffect(() => onSessionEnded(() => queue.interrupt('Sua sessão terminou. Entre de novo e tente outra vez.')), [queue]);
  const pending = uploads.items.filter((item) => item.status !== 'failed').length;

  const include = useMutation({
    scope: { id: `photos-${id}` },
    mutationFn: ({ photo, on }: { photo: Photo; on: boolean }) => updatePhoto(id, photo.id, { includeInProposal: on }),
    onError: reread,
  });
  const download = useMutation({ mutationFn: async (photo: Photo) => downloadBlob(photo.fileName, await downloadPhoto(id, photo.id)) });

  // Várias miniaturas falham juntas quando a sessão vence: uma leitura só a renova para todas.
  const renewing = useRef<Promise<unknown> | null>(null);
  const renewSession = () =>
    (renewing.current ??= getProject(id).finally(() => {
      renewing.current = null;
    }));

  function send(files: readonly File[]) {
    const { accepted, refused: out } = selectPhotos(files, MAX_PHOTOS - photos.length - uploads.items.length);
    setRefused(out);
    setFlash(null);
    queue.add(accepted);
  }

  // O botão que abriu a janela saiu da página com a foto: o foco vai para o título, depois de a janela fechar.
  const removed = useRef(false);
  useEffect(() => {
    if (removed.current) heading.current?.focus();
    removed.current = false;
  }, [photos]);

  const used = photos.reduce((sum, photo) => sum + photo.sizeBytes, 0);
  const chosen = photos.filter((photo) => photo.includeInProposal).length;
  const full = photos.length + uploads.items.length >= MAX_PHOTOS;

  return (
    <div
      className={dropping ? 'photo-dropping' : undefined}
      // A página toda recebe: solta fora da área, a foto abriria no lugar do app.
      onDragOver={(event) => {
        if (!canEdit || !hasFiles(event)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        setDropping(false);
        if (!canEdit || !hasFiles(event)) return;
        event.preventDefault();
        send([...event.dataTransfer.files]);
      }}
    >
      <LeaveGuard when={pending > 0} follow={uploads.items.length === 0} title="Parar o envio?" message={`${pending === 1 ? 'Falta enviar 1 foto' : `Faltam enviar ${pending} fotos`}. As que já foram enviadas ficam no projeto.`} stayLabel="Continuar enviando" leaveLabel="Sair e parar o envio" />
      <Link className="text-link catalog-back" to={`/projects/${id}`}>
        ← Projeto
      </Link>
      <PageHead eyebrow={`PROJETO ${project.number}`} title="Fotos" subtitle={project.name} />
      <p className="project-status">
        <StatusChip project={project} />
        {canEdit && project.status === 'finalized' && <span>As fotos podem mudar mesmo com o projeto finalizado.</span>}
      </p>

      {canEdit && (
        <div className="panel photo-drop">
          <label htmlFor={inputId}>Enviar fotos</label>
          <input
            id={inputId}
            type="file"
            multiple
            accept={ACCEPT}
            disabled={full}
            aria-describedby={`${inputId}-hint`}
            onChange={(event) => {
              send([...(event.target.files ?? [])]);
              // Escolher os mesmos arquivos de novo também conta.
              event.target.value = '';
            }}
          />
          <p id={`${inputId}-hint`}>{full ? `O projeto chegou a ${MAX_PHOTOS} fotos. Remova alguma para enviar outra.` : 'Escolha várias de uma vez ou arraste para esta página. JPEG, PNG ou WebP, até 10 MB cada.'}</p>
        </div>
      )}
      {refused.length > 0 && (
        <div className="notice photo-refused" role="alert">
          <div>
            <strong>{refused.length === 1 ? '1 arquivo não será enviado:' : `${refused.length} arquivos não serão enviados:`}</strong>
            <ul>
              {refused.map((file, i) => (
                <li key={i}>
                  {file.name}: {file.reason}
                </li>
              ))}
            </ul>
            <button type="button" className="text-link" onClick={() => setRefused([])}>
              Fechar
            </button>
          </div>
        </div>
      )}
      {canEdit && <QueuePanel queue={queue} state={uploads} />}
      <Flash>{flash}</Flash>
      {[move.error, include.error, download.error].map((error, i) => error && <ErrorNotice key={i} error={error} />)}

      <h2 ref={heading} tabIndex={-1} className="catalog-heading">
        {photos.length} de {MAX_PHOTOS} fotos
      </h2>
      <p className="project-hint">
        {formatSize(used)} de 1 GB usados. {chosen} de {MAX_PROPOSAL_PHOTOS} marcadas para a proposta, na ordem abaixo.
      </p>
      {chosen > MAX_PROPOSAL_PHOTOS && (
        <div className="notice" role="alert">
          O PDF leva até {MAX_PROPOSAL_PHOTOS} fotos. Desmarque {chosen - MAX_PROPOSAL_PHOTOS} para poder exportar.
        </div>
      )}
      {photos.length === 0 ? (
        <EmptyState title="Nenhuma foto ainda." icon="camera">
          {canEdit ? 'Envie as fotos e marque as que entram na proposta.' : 'As fotos do projeto aparecem aqui.'}
        </EmptyState>
      ) : (
        <PhotoGrid
          projectId={id}
          photos={photos}
          canEdit={canEdit}
          onExpired={renewSession}
          onMove={(photo, to) => {
            list.update((current) => movePhoto(current, photo.id, to));
            setFlash(`${photo.fileName} agora é a ${to + 1}ª de ${photos.length}.`);
            move.mutate({ photo, to });
          }}
          onInclude={(photo, on) => {
            list.update((current) => current.map((p) => (p.id === photo.id ? { ...p, includeInProposal: on } : p)));
            include.mutate({ photo, on });
          }}
          onRemove={setRemoving}
          onDownload={(photo) => download.mutate(photo)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remover a foto?"
          confirmLabel="Remover foto"
          danger
          action={() => deletePhoto(id, removing.id)}
          onDone={() => {
            list.remove(removing.id);
            setFlash(`${removing.fileName} removida.`);
            setRemoving(null);
            removed.current = true;
          }}
          onClose={() => setRemoving(null)}
        >
          <strong>{removing.fileName}</strong> será apagada do projeto. Não dá para desfazer.
        </ConfirmDialog>
      )}
    </div>
  );
}
