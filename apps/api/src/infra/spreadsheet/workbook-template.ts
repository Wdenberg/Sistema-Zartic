import { readFile, stat } from 'node:fs/promises';
import { isCompoundFile } from './compound-file.js';
import { decryptXlsx, encryptXlsx, WrongPasswordError } from './encrypted-xlsx.js';
import { extractWorkbook, packDeflated, type ZipFile } from './safe-zip.js';

/**
 * Preenche a primeira aba de um `.xlsx` pronto e devolve o arquivo com senha (ADR-021). Só o conteúdo das células muda:
 * estilos, imagens, fórmulas, quebras de página e as outras abas ficam como no modelo.
 */
export type TemplateCell = string | number | { formula: string } | null;

export interface TemplateLayout {
  /** Textos que identificam o modelo: se algum não estiver no lugar, as posições mudaram, e nada é preenchido. */
  labels: Readonly<Record<string, string>>;
}

export type TemplateProblem = 'not_configured' | 'unreadable' | 'wrong_password' | 'unexpected_layout';
export class TemplateError extends Error {
  constructor(readonly problem: TemplateProblem, options?: ErrorOptions) {
    super(`workbook_template_${problem}`, options);
    this.name = 'TemplateError';
  }
}

export interface WorkbookTemplate {
  /** `null` apaga o conteúdo da célula. Texto vai como texto, nunca como fórmula. */
  fill(layout: TemplateLayout, cells: ReadonlyMap<string, TemplateCell>): Promise<Buffer>;
}

interface OpenedWorkbook {
  files: ZipFile[];
  sheetName: string;
  sheet: string;
  strings: string[];
}

const CELL = /<c r="([A-Z]+[0-9]+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
// Caracteres que o XML não aceita, nem escapados.
// eslint-disable-next-line no-control-regex
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const escapeXml = (text: string) => text.replace(NOT_XML, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (text: string) => text.replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all);
const textOf = (xml: string) => unescapeXml([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const normalized = (text: string) => text.replace(/\s+/g, ' ').trim();
const withoutType = (attributes: string) => attributes.replace(/\st="\w+"/, '');

/**
 * Sem o resultado salvo, qualquer programa recalcula ao abrir: o do modelo não vale para o arquivo preenchido. O tipo
 * `str` fica: sem ele, o LibreOffice mostra 0 no lugar do texto.
 */
const forgetResults = (sheet: string) =>
  sheet.replace(CELL, (cell, ref: string, attributes: string, content?: string) =>
    content?.includes('<f') ? `<c r="${ref}"${attributes.replace(/\st="(?!str")\w+"/, '')}>${content.replace(/<v>[\s\S]*?<\/v>|<v\/>/, '')}</c>` : cell,
  );

/** A primeira célula de uma fórmula compartilhada, de onde as outras a leem. */
const SHARED_FORMULA = /<f(\s[^>]*\sref="[^>]*)>/;

function render(ref: string, attributes: string, value: TemplateCell, content = ''): string {
  const head = `<c r="${ref}"${withoutType(attributes)}`;
  if (value === null) return `${head}/>`;
  if (typeof value === 'number') return `${head}><v>${value}</v></c>`;
  if (typeof value === 'object') return `${head}><f${SHARED_FORMULA.exec(content)?.[1] ?? ''}>${escapeXml(value.formula)}</f></c>`;
  return `${head} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

const required = (value: string | undefined): string => {
  if (value === undefined) throw new TemplateError('unreadable');
  return value;
};

async function openWorkbook(xlsx: Buffer): Promise<OpenedWorkbook> {
  const files = await extractWorkbook(xlsx);
  const text = (name: string) => required(files.find((f) => f.name === name)?.data.toString('utf8'));
  const workbook = text('xl/workbook.xml');
  const relations = text('xl/_rels/workbook.xml.rels');
  const id = required(/<sheet\s[^>]*?r:id="([^"]+)"/.exec(workbook)?.[1]);
  const relation = required([...relations.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${id}"`)));
  const sheetName = `xl/${required(/Target="([^"]+)"/.exec(relation)?.[1]).replace(/^\/xl\//, '')}`;
  if (!/<calcPr\b/.test(workbook)) throw new TemplateError('unreadable');

  const edits: Record<string, (xml: string) => string> = {
    'xl/workbook.xml': (xml) => xml.replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"'),
    // A ordem de cálculo salva não conhece as fórmulas novas; o Excel a refaz.
    'xl/_rels/workbook.xml.rels': (xml) => xml.replace(/<Relationship\s[^>]*relationships\/calcChain"[^>]*>/, ''),
    '[Content_Types].xml': (xml) => xml.replace(/<Override\s[^>]*calcChain[^>]*>/, ''),
  };
  const kept = files
    .filter((f) => f.name !== 'xl/calcChain.xml')
    .map(({ name, data }) => {
      const edit = edits[name] ?? (name.startsWith('xl/worksheets/sheet') ? forgetResults : null);
      return edit ? { name, data: Buffer.from(edit(data.toString('utf8'))) } : { name, data };
    });
  const sheet = required(kept.find((f) => f.name === sheetName)?.data.toString('utf8'));
  const shared = files.find((f) => f.name === 'xl/sharedStrings.xml')?.data.toString('utf8') ?? '';
  return {
    files: kept,
    sheetName,
    // O modelo foi salvo no meio da planilha: abre no começo.
    sheet: sheet.replace(/\stopLeftCell="[^"]*"/, '').replace(/<selection\s[^>]*\/>/, '<selection activeCell="A1" sqref="A1"/>'),
    strings: [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1] ?? '')),
  };
}

