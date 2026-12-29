import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Fim do legado (ADR-013 §2.3 e §2.13): as pontes `window.Zartic*` e os scripts clássicos saíram com o último F04. O
 * ESLint recusa os globais em `src/`; este teste confere o que ele não lê: o `index.html` e os arquivos de `public/`.
 */
const ROOT = resolve(import.meta.dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe('sem legado', () => {
  it('nenhum global window.Zartic* no index.html nem em public/', () => {
    const offenders = [join(ROOT, 'index.html'), ...files(join(ROOT, 'public'))]
      .filter((path) => /\.(html|js|mjs|json)$/.test(path))
      .filter((path) => /\bZartic(Api|Session|LegacyMount|Articles|Core|Icons|[A-Z][a-z]+)\b/.test(readFileSync(path, 'utf8')))
      .map((path) => relative(ROOT, path));
    expect(offenders).toEqual([]);
  });

  it('o index.html só carrega o app: nenhum script clássico, nem public/legacy/', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    expect([...html.matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag)).toEqual(['<script type="module" src="/src/main.tsx">']);
    expect(() => statSync(join(ROOT, 'public', 'legacy'))).toThrow();
  });
});
