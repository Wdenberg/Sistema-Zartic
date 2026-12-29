import { z } from 'zod';
import { Errors } from '../../shared/errors.js';
import { decodeCursor } from '../../shared/pagination.js';
import type { ExportRecord } from './projects.repository.js';
import type { ProjectExportDto } from './projects.schemas.js';

export const exportDto = (e: ExportRecord & { createdByName: string | null }): ProjectExportDto => ({
  id: e.id,
  tier: e.tier,
  format: e.format,
  documentNumber: e.documentNumber,
  projectRevision: e.projectRevision,
  createdByName: e.createdByName,
  createdAt: e.createdAt.toISOString(),
});

const cursorKey = z.tuple([z.iso.datetime(), z.uuid()]);

export function parseExportCursor(cursor: string | undefined): { at: Date; id: string } | undefined {
  if (!cursor) return undefined;
  const key = cursorKey.safeParse(decodeCursor(cursor, 2));
  if (!key.success) throw Errors.validation('Cursor de paginação inválido. Recomece a listagem.');
  return { at: new Date(key.data[0]), id: key.data[1] };
}
