/**
 * Leitura do export do D1 da versão Sites (B10). Dois formatos:
 *
 * - **SQL** de `wrangler d1 export --output <arquivo>.sql` (o mesmo formato do `.dump` do SQLite):
 *   `CREATE TABLE` dá a ordem das colunas e cada `INSERT INTO "<tabela>" VALUES(...)` vira uma linha.
 *   Valores aceitos: texto (`'...'`, com `''`), número, `NULL`, blob (`X'..'`), e as expressões que o dump usa
 *   para texto com quebra de linha ou caractere de controle: `replace(...)`, `char(...)`, `unistr(...)` e `||`.
 *   Os outros comandos (`PRAGMA`, `CREATE INDEX`...) são ignorados.
 * - **JSON**: `{ "<tabela>": [ { "<coluna>": valor } ] }` (ou dentro de `{ "tables": ... }`). Cada tabela também pode
 *   vir no formato de `wrangler d1 execute --json --command "SELECT * FROM <tabela>"`: `[{ "results": [...] }]`.
 *
 * Só lê: nada aqui conhece as regras da migração.
 */

export type D1Row = Record<string, unknown>;

export interface D1Export {
  format: 'sql' | 'json';
  /** Linhas por tabela, com o nome da tabela em minúsculas. */
  tables: Map<string, D1Row[]>;
}

export class D1ExportError extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * @param knownColumns ordem das colunas das tabelas conhecidas, usada quando o `INSERT` não lista as colunas e o
 * arquivo não tem o `CREATE TABLE` da tabela.
 */
export function parseD1Export(text: string, knownColumns: Readonly<Record<string, readonly string[]>> = {}): D1Export {
  const body = text.replace(/^\uFEFF/, '');
  const first = body.trimStart()[0];
  if (first === '{' || first === '[') return { format: 'json', tables: parseJsonExport(body) };
  return { format: 'sql', tables: new SqlDumpReader(body, knownColumns).read() };
}

// ───────────────────────────── JSON ─────────────────────────────

function parseJsonExport(text: string): Map<string, D1Row[]> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new D1ExportError('O arquivo JSON do export não é válido.');
  }
  const root = isRecord(parsed) && isRecord(parsed.tables) ? parsed.tables : parsed;
  if (!isRecord(root)) throw new D1ExportError('O JSON do export precisa ser um objeto { "<tabela>": [linhas] }.');

  const tables = new Map<string, D1Row[]>();
  for (const [name, value] of Object.entries(root)) {
    if (!Array.isArray(value)) throw new D1ExportError(`A tabela "${name}" do JSON precisa ser uma lista de linhas.`);
    // Saída de `wrangler d1 execute --json`: [{ results: [...], success, meta }]
    const rows = value.length > 0 && value.every((v) => isRecord(v) && Array.isArray(v.results)) ? value.flatMap((v) => (v as { results: unknown[] }).results) : value;
    if (!rows.every(isRecord)) throw new D1ExportError(`A tabela "${name}" do JSON tem linha que não é um objeto.`);
    tables.set(name.toLowerCase(), [...(tables.get(name.toLowerCase()) ?? []), ...(rows as D1Row[])]);
  }
  return tables;
}

// ───────────────────────────── SQL ─────────────────────────────

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_$]/;
const CONSTRAINT_WORDS = new Set(['constraint', 'primary', 'unique', 'check', 'foreign']);

class SqlDumpReader {
  private pos = 0;
  private readonly columns = new Map<string, string[]>();
  private readonly tables = new Map<string, D1Row[]>();

  constructor(
    private readonly s: string,
    private readonly knownColumns: Readonly<Record<string, readonly string[]>>,
  ) {}

  read(): Map<string, D1Row[]> {
    for (;;) {
      this.skipSpace();
      if (this.eof()) break;
      const start = this.pos;
      const word = this.peekWord();
      if (word === 'create' && this.isCreateTable()) this.readCreateTable();
      else if (word === 'insert' || word === 'replace') this.readInsert();
      else this.skipStatement();
      if (this.pos === start) throw this.error('comando não reconhecido');
    }
    return this.tables;
  }

