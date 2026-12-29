import { useId, useState, type FormEvent } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Field } from '../../../components/Field.tsx';
import type { ImportMapping, ImportPreview } from '../api.ts';
import { IMPORT_FIELDS, mappingErrors, type ImportField } from './review.ts';

/** Passo 2: que coluna é o quê. Vem preenchido pela associação salva do fornecedor ou pelos títulos (RN-117). */
export function ColumnsStep({
  preview,
  sending,
  error,
  onBack,
  onSubmit,
}: {
  preview: ImportPreview;
  sending: boolean;
  error: unknown;
  onBack: () => void;
  onSubmit: (mapping: ImportMapping) => void;
}) {
  const id = useId();
  const [mapping, setMapping] = useState<ImportMapping>(preview.mapping);
  const [refused, setRefused] = useState<Partial<Record<ImportField, string>>>(() => Object.fromEntries(preview.missingFields.map((field) => [field, 'Escolha a coluna.'])));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const found = mappingErrors(mapping);
    setRefused(found);
    if (Object.keys(found).length === 0) onSubmit(mapping);
  }

  return (
    <form className="panel import-panel" onSubmit={submit} noValidate>
      <p className="import-hint">
        Títulos lidos na linha {preview.headerLine} de <strong>{preview.fileName}</strong>. Confira a coluna de cada campo; os três primeiros são obrigatórios.
      </p>
      <div className="form-grid">
        {IMPORT_FIELDS.map(({ key, label, required }) => (
          <Field key={key} id={`${id}-${key}`} label={required ? `${label} (obrigatório)` : label} error={refused[key]} required={required}>
            {(props) => (
              <select
                {...props}
                value={mapping[key] ?? ''}
                onChange={(event) => {
                  const { [key]: _old, ...rest } = mapping;
                  setMapping(event.target.value ? { ...rest, [key]: event.target.value } : rest);
                }}
              >
                <option value="">{required ? 'Escolha…' : 'Não importar'}</option>
                {preview.detectedColumns.map((column) => (
                  <option key={column} value={column}>
                    {column}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ))}
      </div>
      {error ? <ErrorNotice error={error} /> : null}
      <div className="import-foot">
        <button type="button" className="button secondary" disabled={sending} onClick={onBack}>
          Voltar
        </button>
        <button type="submit" className="button primary" disabled={sending}>
          {sending ? 'Comparando com o catálogo…' : 'Conferir preços'}
        </button>
      </div>
    </form>
  );
}
