import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type ChangeEvent } from 'react';
import { isApiError } from '../../../api/errors.ts';
import { ModuleLink } from '../../../app/ModuleLink.tsx';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { downloadText } from '../../../lib/download.ts';
import { customersKeys, importCustomers, previewAuvoCustomers, type ImportItem, type ImportSource } from '../api.ts';
import { CSV_MAX_BYTES, CSV_MAX_ROWS, CsvError, customersCsvModel, decodeCsv, parseCustomersCsv } from '../csv.ts';
import { IMPORT_BATCH_SIZE, ImportBatchError, importInBatches, importIssues, type ImportTotals } from '../import.ts';

/** O que vai ser importado, depois de conferido: a carteira do Auvo ou um arquivo CSV. */
type Pending =
  | { origin: 'auvo'; source: ImportSource; customers: ImportItem[] }
  | { origin: 'file'; source: ImportSource; customers: ImportItem[]; lines: number[]; fileName: string };

const MAX_ISSUES = 20;

const count = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

/** "3 novos, 2 atualizados e 5 sem mudança" (`total` = lote; os iguais ao gravado não contam em `updated`). */
export function importSummary({ created, updated, total }: ImportTotals): string {
  const unchanged = total - created - updated;
  return `${count(created, 'novo', 'novos')}, ${count(updated, 'atualizado', 'atualizados')} e ${count(unchanged, 'sem mudança', 'sem mudança')}`;
}

/**
 * Importação da carteira (RF-22 e RF-23), com conferência antes de gravar:
 * - "Consultar clientes do Auvo" lê a carteira do Auvo (somente leitura; exige edição em Clientes e em Integrações);
 * - ou um CSV lido no navegador (até 1,5 MB e 1000 linhas), com o modelo para baixar;
 * - a lista aparece para conferência, e "Importar" grava em lotes de até 1000 (`importInBatches`).
 * Um `400` aponta a linha do CSV (ou o ID do Auvo) e o campo. Enquanto grava, a janela não fecha; no fim, fecha, e a
 * página mostra o resultado.
 */
