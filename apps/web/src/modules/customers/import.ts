import { fieldErrors } from '../../api/errors.ts';
import type { ImportItem, ImportResult, ImportSource } from './api.ts';

/**
 * Importação em lotes (RF-22): a API aceita até 1000 clientes por chamada, e a carteira do Auvo pode ter mais (até
 * 4000 na pré-visualização). Os lotes vão um depois do outro; cada um é tudo ou nada na API. Se um falha, os
 * anteriores já estão gravados, e repetir a importação não duplica ninguém (atualização por `source` + `sourceId`).
 */

export const IMPORT_BATCH_SIZE = 1000;

export type ImportTotals = { created: number; updated: number; total: number };

/** Falha num lote: o erro da API, qual lote, a posição do primeiro cliente dele e o que os anteriores gravaram. */
export class ImportBatchError extends Error {
  override readonly name = 'ImportBatchError';
  constructor(
    readonly error: unknown,
    readonly batch: number,
    readonly batches: number,
    readonly offset: number,
    readonly saved: ImportTotals,
  ) {
    super(error instanceof Error ? error.message : 'Falha na importação.');
  }
}

export async function importInBatches(
  source: ImportSource,
  customers: readonly ImportItem[],
  send: (source: ImportSource, batch: ImportItem[]) => Promise<ImportResult>,
  onBatch: (batch: number, batches: number) => void = () => {},
): Promise<ImportTotals> {
  const batches = Math.ceil(customers.length / IMPORT_BATCH_SIZE);
  const saved: ImportTotals = { created: 0, updated: 0, total: 0 };
  for (let batch = 1; batch <= batches; batch += 1) {
    const offset = (batch - 1) * IMPORT_BATCH_SIZE;
    onBatch(batch, batches);
    try {
      const result = await send(source, customers.slice(offset, offset + IMPORT_BATCH_SIZE));
      saved.created += result.created;
      saved.updated += result.updated;
      saved.total += result.total;
    } catch (error) {
      throw new ImportBatchError(error, batch, batches, offset, { ...saved });
    }
  }
  return saved;
}

const FIELD_LABELS: Record<string, string> = {
  sourceId: 'ID',
  name: 'nome',
  document: 'documento',
  address: 'endereço',
  city: 'cidade',
  contact: 'contato',
  email: 'e-mail',
  phone: 'telefone',
  active: 'situação',
  attributes: 'campos extras',
};

/**
 * Os erros de campo de um `400` da importação (`body.customers.<i>.<campo>`), um por cliente, na ordem da lista:
 * "Linha 12, nome: Use no máximo 250 caracteres.". `offset` é a posição do lote na lista inteira, e `where` diz como
 * chamar o cliente na tela (linha do CSV ou ID do Auvo).
 */
export function importIssues(error: unknown, offset: number, where: (index: number) => string): string[] {
  const issues: { index: number; text: string }[] = [];
  for (const [path, message] of Object.entries(fieldErrors(error))) {
    const match = /^customers\.(\d+)(?:\.([A-Za-z]+))?/.exec(path);
    if (!match) continue;
    const index = offset + Number(match[1]);
    const field = match[2] ? (FIELD_LABELS[match[2]] ?? match[2]) : null;
    issues.push({ index, text: `${where(index)}${field ? `, ${field}` : ''}: ${message}` });
  }
  return issues.sort((a, b) => a.index - b.index).map((issue) => issue.text);
}
