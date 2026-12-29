import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors.ts';
import type { ImportItem } from './api.ts';
import { IMPORT_BATCH_SIZE, ImportBatchError, importInBatches, importIssues } from './import.ts';

const items = (n: number): ImportItem[] => Array.from({ length: n }, (_, i) => ({ sourceId: `ID-${i}`, name: `Cliente ${i}` }));

describe('importInBatches', () => {
  it('lotes de até 1000, um depois do outro, somando o que a API devolve', async () => {
    const send = vi.fn(async (_source: string, batch: ImportItem[]) => ({ created: batch.length - 1, updated: 1, total: batch.length }));
    const progress = vi.fn();

    await expect(importInBatches('auvo', items(2500), send, progress)).resolves.toEqual({ created: 2497, updated: 3, total: 2500 });
    expect(send.mock.calls.map(([source, batch]) => [source, batch.length, batch[0]?.sourceId])).toEqual([
      ['auvo', IMPORT_BATCH_SIZE, 'ID-0'],
      ['auvo', IMPORT_BATCH_SIZE, 'ID-1000'],
      ['auvo', 500, 'ID-2000'],
    ]);
    expect(progress.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('um lote só quando cabe', async () => {
    const send = vi.fn(async () => ({ created: 1000, updated: 0, total: 1000 }));
    await importInBatches('csv', items(1000), send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('falha num lote: para ali e diz qual, a posição e o que os anteriores gravaram', async () => {
    const failure = new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'Confira os campos destacados.', requestId: 'req' });
    const send = vi
      .fn()
      .mockResolvedValueOnce({ created: 600, updated: 400, total: 1000 })
      .mockRejectedValueOnce(failure);

    const error = await importInBatches('auvo', items(2500), send).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ImportBatchError);
    expect(error).toMatchObject({ error: failure, batch: 2, batches: 3, offset: 1000, saved: { created: 600, updated: 400, total: 1000 } });
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('importIssues', () => {
  const validation = (fields: { field: string; message: string }[]) =>
    new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'Confira os campos destacados.', details: { fields }, requestId: 'req' });

  it('um item por erro de cliente, na ordem da lista, com a posição do lote somada e o campo em PT-BR', () => {
    const error = validation([
      { field: 'body.customers.3.email', message: 'Use no máximo 250 caracteres.' },
      { field: 'body.customers.0.name', message: 'Todo cliente precisa ter nome.' },
      { field: 'body.customers.1', message: 'Campo não permitido.' },
      { field: 'body.source', message: 'Valor inválido.' },
    ]);
    expect(importIssues(error, 1000, (index) => `Linha ${index + 2}`)).toEqual([
      'Linha 1002, nome: Todo cliente precisa ter nome.',
      'Linha 1003: Campo não permitido.',
      'Linha 1005, e-mail: Use no máximo 250 caracteres.',
    ]);
  });

  it('campo sem rótulo conhecido aparece como veio; erro sem campos dá lista vazia', () => {
    expect(importIssues(validation([{ field: 'body.customers.0.extra', message: 'Inválido.' }]), 0, () => 'ID X')).toEqual(['ID X, extra: Inválido.']);
    expect(importIssues(new ApiError({ status: 500, code: 'INTERNAL_ERROR', message: 'Falhou.', requestId: 'req' }), 0, () => '')).toEqual([]);
  });
});
