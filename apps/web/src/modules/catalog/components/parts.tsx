import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';

const tabClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'tab active' : 'tab');

/** Cabeçalho e abas das quatro listas do Catálogo. */
export function CatalogHead({ subtitle, actions }: { subtitle: string; actions?: ReactNode }) {
  return (
    <>
      <PageHead eyebrow="PRODUTOS E PREÇOS" title="Catálogo" subtitle={subtitle} actions={actions} />
      <nav className="tabs" aria-label="Catálogo">
        <NavLink end to="/catalog" className={tabClass}>
          Produtos
        </NavLink>
        <NavLink to="/catalog/fornecedores" className={tabClass}>
          Fornecedores
        </NavLink>
        <NavLink to="/catalog/categorias" className={tabClass}>
          Categorias
        </NavLink>
        <NavLink to="/catalog/markup" className={tabClass}>
          Markup
        </NavLink>
      </nav>
    </>
  );
}

export function Flash({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <div className="notice blue" role="status">
      <Icon name="circlecheck" size={17} />
      <span>{children}</span>
    </div>
  );
}

export function ActiveChip({ active, feminine = false }: { active: boolean; feminine?: boolean }) {
  const end = feminine ? 'a' : 'o';
  return <span className={`chip ${active ? 'green' : 'blue'}`}>{active ? `Ativ${end}` : `Desativad${end}`}</span>;
}

/** No celular a tabela rola na horizontal: com foco, o teclado também rola. */
export function CatalogTable({ caption, head, children }: { caption: string; head: readonly ReactNode[]; children: ReactNode }) {
  return (
    <div className="panel table-overflow" tabIndex={0} role="region" aria-label={`Tabela: ${caption}`}>
      <table className="client-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th key={i} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** `describe`: a que registro a caixa se refere, só para o leitor de tela, quando o rótulo se repete na lista. */
export function CheckField({ label, describe, checked, disabled = false, onChange }: { label: ReactNode; describe?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="catalog-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {label}
        {describe && <span className="sr-only">: {describe}</span>}
      </span>
    </label>
  );
}
