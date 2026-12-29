import { Icon } from '../../../components/Icon.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import type { Operation } from '../api.ts';
import { operationCustomer, operationNumber, operationStatus, referenceDate } from '../status.ts';

/**
 * Lista de atendimentos, com o visual do legado (`.ticket-row`): título, número no Auvo, cliente, data de referência,
 * situação e responsável. Cada linha abre o atendimento. Só texto: o conteúdo vem do Auvo e nunca vira HTML.
 */
export function OperationList({ operations, now, onOpen }: { operations: Operation[]; now: number; onOpen: (operation: Operation) => void }) {
  return (
    <ul className="panel operation-list" aria-label="Atendimentos">
      {operations.map((operation) => {
        const chip = operationStatus(operation, now);
        const date = referenceDate(operation);
        return (
          <li key={operation.id}>
            <button type="button" className="ticket-row" onClick={() => onOpen(operation)}>
              <span className="ticket-name">
                <span className="system-icon">
                  <Icon name={operation.kind === 'task' ? 'calendar' : 'ticket'} size={18} />
                </span>
                <span className="ticket-text">
                  <strong className="ticket-title">{operation.title}</strong>
                  <span className="ticket-meta">
                    <span>{operationNumber(operation)}</span>
                    <span>{operationCustomer(operation)}</span>
                    <span>{date ? formatDateTime(date) : 'Sem data'}</span>
                  </span>
                </span>
              </span>
              <span className="ticket-status">
                <span className={`chip ${chip.color}`}>{chip.label}</span>
                <small>{operation.owner}</small>
              </span>
              <span className="row-arrow">
                <Icon name="chevron" size={14} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