function checkLabels({ sheet, strings }: OpenedWorkbook, labels: TemplateLayout['labels']) {
  const found = new Map<string, string>();
  for (const [, ref = '', attributes = '', content = ''] of sheet.matchAll(CELL)) {
    if (!(ref in labels)) continue;
    const text = /\st="s"/.test(attributes) ? strings[Number(/<v>(\d+)<\/v>/.exec(content)?.[1])] : textOf(content);
    found.set(ref, normalized(text ?? ''));
  }
  const wrong = Object.entries(labels).filter(([ref, label]) => found.get(ref) !== label).map(([ref]) => ref);
  if (wrong.length) throw new TemplateError('unexpected_layout', { cause: new Error(`células: ${wrong.join(', ')}`) });
}

/** Lê o modelo de um arquivo do servidor. Trocar o arquivo vale na exportação seguinte, sem reiniciar a API. */
export class FileWorkbookTemplate implements WorkbookTemplate {
  private opened: { modifiedAt: number; workbook: Promise<OpenedWorkbook> } | null = null;

  constructor(private readonly path: string | undefined, private readonly password: string | undefined) {}

  async fill(layout: TemplateLayout, cells: ReadonlyMap<string, TemplateCell>): Promise<Buffer> {
    const password = this.password;
    if (!this.path || !password) throw new TemplateError('not_configured');
    const workbook = await this.open(this.path, password);
    checkLabels(workbook, layout.labels);

    const missing = new Set(cells.keys());
    const sheet = workbook.sheet.replace(CELL, (cell, ref: string, attributes: string, content?: string) => {
      const value = cells.get(ref);
      if (value === undefined) return cell;
      // Trocar por um valor a célula que guarda a fórmula compartilhada quebraria as outras: só outra fórmula serve.
      if (!SHARED_FORMULA.test(content ?? '') || (value !== null && typeof value === 'object')) missing.delete(ref);
      return render(ref, attributes, value, content);
    });
    if (missing.size) throw new TemplateError('unexpected_layout', { cause: new Error(`células: ${[...missing].join(', ')}`) });
    const files = workbook.files.map((file) => (file.name === workbook.sheetName ? { name: file.name, data: Buffer.from(sheet) } : file));
    return encryptXlsx(await packDeflated(files), password);
  }

  private async open(path: string, password: string): Promise<OpenedWorkbook> {
    let modifiedAt: number;
    try {
      modifiedAt = (await stat(path)).mtimeMs;
    } catch (cause) {
      throw new TemplateError((cause as { code?: string }).code === 'ENOENT' ? 'not_configured' : 'unreadable', { cause });
    }
    if (this.opened?.modifiedAt !== modifiedAt) {
      const workbook = this.load(path, password);
      this.opened = { modifiedAt, workbook };
      // Falha não fica guardada: a próxima exportação tenta de novo.
      workbook.catch(() => {
        if (this.opened?.workbook === workbook) this.opened = null;
      });
    }
    return this.opened!.workbook;
  }

  private async load(path: string, password: string): Promise<OpenedWorkbook> {
    try {
      const file = await readFile(path);
      return await openWorkbook(isCompoundFile(file) ? await decryptXlsx(file, password) : file);
    } catch (cause) {
      if (cause instanceof TemplateError) throw cause;
      throw new TemplateError(cause instanceof WrongPasswordError ? 'wrong_password' : 'unreadable', { cause });
    }
  }
}
