/**
 * Carregado na API do E2E por `NODE_OPTIONS=--import` (env.ts): leva as chamadas ao Auvo para o servidor simulado.
 * Fica aqui, e não numa variável de ambiente da API, para o produto não ter como mandar as credenciais do Auvo a outro
 * endereço. Sem E2E_AUVO_URL, falha: o E2E nunca chama o Auvo de verdade.
 */
const AUVO_ORIGIN = 'https://api.auvo.com.br';
const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== AUVO_ORIGIN) return realFetch(input, init);
  if (!process.env.E2E_AUVO_URL || input instanceof Request) throw new Error('E2E: chamada ao Auvo fora do servidor simulado.');
  return realFetch(new URL(`${url.pathname}${url.search}`, process.env.E2E_AUVO_URL), init);
};
