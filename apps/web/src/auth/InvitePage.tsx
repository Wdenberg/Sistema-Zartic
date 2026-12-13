import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, unwrap } from '../api/client.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { AuthLayout } from './AuthLayout.tsx';
import { inviteToken } from './invite-token.ts';
import { credentialErrorMessage, replaceLocation, type NavigateFn } from './session.ts';

/** A política do `SPEC.md` RNF-02, mostrada antes do envio. A API confere a regra inteira e responde com o motivo. */
export const PASSWORD_POLICY =
  'A senha precisa ter de 10 a 128 caracteres. Evite repetições (aaaa, abcabc), sequências (abc, 123, qwerty), ' +
  'palavras óbvias (zartic, senha, admin), anos e o seu e-mail. Uma frase com palavras sem relação entre si costuma funcionar bem.';
export const MISSING_TOKEN_MESSAGE =
  'O link do convite está incompleto. Abra o link completo que você recebeu ou peça um novo convite ao administrador.';

/**
 * `/convite` (RF-06; ADR-003). O token chega no fragmento e já saiu da barra no carregamento (`invite-token.ts`).
 * - A senha nova e a confirmação são conferidas aqui só no tamanho e na igualdade; o resto da política é da API.
 * - Convite inválido, usado, revogado ou expirado: a API responde 400 com uma única mensagem, que já orienta a pedir um
 *   novo convite ao administrador (`docs/spec/identidade.md`, regras do aceite).
 * - Aceite: a API ativa a conta e já abre a sessão. Navegação completa para `/`.
 * Também recebe o link do `user:reinvite` (RF-15) de quem já tinha conta: o aceite redefine a senha.
 */
export function InvitePage({ navigate = replaceLocation, token = inviteToken() }: { navigate?: NavigateFn; token?: string | null }) {
  const [problem, setProblem] = useState<string | null>(null);
  const accept = useMutation({
    mutationFn: (password: string) => unwrap(api.POST('/api/auth/invitations/accept', { body: { token: token ?? '', password } })),
    onSuccess: () => navigate('/'),
  });

  if (!token) {
    return (
      <AuthLayout title="Convite incompleto">
        <p className="auth-status">{MISSING_TOKEN_MESSAGE}</p>
        <a className="button secondary" href="/login">
          Ir para o login
        </a>
      </AuthLayout>
    );
  }

  const busy = accept.isPending || accept.isSuccess;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    const confirmation = String(form.get('confirmation') ?? '');
    if (password.length < 10 || password.length > 128) return setProblem('A senha precisa ter de 10 a 128 caracteres.');
    if (password !== confirmation) return setProblem('As senhas não conferem. Digite a mesma senha nos dois campos.');
    setProblem(null);
    accept.mutate(password);
  }

  return (
    <AuthLayout title="Definir sua senha" subtitle="Defina a senha para entrar no Zartic 360°.">
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        <p id="invite-policy" className="auth-policy">
          {PASSWORD_POLICY}
        </p>
        <div className="field">
          <label htmlFor="invite-password">Nova senha</label>
          <input
            id="invite-password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            maxLength={128}
            aria-describedby="invite-policy"
          />
        </div>
        <div className="field">
          <label htmlFor="invite-confirmation">Confirme a nova senha</label>
          <input id="invite-confirmation" name="confirmation" type="password" autoComplete="new-password" required maxLength={128} />
        </div>
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        {accept.isError && <ErrorNotice error={accept.error} message={credentialErrorMessage(accept.error)} />}
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? 'Salvando…' : 'Definir senha e entrar'}
        </button>
      </form>
    </AuthLayout>
  );
}
