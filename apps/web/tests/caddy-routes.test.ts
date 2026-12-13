import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appPathPatterns, MODULE_IDS } from '../src/app/routes.ts';

// O Caddy entrega o index.html só nas rotas do app (ADR-013 §2.2 e §2.6). Se a lista do Caddyfile e a do app divergirem,
// uma rota nova responde 404 em produção, ou um caminho que não é do app passa a responder o index.html.
const caddyfile = readFileSync(new URL('../../../deploy/Caddyfile', import.meta.url), 'utf8');

function caddyAppPaths(): string[] {
  const line = caddyfile.split('\n').find((l) => /^\s*@app\s+path\s/.test(l));
  if (!line) throw new Error('matcher "@app path ..." não encontrado no deploy/Caddyfile');
  return line.trim().split(/\s+/).slice(2);
}

describe('rotas do app no deploy/Caddyfile', () => {
  it('o matcher @app tem exatamente as rotas do app', () => {
    expect([...caddyAppPaths()].sort()).toEqual([...appPathPatterns()].sort());
  });

  it('cada módulo entra com o caminho e as sub-rotas', () => {
    const paths = caddyAppPaths();
    for (const id of MODULE_IDS) {
      expect(paths).toContain(`/${id}`);
      expect(paths).toContain(`/${id}/*`);
    }
  });

  it('o fallback reescreve só o matcher @app para o index.html', () => {
    expect(caddyfile).toMatch(/^\s*rewrite @app \/index\.html\s*$/m);
    expect(caddyfile).not.toMatch(/try_files[^\n]*index\.html/);
  });
});
