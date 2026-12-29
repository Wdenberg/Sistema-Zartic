import type { ReactNode } from 'react';

/** Cabeçalho de página das telas, com o visual das telas legadas (`.page-head`): chamada, título, resumo e ações. */
export function PageHead({ eyebrow, title, subtitle, actions }: { eyebrow: string; title: string; subtitle: string; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p className="subtext page-subtext">{subtitle}</p>
      </div>
      {actions && <div className="header-buttons">{actions}</div>}
    </div>
  );
}
