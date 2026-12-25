import { expect, it, vi } from 'vitest';
import { ApiError, networkError } from '../../../api/errors.ts';
import type { Photo } from '../api.ts';
import { fakePhoto } from '../test-project.ts';
import { CONCURRENCY, LIMIT_WAIT, RETRY_DELAYS, SETTLE_WAIT, UploadQueue } from './queue.ts';

/** A fila de envio: três por vez, nova tentativa com espera crescente, limite por minuto e cancelamento. */

const file = (n: number) => new File(['x'], `foto-${n}.jpg`, { type: 'image/jpeg' });
const files = (count: number) => Array.from({ length: count }, (_, i) => file(i + 1));
const status = (code: number) => new ApiError({ status: code, code: code === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR', message: `erro ${code}`, requestId: null });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  const calls: { name: string; ok: () => Promise<unknown>; fail: (error: unknown) => Promise<unknown>; progress: (n: number) => void; signal: AbortSignal }[] = [];
  const waits: { ms: number; end: () => Promise<unknown> }[] = [];
  const uploaded: string[] = [];
  const onIdle = vi.fn();
  const find = vi.fn(async (_: File): Promise<Photo | null> => null);
  const discard = vi.fn(async (_: Photo) => {});
  const queue = new UploadQueue({
    send: (sent, { signal, onProgress }) =>
      new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        calls.push({ name: sent.name, signal, progress: onProgress, ok: () => (resolve(fakePhoto(calls.length, { fileName: sent.name })), tick()), fail: (error) => (reject(error as Error), tick()) });
      }),
    wait: (ms, signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        waits.push({ ms, end: () => (resolve(), tick()) });
      }),
    onUploaded: (photo) => uploaded.push(photo.fileName),
    onIdle,
    find,
    discard,
  });
  const statuses = () => queue.getState().items.map((item) => item.status);
  return { queue, calls, waits, uploaded, onIdle, find, discard, statuses };
}

it('envia três por vez, na ordem, e avisa quando acaba', async () => {
  const { queue, calls, uploaded, onIdle, statuses } = setup();
  queue.add(files(5));
  expect(calls).toHaveLength(CONCURRENCY);
  expect(statuses()).toEqual(['sending', 'sending', 'sending', 'waiting', 'waiting']);
  calls[0]!.progress(0.5);
  expect(queue.getState().items[0]!.progress).toBe(0.5);
  await calls[1]!.ok();
  expect(calls.map((c) => c.name)).toEqual(['foto-1.jpg', 'foto-2.jpg', 'foto-3.jpg', 'foto-4.jpg']);
  expect(queue.getState()).toMatchObject({ done: 1, total: 5 });
  for (const i of [0, 2, 3, 4]) await calls[i]!.ok();
  expect(uploaded).toHaveLength(5);
  expect(onIdle).toHaveBeenCalledTimes(1);
  expect(queue.getState()).toMatchObject({ items: [], done: 5, total: 5 });
  queue.add(files(1));
  expect(queue.getState()).toMatchObject({ done: 0, total: 1 });
});

it('falha de rede: tenta mais três vezes, com espera crescente, e depois desiste até alguém pedir', async () => {
  const { queue, calls, waits, statuses } = setup();
  queue.add([file(1)]);
  for (const [i, ms] of RETRY_DELAYS.entries()) {
    await calls[i]!.fail(networkError('r'));
    expect(statuses()).toEqual(['retrying']);
    expect(waits[i]!.ms).toBe(ms);
    await waits[i]!.end();
  }
  await calls[3]!.fail(networkError('r'));
  expect(calls).toHaveLength(4);
  expect(statuses()).toEqual(['failed']);
  queue.retryFailed();
  await tick();
  await calls[4]!.ok();
  expect(queue.getState()).toMatchObject({ items: [], done: 1, total: 1 });
});

it('servidor ocupado tenta de novo; foto recusada, não, e a fila segue', async () => {
  const { queue, calls, waits, statuses } = setup();
  queue.add(files(4));
  await calls[0]!.fail(status(503));
  await calls[1]!.fail(status(422));
  expect(waits).toHaveLength(1);
  expect(statuses()).toEqual(['retrying', 'failed', 'sending', 'sending']);
  expect(queue.getState().items[1]!.error).toBe('erro 422');
});

it('limite por minuto: a fila inteira espera uma vez só e continua', async () => {
  const { queue, calls, waits, statuses } = setup();
  queue.add(files(5));
  await calls[0]!.fail(status(429));
  await calls[1]!.fail(status(429));
  await calls[2]!.ok();
  expect(waits.map((w) => w.ms)).toEqual([LIMIT_WAIT]);
  expect(statuses()).toEqual(['waiting', 'waiting', 'waiting', 'waiting']);
  expect(queue.getState().paused).toBe(true);
  await waits[0]!.end();
  expect(calls.slice(3).map((c) => c.name)).toEqual(['foto-1.jpg', 'foto-2.jpg', 'foto-4.jpg']);
});

