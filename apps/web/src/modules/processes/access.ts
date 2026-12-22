import { hasScope } from '../../auth/session.ts';
import { PEOPLE_SECTOR } from './api.ts';

/**
 * Quem altera um processo do setor (RN-47): `processes:edit` e, nos de DP, também `peopleProcesses:edit`. A API
 * confere de novo; aqui só decide o que a tela oferece.
 */
export function canEditSector(scopes: readonly string[], sector: string): boolean {
  return hasScope(scopes, 'processes', 'edit') && (sector !== PEOPLE_SECTOR || hasScope(scopes, 'peopleProcesses', 'edit'));
}
