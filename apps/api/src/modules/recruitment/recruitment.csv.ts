import { toCsv } from '../../shared/csv.js';
import type { Base, CandidatePayload, TriageCandidateDto } from './recruitment.schemas.js';

/**
 * RF-63: CSV da triagem, com as colunas da versão Sites (`recruitment.js` `exportCSV`). Sai na ordem da RN-54, com os
 * mesmos filtros da tela. RNF-11: sem e-mail, texto do currículo, observações ou ids; o nome e o local são o que a
 * equipe já via na tela e exportava antes.
 */

export function stabilityLabel(stability: CandidatePayload['stability']): string {
  if (stability === 1) return '24+ meses declarados';
  if (stability === 0) return 'Sem vínculo de 24 meses';
  return 'Períodos a confirmar';
}

export function educationLabel(education: CandidatePayload['education']): string {
  if (education === 2) return 'Superior concluído';
  if (education === 1) return 'Superior cursando';
  if (education === 0) return 'Sem superior ativo informado';
  return 'Formação a confirmar';
}

const HEADER = ['Nome', 'Local', 'Base', 'Pontuação', '24 meses', 'Formação', 'Distância km', 'Etapa', 'Resumo'];

export function triageCsv(base: Base, candidates: readonly TriageCandidateDto[]): string {
  return toCsv([
    HEADER,
    ...candidates.map((c) => [
      c.name,
      c.location,
      base,
      c.score,
      stabilityLabel(c.stability),
      educationLabel(c.education),
      c.distance[base] ?? 'Pendente',
      c.reviewStatus,
      c.summary,
    ]),
  ]);
}

export const triageCsvFilename = (base: Base) => `zartic-recrutamento-${base.toLowerCase()}.csv`;
