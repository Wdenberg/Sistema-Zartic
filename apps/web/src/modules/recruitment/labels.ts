import { RADIUS_KM, type Base, type TriageCandidate } from './api.ts';

/** Textos da triagem, como na versão Sites (`recruitment.js`). A pontuação e o grupo vêm prontos da API (RN-54). */

export function stabilityLabel(stability: TriageCandidate['stability']): string {
  if (stability === 1) return '24+ meses declarados';
  if (stability === 0) return 'Sem vínculo de 24 meses';
  return 'Períodos a confirmar';
}

export function educationLabel(education: TriageCandidate['education']): string {
  if (education === 2) return 'Superior concluído';
  if (education === 1) return 'Superior cursando';
  if (education === 0) return 'Sem superior ativo informado';
  return 'Formação a confirmar';
}

/** Distância até a base, como na etiqueta do cartão. */
export function distanceLabel(candidate: Pick<TriageCandidate, 'distance'>, base: Base): string {
  const km = candidate.distance[base];
  return km === null ? 'Distância pendente' : `${km.toLocaleString('pt-BR')} km · ${base}`;
}

/** Endereço que aparece antes de a base ser salva (versão Sites). */
export const DEFAULT_BASE_ADDRESS: Record<Base, string> = {
  Olinda: 'Rua Doutor João Tavares de Moura, 57, Peixinhos, Olinda/PE',
  Paiva: 'Endereço exato da unidade pendente',
};

/** Pontos para validar na entrevista, montados com o que falta confirmar no currículo. */
export function interviewPoints(candidate: Pick<TriageCandidate, 'stability' | 'education'>, base: Base): string[] {
  return [
    `Confirmar endereço atual, trajeto até ${base} e disponibilidade de deslocamento.`,
    candidate.stability === null ? 'Solicitar mês/ano de entrada e saída de cada empresa.' : 'Confirmar períodos, natureza dos contratos e contexto das passagens curtas.',
    'Solicitar exemplo prático de organização de demandas, controle de material e comunicação com clientes/equipe externa.',
    candidate.education === null ? 'Confirmar nível e situação da formação.' : 'Confirmar formação e disponibilidade de horário.',
  ];
}

/**
 * O link da prova vem do catálogo da API e aponta para as páginas estáticas `/questionarios/…`, servidas atrás da
 * sessão (ADR-013). Só esse caminho vira link; qualquer outro valor fica sem link.
 */
export function questionnaireHref(url: string): string | null {
  return /^\/questionarios\/[A-Za-z0-9._-]+\.html(\?vaga=[A-Za-z0-9_-]+)?$/.test(url) ? url : null;
}

export const RADIUS_NOTE = `Limite: ${RADIUS_KM} km por trajeto. Bairro/cidade não comprovam distância.`;
