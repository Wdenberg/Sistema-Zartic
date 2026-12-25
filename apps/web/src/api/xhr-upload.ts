import type { Transport } from './session-fetch.ts';

/**
 * Envio por `XMLHttpRequest`: o `fetch` não informa quanto do corpo já foi. Recebe a requisição que a camada de sessão
 * montou (CSRF, `X-Request-Id`) e devolve uma `Response`, como o `fetch`: falha de rede rejeita com `TypeError`, e o
 * cancelamento, com `AbortError`. `onProgress` vai de 0 a 1.
 */
export function xhrTransport(onProgress: (sent: number) => void): Transport {
  return async (request) => {
    const body = await request.blob();
    return new Promise<Response>((resolve, reject) => {
      const aborted = () => reject(new DOMException('Envio cancelado.', 'AbortError'));
      if (request.signal.aborted) return aborted();
      const xhr = new XMLHttpRequest();
      const abort = () => xhr.abort();
      request.signal.addEventListener('abort', abort);
      xhr.open(request.method, request.url);
      request.headers.forEach((value, name) => xhr.setRequestHeader(name, value));
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
      };
      xhr.onload = () => {
        const headers = new Headers();
        for (const line of xhr.getAllResponseHeaders().split('\r\n')) {
          const at = line.indexOf(':');
          if (at > 0) headers.append(line.slice(0, at), line.slice(at + 1).trim());
        }
        resolve(new Response(xhr.responseText || null, { status: xhr.status, headers }));
      };
      xhr.onerror = () => reject(new TypeError('Falha de rede no envio.'));
      xhr.onabort = aborted;
      xhr.onloadend = () => request.signal.removeEventListener('abort', abort);
      xhr.send(body);
    });
  };
}
