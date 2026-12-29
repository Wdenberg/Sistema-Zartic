import { expect, it } from 'vitest';
import { fakePhoto } from '../test-project.ts';
import { arrivalIndex, formatSize, MAX_FILE_BYTES, movePhoto, photoProblem, selectPhotos } from './photos.ts';

const file = (name: string, type = '', size = 10) => ({ name, type, size }) as File;

it('recusa antes de enviar: HEIC com orientação, outro tipo, vazio e acima de 10 MB', () => {
  for (const ok of [file('a.JPG'), file('a.jpeg'), file('a.png'), file('a.webp'), file('sem-extensao', 'image/jpeg'), file('a.jpg', '', MAX_FILE_BYTES)]) expect(photoProblem(ok), ok.name).toBeNull();
  for (const heic of [file('IMG_1.HEIC'), file('a.heif'), file('a', 'image/heic')]) expect(photoProblem(heic)).toMatch(/Converta para JPEG/);
  expect(photoProblem(file('a.pdf', 'application/pdf'))).toMatch(/JPEG, PNG ou WebP/);
  expect(photoProblem(file('a.jpg', '', 0))).toMatch(/vazio/);
  expect(photoProblem(file('a.jpg', '', MAX_FILE_BYTES + 1))).toMatch(/10 MB/);
});

it('vagas: o que passa do limite fica de fora, e o recusado não ocupa vaga', () => {
  const { accepted, refused } = selectPhotos([file('1.jpg'), file('x.heic'), file('2.jpg'), file('3.jpg')], 2);
  expect(accepted.map((f) => f.name)).toEqual(['1.jpg', '2.jpg']);
  expect(refused.map((r) => r.name)).toEqual(['x.heic', '3.jpg']);
  expect(refused[1]!.reason).toMatch(/200 fotos/);
});

it('mover põe na posição pedida e refaz a ordem', () => {
  const photos = [1, 2, 3, 4].map((n) => fakePhoto(n));
  const names = (id: number, to: number) => movePhoto(photos, photos[id - 1]!.id, to).map((p) => p.fileName);
  expect(names(1, 2)).toEqual(['foto-2.jpg', 'foto-3.jpg', 'foto-1.jpg', 'foto-4.jpg']);
  expect(names(4, 0)).toEqual(['foto-4.jpg', 'foto-1.jpg', 'foto-2.jpg', 'foto-3.jpg']);
  expect(movePhoto(photos, photos[3]!.id, 0).map((p) => p.sortOrder)).toEqual([0, 1, 2, 3]);
});

it('a foto que chega antes da hora: o lote fica na ordem escolhida, depois das que já estavam', () => {
  const [old, first, second, third] = [1, 2, 3, 4].map((n) => fakePhoto(n)) as [ReturnType<typeof fakePhoto>, ...ReturnType<typeof fakePhoto>[]];
  const sequence = new Map([[second!.id, 2], [third!.id, 3]]);
  expect(arrivalIndex([old, second!, third!], sequence, 1)).toBe(1);
  expect(arrivalIndex([old, first!, third!], new Map([[first!.id, 1], [third!.id, 3]]), 2)).toBe(2);
  expect(arrivalIndex([old, first!, second!], new Map([[first!.id, 1], [second!.id, 2]]), 3)).toBe(3);
});

it('tamanho em KB ou MB', () => {
  expect([0, 1500, 1024 * 1024 * 1.5, 1024 * 1024 * 3].map(formatSize)).toEqual(['0 MB', '2 KB', '1,5 MB', '3 MB']);
});
