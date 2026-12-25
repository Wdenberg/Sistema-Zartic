import { useLayoutEffect, useRef, useState } from 'react';
import { CheckField } from '../../catalog/components/parts.tsx';
import { thumbUrl, type Photo } from '../api.ts';
import { formatSize } from './photos.ts';

/**
 * A miniatura vem direto da API, só ao chegar perto da tela. A `<img>` não renova a sessão vencida: na primeira falha, a
 * página a renova (`onExpired`) e a imagem tenta de novo.
 */
function Thumb({ projectId, photo, onExpired }: { projectId: string; photo: Photo; onExpired: () => Promise<unknown> }) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <button
        type="button"
        className="photo-thumb"
        onClick={() => {
          setTries((n) => n + 1);
          setFailed(false);
        }}
      >
        Miniatura indisponível. Tentar de novo
      </button>
    );
  }
  return (
    <img
      key={tries}
      className="photo-thumb"
      src={thumbUrl(projectId, photo.id)}
      alt={photo.fileName}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => {
        if (tries > 0) setFailed(true);
        else void onExpired().then(() => setTries(1), () => setFailed(true));
      }}
    />
  );
}

/** Arrastar muda a ordem com o mouse; as setas fazem o mesmo com teclado e toque, e o foco fica nelas. */
export function PhotoGrid({
  projectId,
  photos,
  canEdit,
  onExpired,
  onMove,
  onInclude,
  onRemove,
  onDownload,
}: {
  projectId: string;
  photos: readonly Photo[];
  canEdit: boolean;
  onExpired: () => Promise<unknown>;
  onMove: (photo: Photo, to: number) => void;
  onInclude: (photo: Photo, include: boolean) => void;
  onRemove: (photo: Photo) => void;
  onDownload: (photo: Photo) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const refocus = useRef<string | null>(null);
  // Mudar de lugar na página tira o foco do botão clicado.
  useLayoutEffect(() => {
    if (refocus.current) list.current?.querySelector<HTMLElement>(`[data-move="${refocus.current}"]`)?.focus();
    refocus.current = null;
  }, [photos]);

  const arrow = (photo: Photo, at: number, delta: -1 | 1) => {
    const blocked = at + delta < 0 || at + delta >= photos.length;
    const key = `${photo.id}:${delta}`;
    return (
      <button
        type="button"
        className="button secondary"
        data-move={key}
        aria-label={`Mover ${photo.fileName} para ${delta < 0 ? 'antes' : 'depois'}`}
        // Não usa `disabled`: o foco se perderia ao chegar na ponta.
        aria-disabled={blocked || undefined}
        onClick={() => {
          if (blocked) return;
          refocus.current = key;
          onMove(photo, at + delta);
        }}
      >
        {delta < 0 ? '←' : '→'}
      </button>
    );
  };

  return (
    <ul ref={list} className="photo-grid" aria-label="Fotos do projeto">
      {photos.map((photo, at) => (
        <li
          key={photo.id}
          className={`panel${dragged === photo.id ? ' dragged' : ''}${over === photo.id && dragged !== photo.id ? ' over' : ''}`}
          draggable={canEdit}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', photo.fileName);
            setDragged(photo.id);
          }}
          onDragEnd={() => {
            setDragged(null);
            setOver(null);
          }}
          onDragOver={(event) => {
            if (!dragged) return;
            event.preventDefault();
            setOver(photo.id);
          }}
          onDrop={(event) => {
            const moved = photos.find((p) => p.id === dragged);
            if (!moved) return;
            event.preventDefault();
            if (moved !== photo) onMove(moved, at);
          }}
        >
          <Thumb projectId={projectId} photo={photo} onExpired={onExpired} />
          <p>
            <strong>
              {at + 1}. {photo.fileName}
            </strong>
            <small>
              {photo.width} × {photo.height}, {formatSize(photo.sizeBytes)}
            </small>
          </p>
          {canEdit ? (
            <CheckField label="Incluir na proposta" describe={photo.fileName} checked={photo.includeInProposal} onChange={(on) => onInclude(photo, on)} />
          ) : (
            photo.includeInProposal && <span className="chip green">Na proposta</span>
          )}
          <div className="photo-actions">
            {canEdit && arrow(photo, at, -1)}
            {canEdit && arrow(photo, at, 1)}
            <button type="button" className="button secondary" aria-label={`Baixar ${photo.fileName}`} onClick={() => onDownload(photo)}>
              Baixar
            </button>
            {canEdit && (
              <button type="button" className="button secondary" aria-label={`Remover ${photo.fileName}`} onClick={() => onRemove(photo)}>
                Remover
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
