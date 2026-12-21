import type { Assignee, Process, ProcessCatalog, ProcessesSummary, ProcessStep } from './api.ts';

/** Dados fictícios dos testes de Processos. */

export const PROCESS_ID = '00000000-0000-4000-8000-0000000000a1';
export const ANA = '00000000-0000-4000-8000-0000000000b1';
export const OWNER = '00000000-0000-4000-8000-0000000000b2';
export const SUSPENDED = '00000000-0000-4000-8000-0000000000b3';

export const ASSIGNEES: Assignee[] = [
  { id: OWNER, name: 'Dona Fictícia', role: 'owner' },
  { id: ANA, name: 'Ana Fictícia', role: 'member' },
];

export function fakeStep(overrides: Partial<ProcessStep> = {}): ProcessStep {
  return {
    id: 'P14-1',
    title: 'Levantar a necessidade',
    suggestedRole: 'Solicitante',
    guidance: 'Descrever o item e a quantidade.',
    dependency: 'Nenhuma',
    evidence: 'Pedido de compra',
    status: 'Não iniciada',
    assignee: null,
    assigneeName: null,
    due: null,
    originalDue: null,
    notes: '',
    reason: '',
    hours: 0,
    startedAt: null,
    completedAt: null,
    blockedAt: null,
    blockedMs: 0,
    ...overrides,
  };
}

export function fakeProcess(overrides: Partial<Process> = {}): Process {
  return {
    id: PROCESS_ID,
    templateId: 'P14',
    templateName: 'Compras',
    sector: 'Compras',
    title: 'Compra de câmeras fictícias',
    reference: 'Condomínio Fictício',
    revision: 3,
    steps: [fakeStep(), fakeStep({ id: 'P14-2', title: 'Cotar com fornecedores', evidence: 'Três cotações' })],
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-02T12:00:00.000Z',
    history: [
      { at: '2026-12-01T12:00:00.000Z', actorId: null, actorName: 'Dona Fictícia', action: 'Processo criado com responsáveis em aberto.', stepId: null, before: null, after: null, reason: null },
    ],
    files: [],
    ...overrides,
  };
}

export const CATALOG: ProcessCatalog = {
  templates: [
    {
      id: 'P14',
      sector: 'Compras',
      name: 'Compras',
      trigger: 'Pedido de compra aprovado',
      steps: [
        { id: 'P14-1', title: 'Levantar a necessidade', suggestedRole: 'Solicitante', guidance: 'Descrever o item.', dependency: 'Nenhuma', evidence: 'Pedido de compra' },
        { id: 'P14-2', title: 'Cotar com fornecedores', suggestedRole: 'Compras', guidance: 'Três cotações.', dependency: 'P14-1', evidence: 'Três cotações' },
      ],
    },
    {
      id: 'P01',
      sector: 'DP e RH',
      name: 'Admissão',
      trigger: 'Candidato aprovado',
      steps: [{ id: 'P01-1', title: 'Coletar documentos', suggestedRole: 'DP', guidance: 'Lista de documentos.', dependency: 'Nenhuma', evidence: 'Documentos' }],
    },
  ],
  indicators: [{ sector: 'Compras', name: 'Prazo médio de compra', definition: 'Dias entre o pedido e a entrega.', frequency: 'Mensal', inputs: 'Datas do pedido', note: 'Comparar por tipo de item.' }],
};

export const SUMMARY: ProcessesSummary = {
  runs: 7,
  steps: { open: 20, unassigned: 4, late: 2, completed: 8, completedWithOriginalDue: 4, completedOnTime: 3 },
  hours: 12.5,
};
