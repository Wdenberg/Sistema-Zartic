import type { Photo } from '../api.ts';
import { arrivalIndex } from './photos.ts';

/**
 * As fotos na tela. Fora do cache, que avisa com atraso (a caixa marcada voltaria por um instante), e fora do estado do
 * React: duas fotos podem chegar entre dois desenhos, e a segunda parte da lista já com a primeira.
 */
export class PhotoList {
  private readonly listeners = new Set<() => void>();
  /** A ordem em que as fotos enviadas nesta visita foram escolhidas. */
  private readonly sequence = new Map<string, number>();

  constructor(private photos: readonly Photo[]) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly get = () => this.photos;

  update(change: (photos: readonly Photo[]) => readonly Photo[]) {
    this.photos = change(this.photos);
    for (const listener of this.listeners) listener();
  }

  /** Põe a foto recém-enviada no lugar dela. Devolve a posição a gravar, ou `null` se ela já é a última, como na API. */
  arrive(photo: Photo, own: number): number | null {
    const others = this.photos.filter((p) => p.id !== photo.id);
    const to = arrivalIndex(others, this.sequence, own);
    this.sequence.set(photo.id, own);
    this.update(() => [...others.slice(0, to), photo, ...others.slice(to)]);
    return to < others.length ? to : null;
  }
}
