import type { Operation } from './api.ts';

export type StatusChip = { color: 'green' | 'yellow' | 'red' | 'blue'; label: string };

const ms = (iso: string | null): number | null => {
  if (!iso) return null;
  const value = Date.parse(iso);
  return Number.isNaN(value) ? null : value;
};

/**
 * Selo de situação na lista, a mesma regra do legado (`status()` do `internal.js`), sem a pendência de continuidade,
 * que é da revisão do relatório:
 * - tarefa: finalizada, aberta ou "A conferir" quando o Auvo não disse;
 * - chamado com situação, prioridade ou data não reconhecida (RN-27): "A conferir", sem deduzir prazo nem conclusão;
 * - chamado cancelado: "Cancelado", sem prazo;
 * - chamado: concluído, atrasado (prazo do 1º atendimento vencido sem atendimento), em andamento ou aguardando.
 */
export function operationStatus(
  operation: Pick<Operation, 'kind' | 'finished' | 'needsMapping' | 'stage' | 'closedAt' | 'firstAt' | 'slaDue'>,
  now: number,
): StatusChip {
  if (operation.kind === 'task') {
    if (operation.finished === true) return { color: 'green', label: 'Tarefa finalizada' };
    if (operation.finished === false) return { color: 'yellow', label: 'Tarefa aberta' };
    return { color: 'blue', label: 'A conferir' };
  }
  if (operation.needsMapping) return { color: 'blue', label: 'A conferir' };
  // Cancelado fica fora da conta do prazo (decisão D3).
  if (operation.stage === 'cancelled') return { color: 'blue', label: 'Cancelado' };
  const closed = ms(operation.closedAt);
  if (closed !== null && closed < now) return { color: 'green', label: 'Concluído' };
  const first = ms(operation.firstAt);
  const due = ms(operation.slaDue);
  if ((first === null || first > now) && due !== null && due < now) return { color: 'red', label: 'Atendimento atrasado' };
  return { color: 'yellow', label: first !== null && first <= now ? 'Em andamento' : 'Aguardando atendimento' };
}

/** "OS 501" ou "Chamado 77": o número que a equipe vê no Auvo. */
export function operationNumber(operation: Pick<Operation, 'kind' | 'sourceId'>): string {
  return `${operation.kind === 'task' ? 'OS' : 'Chamado'} ${operation.sourceId}`;
}

/**
 * O cliente do atendimento: o nome do cadastro vinculado; sem vínculo, o ID do Auvo de quem ainda não foi importado
 * (a próxima sincronização vincula depois da importação, `docs/spec/auvo-atendimentos.md`).
 */
export function operationCustomer(operation: Pick<Operation, 'customerName' | 'customerSourceId'>): string {
  if (operation.customerName) return operation.customerName;
  if (operation.customerSourceId) return `Cliente ${operation.customerSourceId} do Auvo, não importado`;
  return 'Sem cliente vinculado';
}

/** A data de referência da lista: o agendamento da tarefa ou a abertura do chamado. */
export function referenceDate(operation: Pick<Operation, 'kind' | 'scheduledAt' | 'openedAt'>): string | null {
  return operation.kind === 'task' ? operation.scheduledAt : operation.openedAt;
}