  // ── comandos ──

  private isCreateTable(): boolean {
    const save = this.pos;
    this.readWord();
    this.skipSpace();
    let word = this.peekWord();
    if (word === 'temp' || word === 'temporary') {
      this.readWord();
      this.skipSpace();
      word = this.peekWord();
    }
    this.pos = save;
    return word === 'table';
  }

  private readCreateTable() {
    this.readWord(); // CREATE
    this.skipSpace();
    if (['temp', 'temporary'].includes(this.peekWord() ?? '')) this.readWord();
    this.skipSpace();
    this.readWord(); // TABLE
    this.skipSpace();
    if (this.peekWord() === 'if') {
      this.readWord(); // IF
      this.skipSpace();
      this.readWord(); // NOT
      this.skipSpace();
      this.readWord(); // EXISTS
    }
    const table = this.readTableName();
    this.skipSpace();
    if (this.s[this.pos] !== '(') {
      this.skipStatement(); // CREATE TABLE ... AS SELECT: sem colunas a ler
      return;
    }
    this.pos++;
    const cols: string[] = [];
    for (;;) {
      this.skipSpace();
      const word = this.peekWord();
      if (word && CONSTRAINT_WORDS.has(word)) {
        this.skipUntilTopLevel([',', ')']);
      } else {
        cols.push(this.readIdent());
        this.skipUntilTopLevel([',', ')']);
      }
      const ch = this.s[this.pos];
      if (ch === ',') {
        this.pos++;
        continue;
      }
      if (ch === ')') {
        this.pos++;
        break;
      }
      throw this.error('definição de tabela incompleta');
    }
    this.columns.set(table, cols);
    this.skipStatement();
  }

  private readInsert() {
    const first = this.readWord(); // INSERT | REPLACE
    this.skipSpace();
    if (first === 'insert' && this.peekWord() === 'or') {
      this.readWord();
      this.skipSpace();
      this.readWord(); // REPLACE | IGNORE | ABORT | FAIL | ROLLBACK
      this.skipSpace();
    }
    if (this.readWord() !== 'into') throw this.error('esperado INTO');
    const table = this.readTableName();
    this.skipSpace();

    let cols: readonly string[] | undefined;
    if (this.s[this.pos] === '(') {
      this.pos++;
      const list: string[] = [];
      for (;;) {
        this.skipSpace();
        list.push(this.readIdent());
        this.skipSpace();
        const ch = this.s[this.pos++];
        if (ch === ')') break;
        if (ch !== ',') throw this.error('lista de colunas inválida');
      }
      cols = list;
      this.skipSpace();
    }
    if (this.readWord() !== 'values') throw this.error('só INSERT ... VALUES é aceito');
    cols ??= this.columns.get(table) ?? this.knownColumns[table];

    const rows = this.tables.get(table) ?? [];
    for (;;) {
      this.skipSpace();
      if (this.s[this.pos] !== '(') throw this.error('esperado "(" com os valores');
      this.pos++;
      const values: unknown[] = [];
      for (;;) {
        this.skipSpace();
        values.push(this.readExpression());
        this.skipSpace();
        const ch = this.s[this.pos++];
        if (ch === ')') break;
        if (ch !== ',') throw this.error('valores mal separados');
      }
      if (cols && values.length !== cols.length) throw this.error(`a tabela "${table}" tem ${cols.length} colunas, mas o INSERT trouxe ${values.length} valores`);
      const keys = cols ?? values.map((_, i) => `$${i}`);
      rows.push(Object.fromEntries(keys.map((k, i) => [k, values[i]])));
      this.skipSpace();
      if (this.s[this.pos] === ',') {
        this.pos++;
        continue;
      }
      break;
    }
    this.tables.set(table, rows);
    this.skipSpace();
    if (this.s[this.pos] === ';') this.pos++;
    else if (!this.eof()) throw this.error('esperado ";" no fim do INSERT');
  }

