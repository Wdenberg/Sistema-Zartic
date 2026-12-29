// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, json, noContent, stubModuleApi } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { Photo } from '../api.ts';
import { fakePhoto, fakeProject, uuid } from '../test-project.ts';

/** Fotos do projeto (F12). O envio de verdade, com progresso, é do E2E; a fila, do `queue.test.ts`. */

beforeAll(installDialogPolyfill);
beforeEach(() => setBrowserPath('/login'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
afterAll(() => setBrowserPath('/'));

const PATH = `/projects/${uuid(1)}/fotos`;
function stub(photos: Photo[], answer?: (request: Request) => Response | undefined, scopes = ['projects:edit', 'projects:view']) {
  return stubModuleApi(scopes, (request, url) => {
    if (request.method === 'GET' && url.pathname === `/api/projects/${uuid(1)}`) return json(200, fakeProject([], { photos, status: 'finalized' }));
    return answer?.(request) ?? (request.method === 'PATCH' ? json(200, photos[0]) : undefined);
  });
}
const open = async (count: number) => {
  renderAt(PATH, <AppRoutes />);
  await screen.findByRole('heading', { name: `${count} de 200 fotos` });
};
const names = () => within(screen.getByRole('list', { name: 'Fotos do projeto' })).getAllByRole('img').map((img) => (img as HTMLImageElement).alt);
const three = () => [1, 2, 3].map((n) => fakePhoto(n));
const patches = (sent: Request[]) => Promise.all(sent.filter((r) => r.method === 'PATCH').map(async (r) => [r.url.split('/').at(-1), await r.json()]));

it('reordena pelas setas, com o foco no botão, e marca para a proposta, também em projeto finalizado', async () => {
  const sent = stub(three());
  await open(3);
  expect(screen.getByText(/3 MB de 1 GB usados\. 0 de 24 marcadas/)).toBeTruthy();
  const arrow = () => screen.getByRole('button', { name: 'Mover foto-1.jpg para depois' });
  fireEvent.click(arrow());
  fireEvent.click(arrow());
  expect(names()).toEqual(['foto-2.jpg', 'foto-3.jpg', 'foto-1.jpg']);
  expect(document.activeElement).toBe(arrow());
  expect(screen.getByText('foto-1.jpg agora é a 3ª de 3.')).toBeTruthy();
  fireEvent.click(arrow());
  fireEvent.click(screen.getByLabelText('Incluir na proposta: foto-2.jpg'));
  expect(screen.getByText(/1 de 24 marcadas/)).toBeTruthy();
  await waitFor(() => expect(sent.filter((r) => r.method === 'PATCH')).toHaveLength(3));
  expect(await patches(sent)).toEqual([[uuid(7001), { sortOrder: 1 }], [uuid(7001), { sortOrder: 2 }], [uuid(7002), { includeInProposal: true }]]);
});

it('arrastar leva a foto para o lugar da outra', async () => {
  const sent = stub(three());
  await open(3);
  const cards = screen.getAllByRole('listitem').filter((li) => li.draggable);
  const dataTransfer = { types: ['text/plain'], setData: () => {} };
  fireEvent.dragStart(cards[2]!, { dataTransfer });
  fireEvent.dragOver(cards[0]!, { dataTransfer });
  fireEvent.drop(cards[0]!, { dataTransfer });
  expect(names()).toEqual(['foto-3.jpg', 'foto-1.jpg', 'foto-2.jpg']);
  await waitFor(async () => expect(await patches(sent.map((r) => r.clone()))).toEqual([[uuid(7003), { sortOrder: 0 }]]));
});

it('falha ao gravar a ordem: mostra o erro e volta à ordem da API', async () => {
  stub(three(), (request) => (request.method === 'PATCH' ? apiError(500, 'INTERNAL_ERROR', 'Falhou.') : undefined));
  await open(3);
  fireEvent.click(screen.getByRole('button', { name: 'Mover foto-1.jpg para depois' }));
  await screen.findByText('Falhou.');
  await waitFor(() => expect(names()).toEqual(['foto-1.jpg', 'foto-2.jpg', 'foto-3.jpg']));
});

it('remover só depois de confirmar', async () => {
  const sent = stub(three(), (request) => (request.method === 'DELETE' ? noContent() : undefined));
  await open(3);
  fireEvent.click(screen.getByRole('button', { name: 'Remover foto-2.jpg' }));
  expect(sent.some((r) => r.method === 'DELETE')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Remover foto' }));
  await screen.findByRole('heading', { name: '2 de 200 fotos' });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: '2 de 200 fotos' })));
});

it('recusa HEIC e PDF na tela, sem enviar', async () => {
  const sent = stub([]);
  await open(0);
  fireEvent.change(screen.getByLabelText('Enviar fotos'), { target: { files: [new File(['x'], 'IMG_1.HEIC'), new File(['x'], 'a.pdf')] } });
  expect(screen.getByText('2 arquivos não serão enviados:')).toBeTruthy();
  expect(screen.getByText(/IMG_1\.HEIC: Formato HEIC/)).toBeTruthy();
  expect(sent.some((r) => r.method === 'POST')).toBe(false);
});

it('mais de 24 marcadas: avisa que o PDF será recusado; 200 fotos: sem vaga para enviar', async () => {
  stub(Array.from({ length: 200 }, (_, i) => fakePhoto(i + 1, { includeInProposal: i < 26 })));
  await open(200);
  expect(screen.getByText(/Desmarque 2 para poder exportar/)).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Enviar fotos').disabled).toBe(true);
});

it('miniaturas com a sessão vencida: uma leitura só renova para todas, e elas tentam de novo', async () => {
  const sent = stub(three());
  await open(3);
  const reads = () => sent.filter((r) => r.url.endsWith(uuid(1))).length;
  const before = reads();
  const images = screen.getAllByRole('img');
  for (const image of images) fireEvent.error(image);
  await waitFor(() => expect(images.some((image) => image.isConnected)).toBe(false));
  expect(reads()).toBe(before + 1);
  fireEvent.error(screen.getAllByRole('img')[0]!);
  expect(screen.getByRole('button', { name: /Miniatura indisponível/ })).toBeTruthy();
});

it('quem só consulta vê e baixa, sem alterar', async () => {
  stub(three(), undefined, ['projects:view']);
  await open(3);
  expect(screen.queryByLabelText('Enviar fotos')).toBeNull();
  expect(screen.queryByRole('button', { name: /Remover|Mover/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Baixar foto-1.jpg' })).toBeTruthy();
});
