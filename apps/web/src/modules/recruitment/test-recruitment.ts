import type { Assessment, Questionnaire, Selection, Settings, TriageCandidate, TriageSummary } from './api.ts';

/** Dados fictícios dos testes de Recrutamento (nomes genéricos, e-mails `*.invalid`). */

export const CANDIDATE_ID = '00000000-0000-4000-8000-0000000000c1';
export const ASSESSMENT_ID = 'a'.repeat(64);
const AT = '2026-12-01T12:00:00.000Z';

export function fakeCandidate(patch: Partial<TriageCandidate> = {}): TriageCandidate {
  return {
    kind: 'candidate',
    id: CANDIDATE_ID,
    origin: 'import',
    externalId: 'ext-1',
    selection: 'selecao-ficticia',
    name: 'Candidata Fictícia',
    email: 'candidata@exemplo.invalid',
    location: 'Bairro Fictício, Olinda',
    summary: 'Resumo fictício da análise.',
    stability: 1,
    operations: 3,
    education: 2,
    sources: [{ url: 'https://mail.google.com/mail/u/0/#all/abc', subject: 'Currículo', received: '01/12/2026', files: ['cv.pdf'] }],
    text: 'Texto extraído fictício.',
    preference: '',
    reviewStatus: 'A revisar',
    notes: '',
    distance: { Olinda: null, Paiva: null },
    distanceEvidence: { Olinda: '', Paiva: '' },
    history: [{ at: AT, actor: 'Robô de importação', action: 'Importado' }],
    revision: 1,
    createdAt: AT,
    updatedAt: AT,
    score: 100,
    distanceGroup: 1,
    ...patch,
  };
}

export const SUMMARY: TriageSummary = { total: 12, stable: 7, directOperations: 4, distancePending: 9 };

export const SELECTIONS: Selection[] = [
  { kind: 'selection', id: 'selecao-ficticia', title: 'Seleção fictícia de técnicos', since: '2026-11-01', periodLabel: 'Novembro de 2026', messageCount: 30, notes: '', revision: 1, createdAt: AT, updatedAt: AT },
];

export const SETTINGS: Settings = { Olinda: 'Rua Fictícia, 1, Olinda/PE', Paiva: '', radiusKm: 10, revision: 2, updatedAt: AT };

export const QUESTIONNAIRES: Questionnaire[] = [
  { id: 'manutencao', title: 'Técnico de manutenção', version: 'V7', count: 30, url: '/questionarios/index.html?vaga=manutencao' },
  { id: 'financeiro', title: 'Analista Administrativo/Financeiro', version: 'FIN-2 existente', count: 24, url: '/questionarios/financeiro.html' },
];

export function fakeAssessment(patch: Partial<Assessment> = {}): Assessment {
  return {
    kind: 'assessment',
    id: ASSESSMENT_ID,
    response: { schema: 'v7', role: 'manutencao', name: 'Pessoa Avaliada', date: '2026-12-01', answers: [], open: [] },
    name: 'Pessoa Avaliada',
    role: 'manutencao',
    title: 'Técnico de manutenção',
    schema: 'V7',
    date: '2026-12-01',
    score: 72,
    points: 36,
    max: 50,
    exact: 20,
    totalQuestions: 30,
    dimensions: [{ name: 'Segurança', points: 8, max: 10, count: 5, percent: 80 }],
    details: [{ number: 1, question: 'Questão fictícia?', competency: 'Segurança', chosen: 'A', expected: 'A', points: 2, max: 2, exact: true }],
    open: [{ id: 'o1', question: 'Descreva um atendimento.', answer: 'Resposta aberta fictícia.' }],
    summary: 'Resultado fictício.',
    notes: '',
    reviewStatus: 'A revisar',
    scope: 'Escopo fictício.',
    importedAt: AT,
    actor: 'Analista RH',
    reviewedBy: null,
    reviewedAt: null,
    revision: 1,
    createdAt: AT,
    updatedAt: AT,
    ...patch,
  };
}