  // ── expressões dos valores ──

  private readExpression(): unknown {
    let value = this.readUnary();
    for (;;) {
      this.skipSpace();
      if (this.s.startsWith('||', this.pos)) {
        this.pos += 2;
        this.skipSpace();
        value = toText(value) + toText(this.readUnary());
      } else {
        return value;
      }
    }
  }

  private readUnary(): unknown {
    const ch = this.s[this.pos];
    if (ch === '-' || ch === '+') {
      this.pos++;
      this.skipSpace();
      const v = this.readUnary();
      if (typeof v !== 'number') throw this.error('sinal antes de valor não numérico');
      return ch === '-' ? -v : v;
    }
    if (ch === "'") return this.readString();
    if ((ch === 'x' || ch === 'X') && this.s[this.pos + 1] === "'") {
      this.pos++;
      const hex = this.readString();
      if (!/^(?:[0-9a-fA-F]{2})*$/.test(hex)) throw this.error('blob inválido');
      return Uint8Array.from(Buffer.from(hex, 'hex'));
    }
    if (ch !== undefined && /[0-9.]/.test(ch)) return this.readNumber();
    if (ch === '(') {
      this.pos++;
      this.skipSpace();
      const v = this.readExpression();
      this.skipSpace();
      if (this.s[this.pos++] !== ')') throw this.error('parêntese não fechado');
      return v;
    }
    if (ch !== undefined && IDENT_START.test(ch)) {
      const word = this.readWord();
      if (word === 'null') return null;
      if (word === 'true') return 1;
      if (word === 'false') return 0;
      this.skipSpace();
      if (this.s[this.pos] !== '(') throw this.error(`valor não reconhecido: ${word}`);
      this.pos++;
      const args: unknown[] = [];
      this.skipSpace();
      if (this.s[this.pos] === ')') this.pos++;
      else {
        for (;;) {
          this.skipSpace();
          args.push(this.readExpression());
          this.skipSpace();
          const sep = this.s[this.pos++];
          if (sep === ')') break;
          if (sep !== ',') throw this.error('argumentos mal separados');
        }
      }
      return this.callFunction(word, args);
    }
    throw this.error('valor não reconhecido');
  }

  private callFunction(name: string, args: unknown[]): unknown {
    switch (name) {
      case 'replace': {
        const [text, from, to] = args.map(toText) as [string, string, string];
        if (args.length !== 3) break;
        return from === '' ? text : text.split(from).join(to);
      }
      case 'char': {
        const codes = args.map((a) => Number(a));
        if (codes.some((c) => !isCodePoint(c))) throw this.error('código inválido em char()');
        return String.fromCodePoint(...codes);
      }
      case 'unistr':
        if (args.length !== 1) break;
        return unistr(toText(args[0]), (m) => this.error(m));
      default:
        break;
    }
    throw this.error(`função não suportada no valor: ${name}(...)`);
  }

  private readString(): string {
    // posição no apóstrofo de abertura
    this.pos++;
    let out = '';
    for (;;) {
      const next = this.s.indexOf("'", this.pos);
      if (next < 0) throw this.error('texto sem apóstrofo de fechamento');
      out += this.s.slice(this.pos, next);
      this.pos = next + 1;
      if (this.s[this.pos] === "'") {
        out += "'";
        this.pos++;
        continue;
      }
      return out;
    }
  }

