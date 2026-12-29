import { useId } from 'react';

/**
 * Campos dos formulários do relatório, com o erro da API (`400`, `details.fields`) abaixo do campo e ligado a ele por
 * `aria-describedby`. Os limites de tamanho são os da API (RN-33).
 */

type Common = { label: string; error?: string | undefined; wide?: boolean };

function FieldError({ id, error }: { id: string; error: string | undefined }) {
  return error ? (
    <p className="form-error" id={id}>
      {error}
    </p>
  ) : null;
}

export function TextField({
  label,
  value,
  onChange,
  error,
  wide,
  max,
  type = 'text',
  required,
}: Common & { value: string; onChange: (value: string) => void; max?: number; type?: 'text' | 'url' | 'datetime-local'; required?: boolean }) {
  const id = useId();
  const errorId = useId();
  return (
    <div className={wide ? 'field full' : 'field'}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        maxLength={type === 'datetime-local' ? undefined : max}
        required={required}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      <FieldError id={errorId} error={error} />
    </div>
  );
}

export function AreaField({ label, value, onChange, error, max }: Omit<Common, 'wide'> & { value: string; onChange: (value: string) => void; max: number }) {
  const id = useId();
  const errorId = useId();
  return (
    <div className="field full">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        value={value}
        maxLength={max}
        rows={3}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      <FieldError id={errorId} error={error} />
    </div>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  error,
}: Omit<Common, 'wide'> & { value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  const id = useId();
  const errorId = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
      <FieldError id={errorId} error={error} />
    </div>
  );
}
