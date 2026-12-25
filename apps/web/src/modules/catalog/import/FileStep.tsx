import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Field } from '../../../components/Field.tsx';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { downloadBlob } from '../../../lib/download.ts';
import { downloadTemplate, suppliersQuery, type Supplier } from '../api.ts';
import { fileProblem } from './review.ts';

/** Passo 1: fornecedor e arquivo. Extensão e tamanho são conferidos antes de enviar. */
export function FileStep({ initial, sending, error, onSubmit }: { initial: Supplier | null; sending: boolean; error: unknown; onSubmit: (supplier: Supplier, file: File) => void }) {
  const id = useId();
  const suppliers = useQuery(suppliersQuery());
  const [supplierId, setSupplierId] = useState(initial?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [refused, setRefused] = useState<{ supplier?: string; file?: string }>({});
  const template = useMutation({ mutationFn: downloadTemplate, onSuccess: (blob) => downloadBlob('modelo-importacao-precos.xlsx', blob) });

  if (suppliers.isPending) return <LoadingState label="Carregando fornecedores…" />;
  if (!suppliers.data) return <ErrorState error={suppliers.error} onRetry={() => void suppliers.refetch()} retrying={suppliers.isFetching} />;
  const active = suppliers.data.filter((supplier) => supplier.active);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const supplier = active.find((item) => item.id === supplierId);
    const problem = file ? fileProblem(file) : 'Escolha a planilha.';
    setRefused({ ...(supplier ? {} : { supplier: 'Escolha o fornecedor.' }), ...(problem ? { file: problem } : {}) });
    if (supplier && file && !problem) onSubmit(supplier, file);
  }

  return (
    <form className="panel import-panel" onSubmit={submit} noValidate>
      <div className="form-grid">
        <Field
          id={`${id}-supplier`}
          label="Fornecedor"
          error={refused.supplier}
          hint={active.length ? undefined : <Link to="/catalog/fornecedores">Cadastre um fornecedor antes de importar.</Link>}
          required
        >
          {(props) => (
            <select {...props} value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
              <option value="">Escolha…</option>
              {active.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id={`${id}-file`} label="Planilha de preços" error={refused.file} hint=".xlsx ou .csv, até 5 MB e 5.000 linhas. No Excel, vale a primeira aba." required>
          {(props) => (
            <input
              {...props}
              type="file"
              accept=".xlsx,.csv"
              onChange={(event) => {
                const chosen = event.target.files?.[0] ?? null;
                const problem = chosen && fileProblem(chosen);
                setFile(chosen);
                setRefused((current) => ({ ...(current.supplier ? { supplier: current.supplier } : {}), ...(problem ? { file: problem } : {}) }));
              }}
            />
          )}
        </Field>
      </div>
      {error ? <ErrorNotice error={error} /> : null}
      {template.isError && <ErrorNotice error={template.error} />}
      <div className="import-foot">
        <button type="button" className="button secondary" disabled={template.isPending} onClick={() => template.mutate()}>
          Baixar modelo
        </button>
        <button type="submit" className="button primary" disabled={sending}>
          {sending ? 'Lendo a planilha…' : 'Continuar'}
        </button>
      </div>
    </form>
  );
}
