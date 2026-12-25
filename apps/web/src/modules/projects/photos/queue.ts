import { isApiError, userMessage } from '../../../api/errors.ts';
import type { Photo } from '../api.ts';
import { sameName } from './photos.ts';

/** A fila de envio das fotos (RF-140): três por vez, nova tentativa automática e cancelamento. Sem React. */

export const CONCURRENCY = 3;
/** Espera antes de cada nova tentativa, em falha de rede ou servidor ocupado. */
export const RETRY_DELAYS = [1_000, 3_000, 9_000] as const;
/** A API aceita 60 envios por minuto: ao passar disso, a fila inteira espera, sem gastar tentativas. */
export const LIMIT_WAIT = 15_000;
/** A resposta se perdeu com o arquivo já entregue: a API pode estar terminando de gravar. */
export const SETTLE_WAIT = 3_000;
const MAX_LIMIT_WAITS = 8;

export type QueueItem = {
  id: number;
  file: File;
  status: 'waiting' | 'sending' | 'retrying' | 'failed';
  /** De 0 a 1. Em 1, a API ainda está tratando a foto. */
  progress: number;
  error: string | null;
};
/** `done` e `total` são do lote: zeram quando se envia de novo com a fila vazia. */
export type QueueState = { items: readonly QueueItem[]; done: number; total: number; paused: boolean };

export type QueueDeps = {
  send: (file: File, options: { signal: AbortSignal; onProgress: (sent: number) => void }) => Promise<Photo>;
  /** Procura no projeto a foto de um envio que ficou sem resposta. `null`: não chegou, é para enviar de novo. */
  find: (file: File) => Promise<Photo | null>;
  /** Apaga a foto gravada depois do cancelamento. */
  discard: (photo: Photo) => Promise<void>;
  /** `sequence` cresce na ordem em que as fotos foram escolhidas. */
  onUploaded: (photo: Photo, sequence: number) => void;
  /** Nada mais na fila por enviar: hora de reler o projeto. */
  onIdle: () => void;
  /** Espera; rejeita se o sinal for cancelado. */
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
};

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new DOMException('Cancelado.', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });

const canRetry = (error: unknown) => isApiError(error) && (error.code === 'NETWORK_ERROR' || [502, 503, 504].includes(error.status));
/** O arquivo inteiro já foi; falta a resposta. */
const delivered = (item: QueueItem) => item.status === 'sending' && item.progress >= 1;
const isLimited = (error: unknown) => isApiError(error) && error.status === 429;

export class UploadQueue {
  private state: QueueState = { items: [], done: 0, total: 0, paused: false };
  private readonly listeners = new Set<() => void>();
  private readonly running = new Map<number, { file: File; controller: AbortController }>();
  private pause: AbortController | null = null;
  private limitWaits = 0;
  /** Envios sem resposta: a foto pode já estar no projeto. */
  private readonly unsure = new Set<number>();
  private quiet = false;
  private nextId = 1;
  private readonly wait: NonNullable<QueueDeps['wait']>;

