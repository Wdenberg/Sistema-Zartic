import { Link } from 'react-router';
import { initials } from '../../../lib/initials.ts';
import type { Customer, CustomerSource } from '../api.ts';

export const SOURCE_LABELS: Record<CustomerSource, string> = {
  manual: 'Cadastro manual',
  csv: 'Arquivo CSV',
  auvo: 'Auvo',
};

/**
 * A carteira (RF-20): nome e local, documento, ID e origem, situação. Só texto: nada vindo da API vira HTML. Com
 * `reports:view` (`showReport`), cada linha leva ao relatório do cliente (`/reports?customerId=<uuid>`).
 */
export function CustomerTable({ customers, showReport = false }: { customers: Customer[]; showReport?: boolean }) {
  return (
    // No celular a tabela rola na horizontal: com foco, o teclado também rola (Tab chega à região, e as setas a movem).
    <div className="panel table-overflow" tabIndex={0} role="region" aria-label="Tabela de clientes">
      <table className="client-table">
        <caption className="sr-only">Clientes</caption>
        <thead>
          <tr>
            <th scope="col">Cliente</th>
            <th scope="col">Documento</th>
            <th scope="col">ID / origem</th>
            <th scope="col">Situação</th>
            {showReport && (
              <th scope="col">
                <span className="sr-only">Relatório</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => (
            <tr key={customer.id}>
              <td>
                <div className="name-cell">
                  <span className="name-logo" aria-hidden="true">
                    {initials(customer.name)}
                  </span>
                  <span>
                    <strong>{customer.name}</strong>
                    <small>{customer.city ?? customer.address ?? 'Local a complementar'}</small>
                  </span>
                </div>
              </td>
              <td>{customer.document || '—'}</td>
              <td>
                {customer.sourceId ?? 'Cadastro interno'}
                <small>{SOURCE_LABELS[customer.source]}</small>
              </td>
              <td>
                <span className={`chip ${customer.active ? 'green' : 'blue'}`}>{customer.active ? 'Ativo' : 'Inativo'}</span>
              </td>
              {showReport && (
                <td>
                  <Link className="text-link" to={`/reports?customerId=${customer.id}`} aria-label={`Ver relatório de ${customer.name}`}>
                    Ver relatório
                  </Link>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