it('cancelar uma interrompe o envio e abre a vaga; cancelar todas mantém só as que falharam', async () => {
  const { queue, calls, onIdle, statuses } = setup();
  queue.add(files(6));
  queue.cancel(queue.getState().items[0]!.id);
  expect(calls[0]!.signal.aborted).toBe(true);
  await tick();
  expect(calls).toHaveLength(4);
  await calls[1]!.fail(status(422));
  queue.cancelAll();
  await tick();
  expect(statuses()).toEqual(['failed']);
  expect(calls.every((c, i) => i === 1 || c.signal.aborted)).toBe(true);
  expect(calls).toHaveLength(5);
  expect(onIdle).toHaveBeenCalled();
});

it('cancelar durante a espera não tenta de novo', async () => {
  const { queue, calls, waits } = setup();
  queue.add([file(1)]);
  await calls[0]!.fail(networkError('r'));
  queue.cancel(queue.getState().items[0]!.id);
  await waits[0]!.end();
  expect(calls).toHaveLength(1);
});

it('resposta perdida com o arquivo entregue: espera a API, acha a foto e não envia de novo', async () => {
  const { queue, calls, waits, uploaded, find } = setup();
  queue.add([file(1)]);
  calls[0]!.progress(1);
  await calls[0]!.fail(networkError('r'));
  expect(waits[0]!.ms).toBe(SETTLE_WAIT);
  find.mockResolvedValueOnce(fakePhoto(1));
  await waits[0]!.end();
  expect(calls).toHaveLength(1);
  expect(uploaded).toEqual(['foto-1.jpg']);
  expect(queue.getState()).toMatchObject({ items: [], done: 1, total: 1 });
});

it('sem conseguir conferir, não envia às cegas: conta como tentativa', async () => {
  const { queue, calls, waits, find, statuses } = setup();
  queue.add([file(1)]);
  await calls[0]!.fail(networkError('r'));
  find.mockRejectedValueOnce(networkError('r'));
  await waits[0]!.end();
  expect(calls).toHaveLength(1);
  expect(waits[1]!.ms).toBe(RETRY_DELAYS[1]);
  await waits[1]!.end();
  expect(calls).toHaveLength(2);
  await calls[1]!.fail(status(422));
  expect(statuses()).toEqual(['failed']);
  // "Tentar as que falharam" também confere antes.
  find.mockResolvedValueOnce(fakePhoto(1));
  queue.retryFailed();
  await tick();
  expect(calls).toHaveLength(2);
  expect(queue.getState().done).toBe(1);
});

it('duas de mesmo nome sem resposta: não adivinha de quem é a foto, envia de novo', async () => {
  const { queue, calls, waits, find } = setup();
  queue.add([file(1), file(1)]);
  await calls[0]!.fail(networkError('r'));
  await waits[0]!.end();
  expect(find).not.toHaveBeenCalled();
  expect(calls).toHaveLength(3);
});

it('cancelada com o arquivo já entregue: espera a resposta e apaga; se não der, mostra', async () => {
  const { queue, calls, uploaded, onIdle, discard, statuses } = setup();
  queue.add(files(2));
  for (const call of calls) call.progress(1);
  queue.cancel(queue.getState().items[0]!.id);
  queue.cancelAll();
  expect(statuses()).toEqual([]);
  expect(calls.some((c) => c.signal.aborted)).toBe(false);
  expect(onIdle).not.toHaveBeenCalled();
  await calls[0]!.ok();
  discard.mockRejectedValueOnce(networkError('r'));
  await calls[1]!.ok();
  expect(discard).toHaveBeenCalledTimes(2);
  expect(uploaded).toEqual(['foto-2.jpg']);
  expect(onIdle).toHaveBeenCalledTimes(1);
});

it('sessão encerrada: nada mais sai, tudo vira falha, e dá para tentar de novo', async () => {
  const { queue, calls, onIdle, statuses } = setup();
  queue.add(files(5));
  queue.interrupt('Sua sessão terminou.');
  await tick();
  expect(calls).toHaveLength(3);
  expect(calls.every((c) => c.signal.aborted)).toBe(true);
  expect(statuses()).toEqual(Array(5).fill('failed'));
  expect(onIdle).not.toHaveBeenCalled();
  queue.retryFailed();
  await tick();
  expect(calls).toHaveLength(6);
});

it('mesmo nome: quem já ficou sem resposta impede de adivinhar, mesmo depois de terminar ou ser cancelada', async () => {
  const { queue, calls, waits, find } = setup();
  queue.add([file(1), file(1)]);
  await calls[0]!.fail(networkError('r'));
  await waits[0]!.end();
  await calls[2]!.ok();
  await calls[1]!.fail(networkError('r'));
  await waits[1]!.end();
  expect(calls).toHaveLength(4);
  await calls[3]!.ok();

  queue.add([file(2)]);
  await calls[4]!.fail(networkError('r'));
  queue.cancel(queue.getState().items[0]!.id);
  await tick();
  queue.add([file(2)]);
  await calls[5]!.fail(networkError('r'));
  await waits[3]!.end();
  expect(calls).toHaveLength(7);
  expect(find).not.toHaveBeenCalled();
});

it('cancelada durante a procura: a foto achada pelo nome não é apagada', async () => {
  const { queue, calls, waits, uploaded, find, discard } = setup();
  queue.add([file(1)]);
  await calls[0]!.fail(networkError('r'));
  let answer!: (photo: Photo) => void;
  find.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await waits[0]!.end();
  queue.cancelAll();
  answer(fakePhoto(1));
  await tick();
  expect(discard).not.toHaveBeenCalled();
  expect(uploaded).toEqual([]);
});
