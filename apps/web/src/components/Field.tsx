import type { ReactNode } from 'react';

export type ControlProps = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string; 'aria-required'?: true };

/**
 * Campo de formulário com rótulo e a mensagem de erro ligada ao controle (`aria-describedby`), como nas outras telas.
 * O controle recebe `aria-invalid` quando há erro: o formulário põe o foco no primeiro recusado. Com `required`, o
 * controle é anunciado como obrigatório (`aria-required`; os formulários usam `noValidate` e a regra fica na API).
 */
export function Field({
  id,
  label,
  error,
  hint,
  full = false,
  required = false,
  children,
}: {
  id: string;
  label: ReactNode;
  error?: string | undefined;
  hint?: ReactNode;
  full?: boolean;
  required?: boolean;
  children: (props: ControlProps) => ReactNode;
}) {
  return (
    <div className={`field${full ? ' full' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        ...(required ? { 'aria-required': true as const } : {}),
        ...(error ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {}),
      })}
      {hint && <small className="field-hint">{hint}</small>}
      {error && (
        <p className="form-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
