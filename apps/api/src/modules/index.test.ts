import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { appModules } from './index.js';

// Lista de módulos (ADR-017): rotas novas só chegam à API por um `*.module.ts` listado em `index.ts`.
const here = path.dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here, { recursive: true, encoding: 'utf8' }).map((f) => f.split(path.sep).join('/'));
const moduleFiles = files.filter((f) => f.endsWith('.module.ts')).sort();
const routeDirs = [...new Set(files.filter((f) => f.endsWith('.routes.ts')).map((f) => path.posix.dirname(f)))].sort();
const listed = [...readFileSync(path.join(here, 'index.ts'), 'utf8').matchAll(/from '\.\/(.+\.module)\.js'/g)].map((m) => `${m[1]}.ts`).sort();

describe('src/modules/index.ts', () => {
  it('todo diretório com rotas tem exatamente um *.module.ts', () => {
    expect(routeDirs.length).toBeGreaterThan(0);
    for (const dir of routeDirs) {
      expect(moduleFiles.filter((f) => path.posix.dirname(f) === dir), dir).toHaveLength(1);
    }
  });

  it('importa todo *.module.ts e só eles, cada um uma vez na lista', () => {
    expect(listed).toEqual(moduleFiles);
    expect(appModules).toHaveLength(moduleFiles.length);
    expect(new Set(appModules).size).toBe(appModules.length);
  });

  it('o nome de cada módulo é o do diretório dele', () => {
    expect(appModules.map((m) => m.name).sort()).toEqual(moduleFiles.map((f) => path.posix.basename(path.posix.dirname(f))).sort());
  });

  it('lista os módulos em ordem alfabética do nome, sem repetição', () => {
    const names = appModules.map((m) => m.name);
    expect(names).toEqual([...names].sort());
    expect(new Set(names).size).toBe(names.length);
  });
});
