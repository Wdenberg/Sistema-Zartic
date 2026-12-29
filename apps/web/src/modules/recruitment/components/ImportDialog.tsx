import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { importQuestionnaires, RECRUITMENT_LIMITS, recruitmentKeys, type ImportQuestionnairesResult } from '../api.ts';

const FORM_ID = 'recruitment-import-form';

export const ImportMessages = {
  count: `Selecione de 1 a ${RECRUITMENT_LIMITS.questionnaireFiles} arquivos.`,
  size: 'O lote deve ter até 4 MB. Importe os arquivos em mais de uma vez.',
  invalidJson: (name: string) => `JSON inválido: ${name}`,
  candidatesBatch: (name: string) => `${name} é um lote de currículos. Candidatos entram só pelo robô de importação.`,
} as const;

type Prepared = { responses: unknown[]; names: string[] };

/** Lê os arquivos no navegador e confere o que dá para conferir antes de enviar (RN-50). */
export async function prepareFiles(files: readonly File[]): Promise<Prepared | { error: string }> {
  if (files.length === 0 || files.length > RECRUITMENT_LIMITS.questionnaireFiles) return { error: ImportMessages.count };
  const responses: unknown[] = [];
  for (const file of files) {
    let value: unknown;
    try {
      value = JSON.parse(await file.text());
    } catch {
      return { error: ImportMessages.invalidJson(file.name) };
    }
    // O lote do robô (`{ selection, candidates }`) não é questionário: a importação de candidatos é só da conta de serviço.
    if (value !== null && typeof value === 'object' && 'candidates' in value) return { error: ImportMessages.candidatesBatch(file.name) };
    responses.push(value);
  }
  if (new TextEncoder().encode(JSON.stringify({ responses })).length > RECRUITMENT_LIMITS.questionnaireBatchBytes) return { error: ImportMessages.size };
  return { responses, names: files.map((f) => f.name) };
}

/**
 * Importar resultados de questionários (RN-50): de 1 a 20 arquivos JSON exportados pelas provas, de qualquer vaga. A
 * API analisa todos antes de gravar: um arquivo recusado recusa o lote, e cada recusa aparece com o nome do arquivo.
 * Reimportar o mesmo arquivo não duplica e preserva a revisão.
 */
export function ImportDialog({ onClose, onImported }: { onClose: () => void; onImported: (result: ImportQuestionnairesResult) => void }) {
  const queryClient = useQueryClient();
  const inputId = useId();
  const [files, setFiles] = useState<File[]>([]);
  const [clientError, setClientError] = useState<string | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const send = useMutation({
    mutationFn: (prepared: Prepared) => importQuestionnaires(prepared.responses),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: recruitmentKeys.all });
      onImported(result);
    },
  });
  const [reading, setReading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (send.isPending || reading) return;
    setReading(true);
    send.reset();
    const prepared = await prepareFiles(files);
    setReading(false);
    if ('error' in prepared) {
      setClientError(prepared.error);
      return;
    }
    setClientError(null);
    setNames(prepared.names);
    send.mutate(prepared);
  }

  // `400`: cada arquivo recusado vem em `details.fields` (`body.responses.<índice>`).
  const perFile = Object.entries(fieldErrors(send.error))
    .map(([field, message]) => {
      const index = /^responses\.(\d+)$/.exec(field)?.[1];
      return index === undefined ? null : `${names[Number(index)] ?? `Arquivo ${Number(index) + 1}`}: ${message}`;
    })
    .filter((line): line is string => line !== null);

  return (
    <Dialog
      title="Importar resultados"
      subtitle="Uma única entrada para todas as vagas."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form={FORM_ID} className="button primary" disabled={send.isPending || reading}>
            {send.isPending || reading ? 'Importando…' : 'Importar e analisar'}
          </button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={(event) => void onSubmit(event)} noValidate>
        <p>
          Selecione até {RECRUITMENT_LIMITS.questionnaireFiles} arquivos JSON de respostas: V7, FIN-1/FIN-2 ou os novos questionários. A vaga é identificada
          automaticamente. Reimportações idênticas preservam a análise e as observações.
        </p>
        <p className="rc-muted">Os currículos chegam pelo robô de importação: esta janela recebe só os resultados dos questionários.</p>
        <div className="field">
          <label htmlFor={inputId}>Arquivos de resultados</label>
          <input
            id={inputId}
            type="file"
            accept=".json,application/json"
            multiple
            aria-invalid={clientError || perFile.length ? true : undefined}
            aria-describedby={clientError ? `${inputId}-error` : perFile.length ? `${inputId}-files` : undefined}
            onChange={(event) => {
              setFiles([...(event.target.files ?? [])]);
              setClientError(null);
              send.reset();
            }}
          />
          {clientError && (
            <p className="form-error" id={`${inputId}-error`}>
              {clientError}
            </p>
          )}
        </div>
        {perFile.length > 0 ? (
          <div className="notice" role="alert" id={`${inputId}-files`}>
            <span>Nenhum arquivo foi importado. Corrija os arquivos abaixo e importe o lote de novo.</span>
            <ul>
              {perFile.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : (
          send.isError && <ErrorNotice error={send.error} />
        )}
      </form>
    </Dialog>
  );
}
