import { isRevisionConflict, REVISION_CONFLICT_MESSAGE } from '../api/errors.ts';
import { ErrorNotice } from './ErrorNotice.tsx';

/**
 * Erro de uma gravação (ADR-013 §2.5):
 * - `409 REVISION_CONFLICT`: "Este registro mudou em outra sessão." e o botão "Recarregar", que traz a versão atual do
 *   registro. O formulário continua com o que foi digitado; quem chama decide o que o recarregar faz com o rascunho;
 * - outro erro: a mensagem da API, com o código em "Detalhes".
 */
export function MutationError({
  error,
  onReload,
  reloading = false,
  conflictHint = 'O que você digitou continua no formulário. Recarregue para trazer a versão atual antes de salvar de novo.',
}: {
  error: unknown;
  onReload?: () => void;
  reloading?: boolean;
  conflictHint?: string;
}) {
  if (isRevisionConflict(error) && onReload) {
    return (
      <ErrorNotice error={error} message={REVISION_CONFLICT_MESSAGE}>
        <p>{conflictHint}</p>
        <button type="button" className="button secondary" disabled={reloading} onClick={onReload}>
          {reloading ? 'Recarregando…' : 'Recarregar'}
        </button>
      </ErrorNotice>
    );
  }
  return <ErrorNotice error={error} />;
}
