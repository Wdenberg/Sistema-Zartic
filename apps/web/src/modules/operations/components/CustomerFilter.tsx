import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { useDebouncedValue } from '../../../lib/use-debounced-value.ts';
import { customerSearchQuery, type CustomerOption } from '../api.ts';

/** Limite da busca de clientes na API (`q` até 120 caracteres). */
const SEARCH_MAX = 120;

/**
 * Filtro por cliente (RF-35): a pessoa busca por nome ou documento (na API, depois de 300 ms sem digitar) e escolhe
 * um da lista. O texto da busca fica só na tela; o que vai para a URL é o UUID do cliente escolhido, que não
 * identifica ninguém (ADR-013 §2.5). Com um cliente escolhido, o filtro mostra o nome e o botão para limpar.
 * Os textos mudam por tela (Relatórios usa a mesma busca para escolher o cliente do relatório).
 */
export function CustomerFilter({
  selected,
  onSelect,
  label = 'Filtrar por cliente',
  placeholder = 'Filtrar por cliente (nome ou documento)…',
  clearLabel = 'Limpar cliente',
}: {
  selected: { id: string; name: string | null } | null;
  onSelect: (customer: CustomerOption | null) => void;
  label?: string;
  placeholder?: string;
  clearLabel?: string;
}) {
  const inputId = useId();
  const listId = useId();
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const options = useQuery({ ...customerSearchQuery(q), placeholderData: keepPreviousData });

  if (selected) {
    return (
      <div className="toolbar-field customer-chosen">
        <span>Cliente</span>
        <strong>{selected.name ?? 'Cliente escolhido'}</strong>
        <button type="button" className="text-link" onClick={() => onSelect(null)}>
          {clearLabel}
        </button>
      </div>
    );
  }

  const showList = q !== '' && search.trim() !== '';
  return (
    <div className="customer-filter">
      <label className="search-wrap" htmlFor={inputId}>
        <Icon name="search" size={18} />
        <span className="sr-only">{label}</span>
        <input
          id={inputId}
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          maxLength={SEARCH_MAX}
          placeholder={placeholder}
          autoComplete="off"
          aria-controls={showList ? listId : undefined}
        />
      </label>
      {showList && (
        <div className="customer-options" id={listId}>
          {options.isPending ? (
            <p className="search-status" role="status">
              Buscando…
            </p>
          ) : options.isError ? (
            <ErrorNotice error={options.error} />
          ) : options.data.length === 0 ? (
            <p className="search-status" role="status">
              Nenhum cliente encontrado.
            </p>
          ) : (
            <ul aria-label="Clientes encontrados">
              {options.data.map((customer) => (
                <li key={customer.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      onSelect(customer);
                    }}
                  >
                    <strong>{customer.name}</strong>
                    {(customer.document || customer.sourceId) && <small>{customer.document || `ID ${customer.sourceId}`}</small>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