export function ImportDialog({
  canQueryAuvo,
  canOpenIntegrations,
  onClose,
  onDone,
}: {
  canQueryAuvo: boolean;
  canOpenIntegrations: boolean;
  onClose: () => void;
  onDone: (totals: ImportTotals) => void;
}) {
  const queryClient = useQueryClient();
  const fileId = useId();
  const [pending, setPending] = useState<Pending | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ batch: number; batches: number } | null>(null);

  const preview = useMutation({
    mutationFn: previewAuvoCustomers,
    onSuccess: (result) => setPending({ origin: 'auvo', source: 'auvo', customers: result.customers }),
  });
  const run = useMutation({
    mutationFn: (job: Pending) =>
      importInBatches(job.source, job.customers, importCustomers, (batch, batches) => setProgress({ batch, batches })),
    onSuccess: (totals) => onDone(totals),
    // Mesmo com falha, os lotes anteriores podem ter sido gravados: a lista é relida nos dois casos.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: customersKeys.all }),
  });
  const busy = preview.isPending || run.isPending;

  function reset() {
    setPending(null);
    setFileError(null);
    setProgress(null);
    preview.reset();
    run.reset();
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Limpo o campo para que escolher de novo o mesmo arquivo (já corrigido) dispare outra leitura; o nome fica na conferência.
    event.target.value = '';
    reset();
    if (!file) return;
    if (file.size > CSV_MAX_BYTES) return setFileError('O arquivo deve ter até 1,5 MB.');
    try {
      const parsed = parseCustomersCsv(decodeCsv(await file.arrayBuffer()));
      setPending({ origin: 'file', fileName: file.name, ...parsed });
    } catch (error) {
      setFileError(error instanceof CsvError ? error.message : 'Não foi possível ler o arquivo. Confira se ele é um CSV.');
    }
  }

  function queryAuvo() {
    reset();
    preview.mutate();
  }

  const failure = run.error instanceof ImportBatchError ? run.error : null;
  const where = (index: number) =>
    pending?.origin === 'file' ? `Linha ${pending.lines[index] ?? index + 2}` : `ID ${pending?.customers[index]?.sourceId ?? '?'}`;
  const issues = failure ? importIssues(failure.error, failure.offset, where) : [];
  const batches = pending ? Math.ceil(pending.customers.length / IMPORT_BATCH_SIZE) : 0;

  return (
    <Dialog
      title="Importar clientes"
      subtitle="Confira a lista antes de gravar na base."
      // Enquanto grava, a janela fica: fechar não para os lotes que já foram enviados.
      onClose={() => {
        if (!run.isPending) onClose();
      }}
      footer={
        <>
          <button type="button" className="button secondary" disabled={run.isPending} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="button primary"
            disabled={!pending || pending.customers.length === 0 || busy}
            onClick={() => {
              if (pending) run.mutate(pending);
            }}
          >
            {run.isPending
              ? 'Importando…'
              : pending?.customers.length
                ? `Importar ${count(pending.customers.length, 'cliente', 'clientes')}`
                : 'Importar clientes'}
          </button>
        </>
      }
    >
      <div className="integration-actions">
        {canQueryAuvo && (
          <button type="button" className="button primary" disabled={busy} onClick={queryAuvo}>
            <Icon name="refresh" size={15} /> {preview.isPending ? 'Consultando o Auvo…' : 'Consultar clientes do Auvo'}
          </button>
        )}
        <button
          type="button"
          className="button secondary"
          onClick={() => downloadText('Zartic_Modelo_Clientes.csv', customersCsvModel())}
        >
          Baixar modelo CSV
        </button>
      </div>
      {!canQueryAuvo && (
        <p className="import-hint">Para consultar a carteira no Auvo, é preciso poder editar Clientes e Integrações.</p>
      )}
      {preview.isPending && (
        <p className="state-loading" role="status">
          Lendo a carteira no Auvo. Pode levar alguns segundos.
        </p>
      )}
      {preview.isError && (
        <ErrorNotice error={preview.error}>
          {isApiError(preview.error) && preview.error.code === 'UNPROCESSABLE' && canOpenIntegrations && (
            <ModuleLink id="integrations" className="text-link">
              Abrir Integrações
            </ModuleLink>
          )}
        </ErrorNotice>
      )}

      <div className="notice blue">
        <Icon name="info" size={15} />
        <span>
          Use o ID do Auvo para manter o vínculo com a mesma carteira. Cada condomínio ou unidade tem o próprio ID; CNPJ igual não
          junta clientes.
        </span>
      </div>

      <div className="field">
        <label htmlFor={fileId}>Arquivo CSV com os clientes</label>
        <input
          id={fileId}
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(event) => void onFile(event)}
          aria-invalid={fileError ? true : undefined}
          aria-describedby={fileError ? `${fileId}-error` : undefined}
        />
        <small>
          Até {CSV_MAX_ROWS.toLocaleString('pt-BR')} linhas e 1,5 MB. Colunas mínimas: id (ou auvo_id) e nome. Não inclua senhas nem dados
          de moradores.
        </small>
      </div>
      {fileError && (
        <div id={`${fileId}-error`}>
          <ErrorNotice error={null} message={fileError} />
        </div>
      )}

      {pending && pending.customers.length === 0 && (
        <div className="notice blue" role="status">
          <Icon name="info" size={15} />
          <span>Nenhum cliente encontrado no Auvo: não há o que importar.</span>
        </div>
      )}
      {pending && pending.customers.length > 0 && (
        <section className="import-review" aria-label="Clientes para conferir">
          <div className="import-summary">
            <span>
              <strong>{pending.customers.length.toLocaleString('pt-BR')}</strong>
              {pending.origin === 'auvo' ? 'clientes no Auvo' : `clientes em ${pending.fileName}`}
            </span>
          </div>
          {/* Rola na vertical: com foco, o teclado também rola (Tab chega à região, e as setas a movem). */}
          <div className="client-preview" tabIndex={0} role="region" aria-label="Lista de clientes para conferir">
            <table className="client-table">
              <caption className="sr-only">Clientes para conferir</caption>
              <thead>
                <tr>
                  <th scope="col">ID</th>
                  <th scope="col">Cliente</th>
                  <th scope="col">Documento</th>
                </tr>
              </thead>
              <tbody>
                {pending.customers.map((customer) => (
                  <tr key={customer.sourceId}>
                    <td>{customer.sourceId}</td>
                    <td>
                      <strong>{customer.name}</strong>
                    </td>
                    <td>{customer.document || 'Não informado'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="data-note">
            {pending.origin === 'file' &&
              (pending.source === 'auvo'
                ? 'O arquivo tem a coluna auvo_id: os clientes entram com origem Auvo. '
                : 'Os clientes entram com origem Arquivo CSV. ')}
            Quem já está na base com o mesmo ID e a mesma origem é atualizado; os demais entram como novos.
            {batches > 1 && ` A gravação vai em ${batches} lotes de até ${IMPORT_BATCH_SIZE.toLocaleString('pt-BR')}.`} Nada é enviado
            ao Auvo, e nenhum cliente recebe convite.
          </p>
        </section>
      )}

      {run.isPending && progress && (
        <p className="state-loading" role="status">
          {progress.batches > 1 ? `Gravando o lote ${progress.batch} de ${progress.batches}…` : 'Gravando…'}
        </p>
      )}
      {failure && (
        <ErrorNotice error={failure.error}>
          {failure.batch > 1 && (
            <p>
              {failure.batch === 2 ? 'O lote 1 foi gravado' : `Os lotes 1 a ${failure.batch - 1} foram gravados`}:{' '}
              {count(failure.saved.total, 'cliente', 'clientes')} ({importSummary(failure.saved)}).{' '}
              {issues.length > 0 ? 'Corrija e importe de novo' : 'Tente de novo'}: quem já foi gravado não se repete.
            </p>
          )}
          {issues.length > 0 && (
            <ul className="import-issues">
              {issues.slice(0, MAX_ISSUES).map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
              {issues.length > MAX_ISSUES && <li>E mais {issues.length - MAX_ISSUES}.</li>}
            </ul>
          )}
        </ErrorNotice>
      )}
    </Dialog>
  );
}
