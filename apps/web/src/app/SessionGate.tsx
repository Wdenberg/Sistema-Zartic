import { loginRedirectUrl } from '../api/client.ts';
import { isUnauthenticated, useMe } from '../auth/session.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { Shell } from './Shell.tsx';

/**
 * Bootstrap (ADR-013 §2.3 e §2.6): `GET /api/auth/me` ao abrir o app.
 * - Com sessão, o shell. Ele fica mesmo se uma nova consulta do `/me` falhar depois (ao voltar a rede, por exemplo):
 *   se a sessão tiver acabado, o cliente já navega para o login.
 * - 401: o cliente já emitiu `session:ended` e está indo para `/login?next=<tela atual>` (`client.ts`). Fica um link,
 *   para o caso raro de a navegação não acontecer.
 * - Outro erro (rede, servidor fora do ar, 403): o aviso com o código em "detalhes" e uma nova tentativa, sem sair.
 */
export function SessionGate() {
  const me = useMe();

  if (me.data) return <Shell me={me.data} />;
  if (me.isPending) {
    return (
      <p className="boot-status" role="status">
        Carregando Zartic 360°…
      </p>
    );
  }
  if (isUnauthenticated(me.error)) {
    return (
      <div className="boot-status" role="status">
        <p>Sua sessão terminou.</p>
        <a className="button primary" href={loginRedirectUrl(window.location) ?? '/login'}>
          Entrar novamente
        </a>
      </div>
    );
  }
  return (
    <div className="boot-status">
      <ErrorNotice error={me.error} />
      <button type="button" className="button secondary" disabled={me.isFetching} onClick={() => void me.refetch()}>
        Tentar novamente
      </button>
    </div>
  );
}
