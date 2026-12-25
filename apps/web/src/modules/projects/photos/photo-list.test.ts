import { expect, it } from 'vitest';
import type { Photo } from '../api.ts';
import { fakePhoto } from '../test-project.ts';
import { PhotoList } from './photo-list.ts';

const [one, two, three] = [1, 2, 3].map((n) => fakePhoto(n)) as [Photo, Photo, Photo];
const names = (list: PhotoList) => list.get().map((photo) => photo.fileName[5]).join('');
const file = (name: string) => new File(['x'], name);

/** Uma leitura que só responde quando o teste manda. */
function reading() {
  let answer!: (photos: Photo[]) => void;
  const read = new Promise<Photo[]>((resolve) => (answer = resolve));
  return { read: () => read, answer };
}

it('removida durante a leitura não volta', async () => {
  for (const how of ['complete', 'restore'] as const) {
    const list = new PhotoList([one, two]);
    const { read, answer } = reading();
    const done = list[how](read);
    list.remove(one.id);
    answer([one, two]);
    await done;
    expect(names(list), how).toBe('2');
  }
});

it('restaurar volta à ordem da API sem perder a que chegou durante a leitura', async () => {
  const list = new PhotoList([two, one]);
  const { read, answer } = reading();
  const done = list.restore(read);
  list.arrive(three, 1);
  answer([one, two]);
  await done;
  expect(names(list)).toBe('123');
});

it('completar só acrescenta, sem mexer na ordem da tela', async () => {
  const list = new PhotoList([two, one]);
  await list.complete(async () => [one, two, three]);
  expect(names(list)).toBe('213');
});

it('a foto do envio sem resposta: mesmo nome, com a extensão do tipo real, e ainda sem explicação', async () => {
  const list = new PhotoList([one]);
  expect(list.match([one, two], file('foto-1.jpg'))).toBeNull();
  expect(list.match([one, two], file('foto-2.PNG'))).toBe(two);
  await list.complete(async () => [one, two]);
  expect(list.match([one, two], file('foto-2.jpg'))).toBe(two);
  list.arrive(two, 1);
  expect(list.match([one, two], file('foto-2.jpg'))).toBeNull();
  expect(names(list)).toBe('12');
});

it('a achada grava a posição mesmo no fim da tela: na API ela pode estar antes', () => {
  const list = new PhotoList([]);
  expect(list.arrive(one, 1)).toBeNull();
  expect(list.arrive(two, 2, true)).toBe(1);
  expect(names(list)).toBe('12');
});

it('restaurar também deixa a foto nova à disposição da procura', async () => {
  const list = new PhotoList([one]);
  await list.restore(async () => [one, two]);
  expect(list.match([one, two], file('foto-2 .jpg'))).toBe(two);
});
