import { inflateSync } from 'node:zlib';

/** Texto de um PDF gerado pelo pdfmake, página a página e sem espaços. Só para testes: supõe fontes com `ToUnicode`. */
export function pdfPages(pdf: Buffer): string[] {
  const raw = pdf.toString('latin1');
  const objects = new Map<string, string>();
  for (const m of raw.matchAll(/(\d+) 0 obj\s([\s\S]*?)\sendobj/g)) objects.set(m[1]!, m[2]!);
  const streamOf = (id: string) => {
    const [head = '', body = ''] = (objects.get(id) ?? '').split(/stream\r?\n/);
    return head.includes('/FlateDecode') ? inflateSync(Buffer.from(body, 'latin1')).toString('latin1') : body;
  };
  const utf16 = (hex: string) => Buffer.from(hex, 'hex').swap16().toString('utf16le');

  const fonts = new Map<string, Map<number, string>>();
  for (const [, name, id] of raw.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const cmapId = /\/ToUnicode (\d+) 0 R/.exec(objects.get(id!) ?? '')?.[1];
    if (!cmapId) continue;
    const glyphs = new Map<number, string>();
    for (const [, from, list] of streamOf(cmapId).matchAll(/<([0-9a-f]+)>\s*<[0-9a-f]+>\s*\[([^\]]*)\]/gi)) {
      // Uma ligadura ("fi") tem mais de um código, separados por espaço.
      [...list!.matchAll(/<([0-9a-f\s]*)>/gi)].forEach((g, i) => glyphs.set(parseInt(from!, 16) + i, utf16(g[1]!.replace(/\s/g, ''))));
    }
    fonts.set(name!, glyphs);
  }

  const pages = [...objects.values()].filter((o) => /\/Type \/Page\b/.test(o));
  return pages.map((page) => {
    let glyphs = new Map<number, string>();
    let text = '';
    for (const m of streamOf(/\/Contents (\d+) 0 R/.exec(page)![1]!).matchAll(/\/(F\d+) [\d.]+ Tf|<([0-9a-f]+)>/gi)) {
      if (m[1]) glyphs = fonts.get(m[1]) ?? glyphs;
      else for (const code of m[2]!.match(/.{4}/g) ?? []) text += glyphs.get(parseInt(code, 16)) ?? '?';
    }
    return text.replace(/\s/g, '');
  });
}

export const pdfImageCount = (pdf: Buffer) => [...pdf.toString('latin1').matchAll(/\/Subtype \/Image/g)].length;
