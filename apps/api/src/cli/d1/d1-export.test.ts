import { describe, expect, it } from 'vitest';
import { D1ExportError, parseD1Export } from './d1-export.js';

describe('parseD1Export — SQL do wrangler d1 export', () => {
  it('usa a ordem do CREATE TABLE, ignora outros comandos e comentários', () => {
    const sql = [
      'PRAGMA defer_foreign_keys=TRUE;',
      '-- comentário; com ponto e vírgula',
      'CREATE TABLE "Customers" (id TEXT NOT NULL, name TEXT, active INTEGER DEFAULT 1, PRIMARY KEY (id), CONSTRAINT x UNIQUE (name));',
      '/* bloco; */ CREATE INDEX ix ON customers(name);',
      `INSERT INTO "Customers" VALUES('c1','Cliente; com ''aspas''',1);`,
      'INSERT INTO main.customers (name, id) VALUES (NULL, \'c2\'), (\'Outro\', \'c3\');',
    ].join('\n');
    const result = parseD1Export(sql);
    expect(result.format).toBe('sql');
    expect(result.tables.get('customers')).toEqual([
      { id: 'c1', name: "Cliente; com 'aspas'", active: 1 },
      { name: null, id: 'c2' },
      { name: 'Outro', id: 'c3' },
    ]);
  });

  it('lê as expressões que o dump usa para quebra de linha e caracteres especiais', () => {
    const sql = [
      'CREATE TABLE t (a, b, c, d, e, f);',
      `INSERT INTO t VALUES(replace('linha 1\\nlinha 2','\\n',char(10)), 'x' || char(9) || 'y', unistr('caf\\00e9 \\+01F600'), X'414243', -12.5, +3);`,
    ].join('\n');
    const [row] = parseD1Export(sql).tables.get('t') ?? [];
    expect(row?.a).toBe('linha 1\nlinha 2');
    expect(row?.b).toBe('x\ty');
    expect(row?.c).toBe('café 😀');
    expect(Buffer.from(row?.d as Uint8Array).toString('utf8')).toBe('ABC');
    expect(row?.e).toBe(-12.5);
    expect(row?.f).toBe(3);
  });

  it('usa a ordem conhecida quando o arquivo não tem o CREATE TABLE; sem ela, chaves posicionais', () => {
    const sql = `INSERT INTO sync_state VALUES('o','tasks');\nINSERT INTO outra VALUES(1, 2);`;
    const tables = parseD1Export(sql, { sync_state: ['owner_id', 'resource'] }).tables;
    expect(tables.get('sync_state')).toEqual([{ owner_id: 'o', resource: 'tasks' }]);
    expect(tables.get('outra')).toEqual([{ $0: 1, $1: 2 }]);
  });

  it('recusa SQL malformado com a linha, sem vazar o valor', () => {
    const run = (sql: string) => () => parseD1Export(sql);
    expect(run("CREATE TABLE t (a);\nINSERT INTO t VALUES('segredo")).toThrow(D1ExportError);
    expect(run("CREATE TABLE t (a);\nINSERT INTO t VALUES('segredo")).toThrow(/linha 2/);
    expect(run("CREATE TABLE t (a);\nINSERT INTO t VALUES('segredo")).not.toThrow(/segredo/);
    expect(run('CREATE TABLE t (a);\nINSERT INTO t VALUES(char(99999999));')).toThrow(D1ExportError);
    expect(run("CREATE TABLE t (a);\nINSERT INTO t VALUES(unistr('\\+FFFFFF'));")).toThrow(D1ExportError);
    expect(run('CREATE TABLE t (a);\nINSERT INTO t VALUES(lower(1));')).toThrow(/lower/);
  });
});

describe('parseD1Export — JSON', () => {
  it('aceita { tabela: [linhas] }, { tables: {...} } e a saída de wrangler d1 execute --json', () => {
    expect(parseD1Export('{"Customers":[{"id":"c1"}]}').tables.get('customers')).toEqual([{ id: 'c1' }]);
    expect(parseD1Export('﻿{"tables":{"customers":[{"id":"c1"}]}}').tables.get('customers')).toEqual([{ id: 'c1' }]);
    const wrangler = JSON.stringify({ customers: [{ results: [{ id: 'c1' }, { id: 'c2' }], success: true, meta: {} }] });
    expect(parseD1Export(wrangler).tables.get('customers')).toEqual([{ id: 'c1' }, { id: 'c2' }]);
  });

  it('recusa JSON inválido ou fora do formato', () => {
    expect(() => parseD1Export('{"customers":')).toThrow(D1ExportError);
    expect(() => parseD1Export('{"customers":{}}')).toThrow(/lista de linhas/);
    expect(() => parseD1Export('{"customers":[1]}')).toThrow(/não é um objeto/);
  });
});