  private readNumber(): number {
    const m = /^(?:0x[0-9a-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(this.s.slice(this.pos, this.pos + 64));
    if (!m) throw this.error('número inválido');
    this.pos += m[0].length;
    return Number(m[0]);
  }

  // ── identificadores e palavras ──

  private readTableName(): string {
    this.skipSpace();
    let name = this.readIdent();
    this.skipSpace();
    if (this.s[this.pos] === '.') {
      // esquema.tabela (main.customers)
      this.pos++;
      this.skipSpace();
      name = this.readIdent();
    }
    return name.toLowerCase();
  }

  private readIdent(): string {
    const ch = this.s[this.pos];
    const close = ch === '"' ? '"' : ch === '`' ? '`' : ch === '[' ? ']' : null;
    if (close) {
      let out = '';
      this.pos++;
      for (;;) {
        const next = this.s.indexOf(close, this.pos);
        if (next < 0) throw this.error('identificador sem fechamento');
        out += this.s.slice(this.pos, next);
        this.pos = next + 1;
        if (close !== ']' && this.s[this.pos] === close) {
          out += close;
          this.pos++;
          continue;
        }
        return out;
      }
    }
    if (ch === undefined || !IDENT_START.test(ch)) throw this.error('identificador esperado');
    const start = this.pos;
    while (this.pos < this.s.length && IDENT_PART.test(this.s[this.pos] as string)) this.pos++;
    return this.s.slice(start, this.pos);
  }

  private peekWord(): string | null {
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.pos, this.pos + 32));
    return m ? m[0].toLowerCase() : null;
  }

  private readWord(): string {
    const word = this.peekWord();
    if (!word) throw this.error('palavra-chave esperada');
    this.pos += word.length;
    return word;
  }

  // ── navegação ──

  private eof() {
    return this.pos >= this.s.length;
  }

  private skipSpace() {
    for (;;) {
      while (this.pos < this.s.length && /\s/.test(this.s[this.pos] as string)) this.pos++;
      if (this.s.startsWith('--', this.pos)) {
        const end = this.s.indexOf('\n', this.pos);
        this.pos = end < 0 ? this.s.length : end + 1;
      } else if (this.s.startsWith('/*', this.pos)) {
        const end = this.s.indexOf('*/', this.pos + 2);
        if (end < 0) throw this.error('comentário sem fechamento');
        this.pos = end + 2;
      } else {
        return;
      }
    }
  }

  /** Avança até um dos delimitadores fora de parênteses, textos e identificadores entre aspas (sem consumi-lo). */
  private skipUntilTopLevel(stops: string[]) {
    let depth = 0;
    while (!this.eof()) {
      this.skipSpace();
      const ch = this.s[this.pos] as string;
      if (depth === 0 && stops.includes(ch)) return;
      if (ch === "'") this.readString();
      else if (ch === '"' || ch === '`' || ch === '[') this.readIdent();
      else {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        this.pos++;
      }
    }
  }

  /** Pula o comando inteiro, até o `;` que o termina. */
  private skipStatement() {
    this.skipUntilTopLevel([';']);
    if (!this.eof()) this.pos++;
  }

  private error(reason: string): D1ExportError {
    const line = this.s.slice(0, this.pos).split('\n').length;
    return new D1ExportError(`Export SQL inválido na linha ${line}: ${reason}.`);
  }
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8');
  return String(value);
}

/** `unistr()` do SQLite: `\\`, `\XXXX`, `\uXXXX`, `\+XXXXXX` e `\UXXXXXXXX`. */
function unistr(text: string, fail: (message: string) => Error): string {
  return text.replace(/\\(\\|u[0-9a-fA-F]{4}|\+[0-9a-fA-F]{6}|U[0-9a-fA-F]{8}|[0-9a-fA-F]{4})|\\/g, (match, esc: string | undefined) => {
    if (esc === undefined) throw fail('escape inválido em unistr()');
    if (esc === '\\') return '\\';
    const code = parseInt(/^[uU+]/.test(esc) ? esc.slice(1) : esc, 16);
    if (!isCodePoint(code)) throw fail('código inválido em unistr()');
    return String.fromCodePoint(code);
  });
}

const isCodePoint = (c: number) => Number.isInteger(c) && c >= 0 && c <= 0x10ffff;
