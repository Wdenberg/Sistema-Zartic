/**
 * CSV para abrir em planilha (porte de `Zartic360UI.csv`, versão Sites): UTF-8 com BOM, separador `;`, CRLF.
 * Usado pelo relatório (RF-43), pela triagem do recrutamento (RF-63) e pelos relatórios do CLI.
 */

export type CsvCell = string | number | null | undefined;

/** Prefixo `'` contra fórmula (`=`, `+`, `-`, `@`, tab, CR) ao abrir em planilha. */
export const neutralizeFormula = (text: string) => (/^\s*[=+@-]/.test(text) || /^[\t\r]/.test(text) ? `'${text}` : text);

/** Aspas sempre, e sem fórmula. */
export function csvCell(value: CsvCell): string {
  return `"${neutralizeFormula(String(value ?? '')).replace(/"/g, '""')}"`;
}

export const toCsv = (rows: CsvCell[][]) => `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
