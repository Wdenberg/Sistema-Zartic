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

/** Rotas de um teste de tela: devolve a resposta, ou `undefined` para "rota fora do teste". */
export type Route = (request: Request, url: URL) => Response | undefined | Promise<Response | undefined>;

/**
 * API falsa de uma tela de módulo: `/api/auth/me` com os escopos dados e as rotas do teste; o resto responde 404 no
 * envelope. Devolve as requisições enviadas, para conferir método, caminho, query e corpo.
 */
export function stubModuleApi(scopes: string[], route: Route): Request[] {
  return stubApi(async (request) => {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/api/auth/me') return json(200, fakeMe(scopes));
    const response = await route(request, url);
    return response ?? apiError(404, 'NOT_FOUND', `Rota fora do teste: ${request.method} ${pathOf(request)}`);
  });
}

/** As requisições que não são o `/me`, como `MÉTODO caminho?query`. */
export const callsOf = (sent: Request[]) =>
  sent.filter((request) => pathOf(request) !== '/api/auth/me').map((request) => {
    const url = new URL(request.url);
    return `${request.method} ${url.pathname}${url.search}`;
  });

/** `400 VALIDATION_ERROR` com erros de campo em `details.fields`, como a API manda (`SPEC.md` §8.3). */
export const validationError = (fields: { field: string; message: string }[], message = 'Confira os campos destacados.') =>
  json(400, { error: { code: 'VALIDATION_ERROR', message, details: { fields }, requestId: 'req-validacao' } });
