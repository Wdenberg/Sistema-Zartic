/**
 * Content-Security-Policy do front (ADR-013 §2.7, F05). Sem `'unsafe-inline'` nem `'unsafe-eval'`: o app é só JSX
 * (o `style={{…}}` do React passa pela CSSOM, que a política permite), as fontes são do próprio app e as páginas dos
 * questionários carregam scripts e estilos de arquivos.
 *
 * - Produção: o deploy/Caddyfile manda esta mesma política nas respostas do front (tests/csp.test.ts confere o texto).
 * - E2E: o `vite preview` serve o build com ela, e o E2E falha em qualquer violação (e2e/fixtures.ts). Esse é o modo de
 *   teste da política antes de valer em produção.
 * - `img-src https:`: imagens externas por `https:` (evidências, RN-32); `data:` para ícones embutidos no CSS.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' https: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
