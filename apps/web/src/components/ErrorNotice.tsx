import type { ReactNode } from 'react';
import { userMessage } from '../api/errors.ts';
import { Icon } from './Icon.tsx';

/**
 * Aviso de erro (ADR-013 §2.4): a mensagem ao usuário e, em "detalhes", o `requestId`, que liga o aviso ao log do
 * servidor para o suporte. Nunca mostra stack, código interno ou corpo da resposta. `role="alert"`: o leitor de tela
 * anuncia o aviso quando ele aparece.
 */
export function Notice({ message, requestId, children }: { message: string; requestId: string | null; children?: ReactNode }) {
  return (
    <div className="notice error-notice" role="alert">
      <Icon name="alert" size={17} />
      <div>
        <p>{message}</p>
        {children}
        {requestId && (
          <details>
            <summary>Detalhes</summary>
            <p>
              Código para o suporte: <code>{requestId}</code>
            </p>
          </details>
        )}
      </div>
    </div>
  );
}

/**
 * Aviso a partir de um erro de chamada à API (`userMessage`): a `message` da API, ou `message` quando a tela tem uma
 * mensagem própria para o caso (429 no login, por exemplo), e o `requestId` do erro. Erro que não veio da API vira a
 * mensagem genérica, sem id.
 */
export function ErrorNotice({ error, message, children }: { error: unknown; message?: string; children?: ReactNode }) {
  const info = userMessage(error);
  return (
    <Notice message={message ?? info.message} requestId={info.requestId}>
      {children}
    </Notice>
  );
}
