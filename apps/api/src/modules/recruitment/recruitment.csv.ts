import { toCsv } from '../../shared/csv.js';
import { educationLabel, stabilityLabel } from './recruitment.labels.js';
import type { Base, TriageCandidateDto } from './recruitment.schemas.js';

/**
 * RF-63: CSV da triagem, com as colunas da versão Sites (`recruitment.js` `exportCSV`). Sai na ordem da RN-54, com os
 * mesmos filtros da tela. RNF-11: sem e-mail, texto do currículo, observações ou ids; o nome e o local são o que a
 * equipe já via na tela e exportava antes.
 */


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
