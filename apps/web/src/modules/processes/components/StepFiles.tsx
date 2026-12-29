import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { downloadBlob } from '../../../lib/download.ts';
import { formatDateTime } from '../../../lib/format.ts';
import { deleteFile, downloadFile, FILE_ACCEPT, MAX_FILE_BYTES, processesKeys, uploadFile, type Process, type ProcessFile, type ProcessStep } from '../api.ts';

export const FILE_TOO_LARGE = 'O arquivo deve ter até 10 MB.';

const sizeLabel = (bytes: number) => `${Math.max(1, Math.ceil(bytes / 1024)).toLocaleString('pt-BR')} KB`;

/**
 * Documentos da etapa (RF-52, RN-46): anexar (gravado ao escolher o arquivo), baixar pela sessão e remover com
 * confirmação. Anexar e remover não mudam a `revision` do processo; a lista vem do processo relido. O tipo é conferido
 * pela API pelo conteúdo (`415`); o tamanho, também aqui, antes de enviar.
 */
export function StepFiles({ process, step, editable }: { process: Process; step: ProcessStep; editable: boolean }) {
  const queryClient = useQueryClient();
  const inputId = useId();
  const [notice, setNotice] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // Remover troca o botão clicado pela confirmação, "Manter" a desfaz e confirmar tira o documento da lista: nos três
  // casos o botão clicado some. O foco segue para "Manter" (a escolha segura), de volta para o "Remover" do documento,
  // ou para o campo de anexo, e não cai no <body>.
  const focusKeep = useCallback((element: HTMLButtonElement | null) => element?.focus(), []);
  const backTo = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const files = process.files.filter((f) => f.stepId === step.id);
  const refresh = () => queryClient.invalidateQueries({ queryKey: processesKeys.detail(process.id) });

  const upload = useMutation({
    mutationFn: (file: File) => uploadFile(process.id, step.id, file),
    onSuccess: async (file) => {
      await refresh();
      setNotice(`Documento "${file.name}" salvo.`);
    },
  });
  const download = useMutation({
    mutationFn: async (file: ProcessFile) => ({ file, blob: await downloadFile(file.id) }),
    onSuccess: ({ file, blob }) => downloadBlob(file.name, blob),
  });
  const remove = useMutation({
    mutationFn: (file: ProcessFile) => deleteFile(file.id).then(() => file),
    onSuccess: async (file) => {
      setConfirming(null);
      await refresh();
      setNotice(`Documento "${file.name}" removido.`);
    },
  });
  const busy = upload.isPending || remove.isPending;
  // O campo de anexo fica desabilitado enquanto a remoção corre: o foco vai para ele quando ela termina.
  useEffect(() => {
    if (remove.isSuccess) inputRef.current?.focus();
  }, [remove.isSuccess]);

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy) return;
    setNotice(null);
    remove.reset();
    if (file.size > MAX_FILE_BYTES) {
      upload.reset();
      setLocalError(FILE_TOO_LARGE);
      return;
    }
    setLocalError(null);
    upload.mutate(file);
  }

  return (
    <div className="p-upload">
      <strong>Documento obrigatório</strong>
      <p>{step.evidence}</p>
      <ul aria-label="Documentos anexados">
        {files.length === 0 && <li>Nenhum documento anexado.</li>}
        {files.map((file) => (
          <li key={file.id}>
            <button type="button" className="link-button" onClick={() => download.mutate(file)} disabled={download.isPending}>
              {file.name}
            </button>
            <small>
              {sizeLabel(file.sizeBytes)} · {file.uploadedByName ?? 'Usuário removido'} · {formatDateTime(file.createdAt)}
            </small>
            {editable &&
              (confirming === file.id ? (
                <span className="p-file-confirm">
                  Remover este documento?{' '}
                  <button type="button" className="button secondary" disabled={remove.isPending} onClick={() => remove.mutate(file)}>
                    {remove.isPending ? 'Removendo…' : 'Remover'}
                  </button>{' '}
                  <button
                    type="button"
                    className="button secondary"
                    ref={focusKeep}
                    disabled={remove.isPending}
                    onClick={() => {
                      backTo.current = file.id;
                      setConfirming(null);
                    }}
                  >
                    Manter
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="link-button danger-link"
                  ref={(element) => {
                    if (!element || backTo.current !== file.id) return;
                    backTo.current = null;
                    element.focus();
                  }}
                  disabled={busy}
                  onClick={() => {
                    remove.reset();
                    setNotice(null);
                    setConfirming(file.id);
                  }}
                  aria-label={`Remover ${file.name}`}
                >
                  Remover
                </button>
              ))}
          </li>
        ))}
      </ul>
      {editable && (
        <>
          <label className="p-file-label" htmlFor={inputId}>
            Anexar PDF ou imagem (até 10 MB)
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept={FILE_ACCEPT}
            disabled={busy}
            onChange={onFile}
            aria-invalid={localError || upload.isError ? true : undefined}
            aria-describedby={localError || upload.isError ? `${inputId}-error` : undefined}
          />
          <small>{upload.isPending ? 'Enviando o documento…' : 'O anexo é salvo ao selecionar. A etapa só conclui com documento.'}</small>
        </>
      )}
      {notice && (
        <p className="p-muted" role="status">
          {notice}
        </p>
      )}
      <div id={`${inputId}-error`}>
        {localError && (
          <p className="form-error" role="alert">
            {localError}
          </p>
        )}
        {upload.isError && <ErrorNotice error={upload.error} />}
      </div>
      {remove.isError && <ErrorNotice error={remove.error} />}
      {download.isError && <ErrorNotice error={download.error} />}
    </div>
  );
}
