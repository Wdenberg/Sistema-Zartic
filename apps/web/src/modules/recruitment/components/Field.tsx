import type { ReactNode } from 'react';

export type ControlProps = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };

/**
 * Campo de formulário com rótulo e a mensagem de erro ligada ao controle (`aria-describedby`), como nas outras telas.
 * O controle recebe `aria-invalid` quando há erro: o formulário põe o foco no primeiro recusado.
 */
export function Field({
  id,
  label,
  error,
  hint,
  full = false,
  children,
}: {
  id: string;
  label: ReactNode;
  error?: string | undefined;
  hint?: ReactNode;
  full?: boolean;
  children: (props: ControlProps) => ReactNode;
}) {
  return (
    <div className={`field${full ? ' full' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(error ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {}) })}
      {hint && <small className="rc-hint">{hint}</small>}
      {error && (
        <p className="form-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
