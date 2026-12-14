import { useId, useRef, useState } from 'react';

type CopyState = 'idle' | 'copied' | 'failed';

/**
 * Valor para copiar (o link de convite, por exemplo): campo só de leitura e o botão "Copiar". Sem acesso à área de
 * transferência (navegador sem permissão ou HTTP fora do localhost), seleciona o texto e pede a cópia manual.
 */
export function CopyField({ label, value, copyLabel = 'Copiar' }: { label: string; value: string; copyLabel?: string }) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<CopyState>('idle');

  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error('sem área de transferência');
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      input.current?.select();
      setState('failed');
    }
  }

  return (
    <div className="field copy-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="copy-field-row">
        <input id={inputId} ref={input} value={value} readOnly onFocus={(event) => event.currentTarget.select()} />
        <button type="button" className="button primary" onClick={() => void copy()}>
          {copyLabel}
        </button>
      </div>
      <p className="copy-field-status" role="status">
        {state === 'copied' && 'Copiado.'}
        {state === 'failed' && 'Não foi possível copiar. O texto está selecionado: copie com Ctrl+C.'}
      </p>
    </div>
  );
}
