/**
 * CSV para abrir em planilha (porte de `Zartic360UI.csv`, versão Sites): UTF-8 com BOM, separador `;`, CRLF.
 * Usado pelo relatório (RF-43), pela triagem do recrutamento (RF-63) e pelos relatórios do CLI.
 */

export type CsvCell = string | number | null | undefined;

/** Aspas sempre; prefixo `'` contra fórmula (`=`, `+`, `-`, `@`, tab, CR) ao abrir em planilha. */
export function csvCell(value: CsvCell): string {
  let s = String(value ?? '');
  if (/^\s*[=+@-]/.test(s) || /^[\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export const toCsv = (rows: CsvCell[][]) => `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
