import type { Photo } from '../api.ts';
import { arrivalIndex, sameName } from './photos.ts';

/**
 * As fotos na tela. Fora do cache, que avisa com atraso (a caixa marcada voltaria por um instante), e fora do estado do
 * React: duas fotos podem chegar entre dois desenhos, e a segunda parte da lista já com a primeira.
 */
export class PhotoList {
  private readonly listeners = new Set<() => void>();
  /** A ordem em que as fotos enviadas nesta visita foram escolhidas. */
  private readonly sequence = new Map<string, number>();
  /** Removidas nesta visita: uma leitura que começou antes da remoção não as traz de volta. */
  private readonly removed = new Set<string>();
  /** Achadas numa leitura, sem resposta de envio: podem ser de um envio que perdeu a resposta. */
  private readonly unexplained = new Set<string>();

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

  /** Põe a foto recém-enviada no lugar dela. Devolve a posição a gravar, ou `null` se ela já é a última, como na API. A achada pode estar em qualquer lugar na API: grava sempre. */
  arrive(photo: Photo, own: number, found = false): number | null {
    const others = this.photos.filter((p) => p.id !== photo.id);
    const to = arrivalIndex(others, this.sequence, own);
    this.sequence.set(photo.id, own);
    this.unexplained.delete(photo.id);
    this.update(() => [...others.slice(0, to), photo, ...others.slice(to)]);
    return found || to < others.length ? to : null;
  }

  remove(id: string) {
    this.removed.add(id);
    this.update((photos) => photos.filter((photo) => photo.id !== id));
  }

  /** Relê e volta à ordem da API. O que chegou durante a leitura fica, no fim. */
  async restore(read: () => Promise<readonly Photo[]>) {
    const before = new Set(this.photos.map((photo) => photo.id));
    const fresh = (await read()).filter((photo) => !this.removed.has(photo.id));
    this.missing(fresh);
    this.update((photos) => [...fresh, ...photos.filter((photo) => !before.has(photo.id) && !fresh.some((p) => p.id === photo.id))]);
  }

  /** Relê e só acrescenta o que falta, sem mexer na ordem da tela. */
  async complete(read: () => Promise<readonly Photo[]>) {
    const missing = this.missing(await read());
    if (missing.length) this.update((photos) => [...photos, ...missing]);
  }

  /** As lidas que não estão na tela, marcadas como sem explicação. */
  private missing(fresh: readonly Photo[]) {
    const missing = fresh.filter((photo) => !this.removed.has(photo.id) && !this.photos.some((p) => p.id === photo.id));
    for (const photo of missing) this.unexplained.add(photo.id);
    return missing;
  }

  /** A foto de um envio que perdeu a resposta: mesmo nome, e nenhuma outra explicação para ela estar no projeto. */
  match(fresh: readonly Photo[], file: File): Photo | null {
    const free = (photo: Photo) => !this.removed.has(photo.id) && (this.unexplained.has(photo.id) || !this.photos.some((p) => p.id === photo.id));
    return fresh.find((photo) => free(photo) && sameName(photo.fileName, file.name)) ?? null;
  }
}
