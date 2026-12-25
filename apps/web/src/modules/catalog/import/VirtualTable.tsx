import { useState, type ReactNode } from 'react';

/** Alturas fixas, iguais às do CSS (`.import-row`, `.import-scroll`): a conta não precisa medir a página. */
export const ROW_HEIGHT = 84;
export const VIEW_HEIGHT = 420;
const OVERSCAN = 6;

/**
 * Tabela que só desenha as linhas à vista e algumas em volta: 5.000 linhas com campos travariam a página. As linhas
 * extras fazem o Tab chegar à próxima antes de ela aparecer, e a rolagem acompanha o foco. `aria-rowcount` e
 * `aria-rowindex` dizem ao leitor de tela o total e a posição.
 */
export function VirtualTable<R extends { key: string | number; cells: readonly ReactNode[] }, T>({
  caption,
  head,
  rows,
  render,
}: {
  caption: string;
  head: readonly string[];
  rows: readonly T[];
  render: (row: T) => R;
}) {
  const [top, setTop] = useState(0);
  // A lista pode encolher com a rolagem no fim.
  const last = Math.min(rows.length, Math.ceil((top + VIEW_HEIGHT) / ROW_HEIGHT) + OVERSCAN);
  const first = Math.max(0, Math.min(last, Math.floor(top / ROW_HEIGHT) - OVERSCAN));
  const spacer = (count: number) =>
    count > 0 && (
      <tr aria-hidden="true">
        <td colSpan={head.length} className="import-spacer" style={{ height: count * ROW_HEIGHT }} />
      </tr>
    );
  return (
    <div className={`import-scroll${head.length <= 2 ? ' narrow' : ''}`} tabIndex={0} role="region" aria-label={`Tabela: ${caption}`} onScroll={(event) => setTop(event.currentTarget.scrollTop)}>
      <table className="client-table" aria-rowcount={rows.length + 1}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr aria-rowindex={1}>
            {head.map((title) => (
              <th key={title} scope="col">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spacer(first)}
          {rows.slice(first, last).map((item, i) => {
            const { key, cells } = render(item);
            return (
              <tr key={key} aria-rowindex={first + i + 2}>
                {cells.map((cell, column) => (
                  <td key={column}>
                    <div className="import-row">{cell}</div>
                  </td>
                ))}
              </tr>
            );
          })}
          {spacer(rows.length - last)}
        </tbody>
      </table>
    </div>
  );
}
