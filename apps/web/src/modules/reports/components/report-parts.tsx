import type { ReactNode } from 'react';
import type { ChipColor } from '../labels.ts';

/**
 * Peças do documento do relatório, com as classes da versão Sites (`.report-*` em `internal.css`), que já trazem a
 * impressão (`@media print`). Só texto: nada vindo da API vira HTML.
 */

export function Chip({ color = 'blue', children }: { color?: ChipColor; children: ReactNode }) {
  return <span className={`chip ${color}`}>{children}</span>;
}

export function Stat({ label, value, note, color }: { label: string; value: ReactNode; note: string; color?: 'red' | 'yellow' }) {
  return (
    <div className={color ? `report-stat ${color}` : 'report-stat'}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

/** Texto livre do analista ou da ficha, com as quebras de linha; vazio aparece como "Não documentado". */
export function Text({ value }: { value: string | null | undefined }) {
  return value ? <span className="report-text">{value}</span> : <span className="report-missing">Não documentado</span>;
}

/** Tabela do relatório: rola na horizontal no celular e recebe foco pelo teclado para rolar. */
export function ReportTable({ heads, children, className }: { heads: readonly string[]; children: ReactNode; className?: string }) {
  return (
    <div className="table-overflow report-table-region" tabIndex={0} role="region" aria-label={`Tabela de ${heads.slice(0, 2).join(' · ')}`}>
      <table className={className ? `report-ledger ${className}` : 'report-ledger'}>
        <thead>
          <tr>
            {heads.map((head) => (
              <th key={head} scope="col">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Abre a revisão técnica de um atendimento; `null` quando a pessoa não pode editar (sem `reports:edit`). */
export type OpenReview = ((operationId: string) => void) | null;

export function ReviewButton({ operationId, number, onReview }: { operationId: string; number: string; onReview: OpenReview }) {
  if (!onReview) return null;
  // O mesmo botão aparece em várias seções: o nome acessível diz de qual OS é.
  return (
    <button
      type="button"
      className="button secondary report-screen-only"
      aria-label={`Analisar / completar ficha da OS ${number}`}
      onClick={() => onReview(operationId)}
    >
      Analisar / completar ficha
    </button>
  );
}
