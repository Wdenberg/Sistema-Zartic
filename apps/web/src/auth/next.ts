import { MODULE_IDS } from '../app/routes.ts';

/** Origem fictícia só para o `URL` normalizar o caminho; nunca é usada para navegar. */
const BASE = 'https://app.zartic.invalid';
/** Rota de tela legada no caminho `/` (`/#/customers`), como o `loginRedirectUrl` do cliente monta. */
const LEGACY_ROUTE = /^#\/[A-Za-z]+$/;
/**
 * Uma única `/` no início, sem `\`, espaço nem caractere de controle: `//host`, `/\host` e `/<tab>/host` levam o
 * navegador a outra origem.
 */
// eslint-disable-next-line no-control-regex -- motivo: a regra é justamente recusar caracteres de controle.
const SINGLE_SLASH_PATH = /^\/(?![/\\])[^\s\\\u0000-\u001f\u007f]*$/;
const MODULES: readonly string[] = MODULE_IDS;

/**
 * Para onde ir depois do login (ADR-013 §2.6). Só valem rotas do app e as páginas de `/questionarios/` (o caminho de
 * volta do `forward_auth` do proxy, ADR-013 §2.13); qualquer outro valor vira `/`, sem *open redirect*:
 * - `/` com a rota legada no fragmento (`/#/customers`), e só ela: outro fragmento sai;
 * - `/<módulo>` e as sub-rotas, com a query e sem fragmento;
 * - `/questionarios/<página>`, com a query (`?vaga=<id>`) e sem fragmento.
 * `/login` e `/convite` também viram `/`. O caminho é conferido depois de normalizado (`/questionarios/../x` é `/x`).
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || raw.length > 2048 || !SINGLE_SLASH_PATH.test(raw)) return '/';
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return '/';
  }
  if (url.origin !== BASE) return '/';
  const { pathname, search, hash } = url;
  if (pathname === '/') return LEGACY_ROUTE.test(hash) ? `/${hash}` : '/';
  if (pathname.startsWith('/questionarios/')) return `${pathname}${search}`;
  const top = pathname.split('/')[1] ?? '';
  return MODULES.includes(top) ? `${pathname}${search}` : '/';
}
