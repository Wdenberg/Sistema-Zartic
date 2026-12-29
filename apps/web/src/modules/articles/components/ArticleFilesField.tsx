import { useId, useRef, useState } from 'react';
import { FILE_ACCEPT, MAX_FILE_BYTES, MAX_FILES, type ArticleFile } from '../api.ts';

const sizeLabel = (bytes: number) => `${Math.max(1, Math.ceil(bytes / 1024)).toLocaleString('pt-BR')} KB`;

/**
 * Imagens e PDFs no formulário (RF-75). Nada é enviado nem removido aqui: a escolha vale quando o artigo é salvo, e
 * "Cancelar" a desfaz.
 */
export function ArticleFilesField({
  saved,
  pending,
  disabled,
  onRemoveSaved,
  onPending,
}: {
  saved: readonly ArticleFile[];
  pending: readonly File[];
  disabled: boolean;
  onRemoveSaved: (id: string) => void;
  onPending: (files: File[]) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  function onFiles(chosen: File[]) {
    if (!chosen.length) return;
    const big = chosen.find((file) => file.size > MAX_FILE_BYTES);
    if (big) return setError(`"${big.name}" passa de 10 MB.`);
    if (saved.length + pending.length + chosen.length > MAX_FILES) return setError(`Use até ${MAX_FILES} arquivos por artigo.`);
    setError(null);
    onPending([...pending, ...chosen]);
  }

  const row = (key: string, name: string, detail: string, remove: () => void) => (
    <li key={key}>
      <span>{name}</span> <small>{detail}</small>
      <button
        type="button"
        className="link-button danger-link"
        aria-label={`Remover ${name}`}
        disabled={disabled}
        onClick={() => {
          setError(null);
          remove();
          // O botão some com a linha: o foco vai para o campo.
          inputRef.current?.focus();
        }}
      >
        Remover
      </button>
    </li>
  );

  return (
    <fieldset className="article-section">
      <legend>Imagens e PDF</legend>
      {saved.length + pending.length > 0 && (
        <ul className="article-file-list" aria-label="Arquivos do artigo">
          {saved.map((file) => row(file.id, file.name, sizeLabel(file.sizeBytes), () => onRemoveSaved(file.id)))}
          {pending.map((file, i) => row(`novo-${i}`, file.name, `${sizeLabel(file.size)} · será enviado ao salvar`, () => onPending(pending.filter((f) => f !== file))))}
        </ul>
      )}
      <div className="field">
        <label htmlFor={id}>Adicionar imagem ou PDF</label>
        <input
          ref={inputRef}
          id={id}
          type="file"
          multiple
          accept={FILE_ACCEPT}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
          onChange={(event) => {
            onFiles([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
        <small className="field-hint" id={`${id}-hint`}>
          PDF, JPG, PNG ou WebP, até 10 MB cada e {MAX_FILES} por artigo. As imagens aparecem no fim do texto.
        </small>
        {error && (
          <p className="form-error" id={`${id}-error`} role="alert">
            {error}
          </p>
        )}
      </div>
    </fieldset>
  );
}
