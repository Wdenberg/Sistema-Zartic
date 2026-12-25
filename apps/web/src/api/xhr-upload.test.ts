import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { xhrTransport } from './xhr-upload.ts';

class FakeXhr {
  static last: FakeXhr;
  upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  onloadend?: () => void;
  status = 201;
  responseText = '{"id":1}';
  headers: Record<string, string> = {};
  sent: Blob | null = null;
  opened: string[] = [];
  constructor() {
    FakeXhr.last = this;
  }
  open(...args: string[]) {
    this.opened = args;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  getAllResponseHeaders() {
    return 'content-type: application/json\r\nx-request-id: abc: d\r\n';
  }
  send(body: Blob) {
    this.sent = body;
  }
  abort() {
    this.onabort?.();
  }
}
beforeEach(() => void vi.stubGlobal('XMLHttpRequest', FakeXhr));
afterEach(() => void vi.unstubAllGlobals());

const start = async (signal?: AbortSignal) => {
  const progress: number[] = [];
  FakeXhr.last = new FakeXhr();
  const response = xhrTransport((n) => progress.push(n))({ method: 'POST', url: 'http://app.invalid/api/x', headers: new Headers({ 'X-CSRF-Token': 't' }), body: new Blob(['corpo']), signal: signal ?? new AbortController().signal });
  response.catch(() => {});
  await vi.waitFor(() => expect(FakeXhr.last.sent).not.toBeNull());
  return { response, progress, xhr: FakeXhr.last };
};

it('leva método, cabeçalhos e corpo, informa o progresso e devolve a resposta', async () => {
  const { response, progress, xhr } = await start();
  expect(xhr.opened).toEqual(['POST', 'http://app.invalid/api/x']);
  expect(xhr.headers['x-csrf-token']).toBe('t');
  expect(await xhr.sent!.text()).toBe('corpo');
  xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
  xhr.upload.onprogress?.({ lengthComputable: false, loaded: 1, total: 0 });
  xhr.onload?.();
  const answer = await response;
  expect([answer.status, answer.headers.get('x-request-id'), await answer.json()]).toEqual([201, 'abc: d', { id: 1 }]);
  expect(progress).toEqual([0.25]);
});

it('falha de rede é TypeError; cancelar é AbortError', async () => {
  const failed = await start();
  failed.xhr.onerror?.();
  await expect(failed.response).rejects.toBeInstanceOf(TypeError);
  const controller = new AbortController();
  const canceled = await start(controller.signal);
  controller.abort();
  await expect(canceled.response).rejects.toMatchObject({ name: 'AbortError' });
});