  constructor(private readonly deps: QueueDeps) {
    this.wait = deps.wait ?? sleep;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly getState = () => this.state;

  add(files: readonly File[]) {
    if (!files.length) return;
    this.quiet = false;
    const fresh = this.state.items.length === 0;
    const items = files.map((file): QueueItem => ({ id: this.nextId++, file, status: 'waiting', progress: 0, error: null }));
    this.set({ items: [...this.state.items, ...items], done: fresh ? 0 : this.state.done, total: (fresh ? 0 : this.state.total) + items.length });
    this.pump();
  }

  /** Tira da fila; se estava enviando, interrompe. Com o arquivo já entregue, espera a resposta para apagar a foto. Vale também para dispensar a que falhou. */
  cancel(id: number) {
    const item = this.state.items.find((i) => i.id === id);
    if (!item) return;
    this.set({ items: this.state.items.filter((i) => i.id !== id), total: this.state.total - 1 });
    if (!delivered(item)) this.running.get(id)?.controller.abort();
    this.settle();
  }

  cancelAll() {
    const kept = this.state.items.filter((item) => item.status === 'failed');
    // As entregues, canceladas agora ou antes, terminam para serem apagadas.
    const active = new Set(this.state.items.filter((item) => !delivered(item)).map((item) => item.id));
    this.set({ items: kept, total: this.state.done + kept.length, paused: false });
    this.pause?.abort();
    this.pause = null;
    for (const [id, { controller }] of this.running) if (active.has(id)) controller.abort();
    this.settle();
  }

  /** A sessão acabou: nada mais sai. O que faltava fica como falha, para tentar de novo depois de entrar. */
  interrupt(message: string) {
    this.quiet = true;
    this.pause?.abort();
    this.pause = null;
    for (const [id, { controller }] of this.running) {
      this.unsure.add(id);
      controller.abort();
    }
    this.set({ paused: false, items: this.state.items.map((item) => (item.status === 'failed' ? item : { ...item, status: 'failed', progress: 0, error: message })) });
  }

  retryFailed() {
    this.limitWaits = 0;
    this.quiet = false;
    this.set({ items: this.state.items.map((item) => (item.status === 'failed' ? { ...item, status: 'waiting', progress: 0, error: null } : item)) });
    this.pump();
  }

  private set(patch: Partial<QueueState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
  private patch(id: number, patch: Partial<QueueItem>) {
    this.set({ items: this.state.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
  }

  private pump() {
    while (!this.pause && this.running.size < CONCURRENCY) {
      const next = this.state.items.find((item) => item.status === 'waiting');
      if (!next) return;
      const controller = new AbortController();
      this.running.set(next.id, { file: next.file, controller });
      void this.run(next, controller).finally(() => {
        this.running.delete(next.id);
        this.settle();
      });
    }
  }
  private settle() {
    this.pump();
    if (!this.quiet && this.running.size === 0 && !this.state.items.some((item) => item.status === 'waiting')) this.deps.onIdle();
  }

  private listed(id: number) {
    return this.state.items.some((item) => item.id === id);
  }
  /** Com outra de mesmo nome no ar ou também sem resposta, não dá para saber de quem é a foto: envia de novo, que repetir é melhor que perder. */
  private mayHaveArrived(id: number, file: File) {
    if (!this.unsure.has(id)) return false;
    const others = [...this.running, ...this.state.items.filter((item) => this.unsure.has(item.id)).map((item) => [item.id, item] as const)];
    return !others.some(([other, { file: twin }]) => other !== id && sameName(twin.name, file.name));
  }

  private async run({ id, file }: QueueItem, { signal }: AbortController) {
    for (let attempt = 0; ; attempt++) {
      this.patch(id, { status: 'sending', progress: 0, error: null });
      try {
        const photo = (this.mayHaveArrived(id, file) ? await this.deps.find(file) : null) ?? (await this.deps.send(file, { signal, onProgress: (progress) => this.patch(id, { progress }) }));
        this.limitWaits = 0;
        this.unsure.delete(id);
        if (this.listed(id)) this.set({ items: this.state.items.filter((item) => item.id !== id), done: this.state.done + 1 });
        else if (await this.deps.discard(photo).then(() => true, () => false)) return;
        // Também a cancelada que não deu para apagar: melhor na grade do que escondida.
        this.deps.onUploaded(photo, id);
        return;
      } catch (error) {
        if (signal.aborted || !this.listed(id)) return;
        if (isLimited(error) && this.limitWaits < MAX_LIMIT_WAITS) {
          this.patch(id, { status: 'waiting', progress: 0 });
          this.hold();
          return;
        }
        const lost = canRetry(error);
        const entire = this.state.items.some((item) => item.id === id && delivered(item));
        if (lost) this.unsure.add(id);
        const delay = lost ? RETRY_DELAYS[attempt] : undefined;
        if (delay === undefined) {
          this.patch(id, { status: 'failed', error: userMessage(error).message });
          return;
        }
        this.patch(id, { status: 'retrying', progress: 0, error: userMessage(error).message });
        try {
          await this.wait(entire ? Math.max(delay, SETTLE_WAIT) : delay, signal);
        } catch {
          return;
        }
      }
    }
  }

  /** O limite por minuto chegou: ninguém envia até a espera acabar. As que já estão no ar terminam. */
  private hold() {
    if (this.pause) return;
    this.limitWaits += 1;
    const pause = new AbortController();
    this.pause = pause;
    this.set({ paused: true });
    this.wait(LIMIT_WAIT, pause.signal).then(
      () => {
        this.pause = null;
        this.set({ paused: false });
        this.pump();
      },
      () => {},
    );
  }
}
