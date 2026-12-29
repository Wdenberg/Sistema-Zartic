import type { ReactNode } from 'react';

/** Um grupo da conferência, que abre e fecha. Vazio, não aparece. */
export function Group({ title, count, hint, open = true, children }: { title: string; count: number; hint?: ReactNode; open?: boolean; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <details className="panel import-group" open={open}>
      <summary>
        {title} <span className="chip blue">{count.toLocaleString('pt-BR')}</span>
      </summary>
      {hint && <div className="import-hint">{hint}</div>}
      {children}
    </details>
  );
}
