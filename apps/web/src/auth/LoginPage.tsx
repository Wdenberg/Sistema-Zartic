import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { api, unwrap } from '../api/client.ts';
import { ErrorNotice, Notice } from '../components/ErrorNotice.tsx';
import { AuthLayout } from './AuthLayout.tsx';
import { logout, logoutFailure } from './logout.ts';
import { safeNext } from './next.ts';
import { credentialErrorMessage, fetchMe, isUnauthenticated, ME_QUERY_KEY, replaceLocation, type NavigateFn } from './session.ts';

export const LOGOUT_FAILED_MESSAGE = 'Não foi possível confirmar a saída no servidor. A sessão pode continuar aberta neste navegador.';

type LoginBody = { email: string; password: string };

/**
 * `/login` (RF-01; ADR-013 §2.6).
 * - Com sessão válida, segue para o `next` sem pedir senha: o `/me` renova o access se preciso. É o caminho de volta do
 *   `forward_auth` dos questionários. O `next` passa por `safeNext`: sem *open redirect*.
 * - Sem sessão, o formulário: o gerenciador de senhas do navegador faz o "lembrar" (`autocomplete`), sem nada em JS.
 * - Erro: a mensagem da API (sempre a mesma no login, RN-09), ou a própria no 429, com o código em "detalhes".
 * - Depois do login, navegação completa para o `next`: o app começa do zero, já com a sessão.
 */
export function LoginPage({ navigate = replaceLocation }: { navigate?: NavigateFn }) {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const failedLogout = logoutFailure(params);
  // Depois de uma saída não confirmada (`?saida=erro`), não segue sozinho para o app: o usuário pediu para sair.
  const session = useQuery({ queryKey: ME_QUERY_KEY, queryFn: fetchMe, retry: false, enabled: !failedLogout });
  const login = useMutation({
    mutationFn: (body: LoginBody) => unwrap(api.POST('/api/auth/login', { body })),
    onSuccess: () => navigate(next),
  });
  const retryLogout = useMutation({ mutationFn: () => logout(navigate) });

  useEffect(() => {
    if (session.isSuccess) navigate(next);
  }, [session.isSuccess, navigate, next]);

  if (session.isLoading || session.isSuccess) {
    return (
      <AuthLayout title="Entrar">
        <p className="auth-status" role="status">
          Conferindo sua sessão…
        </p>
      </AuthLayout>
    );
  }

  const busy = login.isPending || login.isSuccess;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    login.mutate({ email: String(form.get('email') ?? ''), password: String(form.get('password') ?? '') });
  }

  return (
    <AuthLayout title="Entrar" subtitle="Use o e-mail e a senha da sua conta.">
      {failedLogout && (
        <Notice message={LOGOUT_FAILED_MESSAGE} requestId={failedLogout.requestId}>
          <button type="button" className="button secondary" disabled={retryLogout.isPending} onClick={() => retryLogout.mutate()}>
            {retryLogout.isPending ? 'Saindo…' : 'Tentar sair novamente'}
          </button>
        </Notice>
      )}
      {session.isError && !isUnauthenticated(session.error) && <ErrorNotice error={session.error} />}
      <form className="auth-form" onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor="login-email">E-mail</label>
          <input id="login-email" name="email" type="email" autoComplete="username" required maxLength={254} />
        </div>
        <div className="field">
          <label htmlFor="login-password">Senha</label>
          <input id="login-password" name="password" type="password" autoComplete="current-password" required maxLength={128} />
        </div>
        {login.isError && <ErrorNotice error={login.error} message={credentialErrorMessage(login.error)} />}
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
      <p className="auth-hint">Esqueceu a senha ou ainda não tem acesso? Fale com o administrador do sistema.</p>
    </AuthLayout>
  );
}
