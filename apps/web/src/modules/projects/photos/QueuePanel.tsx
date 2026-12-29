import type { QueueItem, QueueState, UploadQueue } from './queue.ts';

const LABEL: Record<QueueItem['status'], string> = { waiting: 'Na fila', sending: 'Enviando', retrying: 'Sem resposta. Tentando de novo…', failed: 'Não enviada' };

/** O andamento do lote, foto a foto. */
export function QueuePanel({ queue, state }: { queue: UploadQueue; state: QueueState }) {
  const { items, done, total, paused } = state;
  if (items.length === 0) return done > 0 ? <p className="photo-status" role="status">{done === 1 ? '1 foto enviada.' : `${done} fotos enviadas.`}</p> : null;
  const failed = items.filter((item) => item.status === 'failed').length;
  const pending = items.length - failed;
  return (
    <section className="panel photo-queue" aria-label="Envio das fotos">
      <div className="photo-queue-head">
        <p role="status">
          <strong>
            {done} de {total} enviadas
          </strong>
          {failed > 0 && `, ${failed} com falha`}
          {paused && '. Muitos envios em pouco tempo: a fila continua sozinha em instantes.'}
        </p>
        {failed > 0 && (
          <button type="button" className="button secondary" onClick={() => queue.retryFailed()}>
            Tentar as que falharam
          </button>
        )}
        {pending > 0 && (
          <button type="button" className="button secondary" onClick={() => queue.cancelAll()}>
            Cancelar envios
          </button>
        )}
      </div>
      <ul tabIndex={0} aria-label="Fotos na fila">
        {items.map((item) => (
          <li key={item.id}>
            <div>
              <span>{item.file.name}</span>
              <small className={item.status === 'failed' ? 'form-error' : undefined}>{item.status === 'failed' ? item.error : item.status === 'sending' && item.progress >= 1 ? 'Preparando a foto…' : LABEL[item.status]}</small>
            </div>
            {item.status !== 'failed' && <progress value={item.progress} max={1} aria-label={`Envio de ${item.file.name}`} />}
            <button type="button" className="text-link" aria-label={`${item.status === 'failed' ? 'Dispensar' : 'Cancelar'} ${item.file.name}`} onClick={() => queue.cancel(item.id)}>
              {item.status === 'failed' ? 'Dispensar' : 'Cancelar'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
