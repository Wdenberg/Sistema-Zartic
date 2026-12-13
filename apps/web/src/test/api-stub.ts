import { vi } from 'vitest';

/**
 * Apoio dos testes de componente: simula a API trocando o `fetch` global, que a instância do navegador do cliente
 * (`src/api/client.ts`) chama a cada requisição. Dados fictícios; nenhuma chamada sai da máquina.
 */

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-request-id': 'srv-id' } });

/** Resposta no envelope de erro da API (`SPEC.md` §10). */
export const apiError = (status: number, code: string, message: string, requestId = 'req-do-envelope') =>
  json(status, { error: { code, message, details: null, requestId } });

export const noContent = () => new Response(null, { status: 204 });

export const pathOf = (request: Request) => new URL(request.url).pathname;

export type ApiHandler = (request: Request) => Response | Promise<Response>;

/** Troca o `fetch` global e devolve as requisições enviadas (cópias, para ler o corpo). Desfazer com `vi.unstubAllGlobals`. */
export function stubApi(handler: ApiHandler): Request[] {
  const sent: Request[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    sent.push(request.clone());
    return handler(request);
  });
  return sent;
}

/** Uma resposta que só chega quando o teste mandar (para ver o estado "enviando"). */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

export const fakeMe = (scopes: string[], role: 'owner' | 'member' = 'member') => ({
  user: { id: '00000000-0000-4000-8000-000000000001', organizationId: '00000000-0000-4000-8000-000000000002', name: 'Pessoa Fictícia', email: 'pessoa@empresa.invalid', role },
  scopes,
});
