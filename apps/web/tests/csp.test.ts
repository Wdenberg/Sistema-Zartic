import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY } from '../csp.ts';

/**
 * XSS e CSP (ADR-013 §2.7, F05). A política de produção mora em dois lugares: `csp.ts` (que o E2E aplica ao build) e
 * o `deploy/Caddyfile` (que a manda em produção). Este teste confere que são a mesma e que nada do que o front entrega
 * depende de código inline, que a política recusa. O ESLint cobre `src/`; aqui fica o que ele não lê: `index.html`,
 * `public/` e o CSS.
 */
const ROOT = resolve(import.meta.dirname, '..');
const caddyfile = readFileSync(resolve(ROOT, '../../deploy/Caddyfile'), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const directives = (policy: string) => new Map(policy.split(';').map((d) => d.trim().split(/\s+/)).map(([name = '', ...values]) => [name, values]));
const htmlFiles = () => [join(ROOT, 'index.html'), ...files(join(ROOT, 'public')).filter((p) => p.endsWith('.html'))];

/**
 * Legado que ainda monta HTML em string (ADR-013 §2.7): as páginas estáticas dos questionários, com `esc()` em todo
 * texto, e os ids e rótulos vindos do próprio arquivo (inventário da F05). A lista só diminui.
 */
const INNER_HTML_ALLOWED: Record<string, number> = {
  'public/questionarios/form.js': 1,
  'public/questionarios/financeiro.js': 2,
};

describe('CSP do front', () => {
  it('o Caddyfile manda exatamente a política de csp.ts', () => {
    const lines = caddyfile.split('\n').filter((l) => /^\s*header\s+Content-Security-Policy\s/.test(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]?.match(/Content-Security-Policy\s+"([^"]+)"/)?.[1]).toBe(CONTENT_SECURITY_POLICY);
    expect(caddyfile).not.toMatch(/Content-Security-Policy-Report-Only/);
  });

  it('a política é a do ADR-013 §2.7, sem inline nem eval', () => {
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-|nonce-|sha(256|384|512)-|\*/);
    expect(Object.fromEntries(directives(CONTENT_SECURITY_POLICY))).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      'img-src': ["'self'", 'https:', 'data:'],
      'font-src': ["'self'"],
      'connect-src': ["'self'"],
      'object-src': ["'none'"],
      'frame-ancestors': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
    });
  });

  it('nenhuma página tem script ou estilo inline, nem handler on*= (só o bloco JSON de dados do questionário)', () => {
    const offenders = htmlFiles().flatMap((path) => {
      const html = readFileSync(path, 'utf8');
      const name = relative(ROOT, path);
      const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].filter(([, attrs = '']) => !/\bsrc=/.test(attrs) && !/type="application\/json"/.test(attrs));
      return [
        ...scripts.map(([tag]) => `${name}: ${tag}`),
        ...[...html.matchAll(/<style\b[^>]*>/g)].map(([tag]) => `${name}: ${tag}`),
        ...[...html.matchAll(/\sstyle\s*=/g)].map(() => `${name}: atributo style`),
        ...[...html.matchAll(/\son[a-z]+\s*=/g)].map(([attr]) => `${name}: ${attr.trim()}`),
        ...[...html.matchAll(/(?:src|href)\s*=\s*"(?:https?:)?\/\//g)].map(([attr]) => `${name}: ${attr} (origem externa)`),
      ];
    });
    expect(offenders).toEqual([]);
  });

  it('o CSS não busca nada fora do app (sem Google Fonts nem url() externa)', () => {
    const css = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'public'))].filter((p) => p.endsWith('.css'));
    const offenders = css.filter((path) => /@import|url\(\s*['"]?(?:https?:)?\/\//.test(readFileSync(path, 'utf8'))).map((p) => relative(ROOT, p));
    expect(offenders).toEqual([]);
  });

  it('innerHTML só nos questionários do inventário, sem aumentar', () => {
    const counts = Object.fromEntries(
      files(join(ROOT, 'public'))
        .filter((p) => p.endsWith('.js'))
        .map((p): [string, number] => [relative(ROOT, p), (readFileSync(p, 'utf8').match(/\.(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write/g) ?? []).length])
        .filter(([, n]) => n > 0),
    );
    expect(counts).toEqual(INNER_HTML_ALLOWED);
  });

  it('o questionário financeiro guarda o rascunho só na aba (sessionStorage) e apaga o que sobrou no localStorage', () => {
    const js = readFileSync(join(ROOT, 'public/questionarios/financeiro.js'), 'utf8');
    expect(js.match(/localStorage\.\w+/g)).toEqual(['localStorage.removeItem']);
    expect(js).toMatch(/sessionStorage\.setItem\(KEY/);
    expect(js).toMatch(/sessionStorage\.getItem\(KEY/);
  });
});
