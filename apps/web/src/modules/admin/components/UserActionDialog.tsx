import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { adminKeys, cancelInvitation, resendInvitation, updateUser, type Invitation, type User } from '../api.ts';

export type UserAction = 'suspend' | 'reactivate' | 'resend' | 'cancel';

export type UserActionResult =
  | { kind: 'status'; user: User }
  | { kind: 'resent'; user: User; invitation: Invitation }
  | { kind: 'cancelled'; user: User };

const COPY: Record<UserAction, { title: string; confirm: string; text: (name: string) => string }> = {
  suspend: {
    title: 'Suspender usuário',
    confirm: 'Confirmar suspensão',
    text: (name) =>
      `${name} deixa de entrar no sistema, e as sessões abertas terminam agora. As permissões ficam guardadas para uma eventual reativação.`,
  },
  reactivate: {
    title: 'Reativar usuário',
    confirm: 'Confirmar reativação',
    text: (name) => `${name} volta a entrar com a senha que já tinha, com as permissões deste cadastro.`,
  },
  resend: {
    title: 'Gerar novo link de convite',
    confirm: 'Gerar novo link',
    text: (name) => `O link enviado antes para ${name} deixa de funcionar. O novo link aparece na próxima janela, para você copiar.`,
  },
  cancel: {
    title: 'Cancelar convite',
    confirm: 'Cancelar convite',
    text: (name) => `O cadastro de ${name} é removido e o link enviado deixa de funcionar. O e-mail fica livre para um novo convite.`,
  },
};

/**
 * Confirmação das ações de um usuário: suspender e reativar (RF-11, RF-12; `PATCH` com a `revision`), novo link de
 * convite (RF-07) e cancelar convite (RF-09). `409 REVISION_CONFLICT` na suspensão ou reativação: "Recarregar" traz a
 * situação atual, e a pessoa confirma de novo. `422` (o convidado aceitou no meio do caminho, por exemplo) mostra a
 * mensagem da API.
 */
export function UserActionDialog({
  action,
  user,
  onClose,
  onReload,
  onDone,
}: {
  action: UserAction;
  user: User;
  onClose: () => void;
  onReload: (id: string) => Promise<User | null>;
  onDone: (result: UserActionResult) => void;
}) {
  const queryClient = useQueryClient();
  const [base, setBase] = useState(user);
  const [reloaded, setReloaded] = useState<'none' | 'reloaded' | 'gone'>('none');
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const copy = COPY[action];

  const run = useMutation({
    // O novo link de convite sai do cache assim que o diálogo fecha.
    gcTime: 0,
    mutationFn: async (target: User): Promise<UserActionResult> => {
      if (action === 'resend') return { kind: 'resent', user: target, invitation: (await resendInvitation(target.id)).invitation };
      if (action === 'cancel') {
        await cancelInvitation(target.id);
        return { kind: 'cancelled', user: target };
      }
      const status = action === 'suspend' ? 'suspended' : 'active';
      return { kind: 'status', user: await updateUser(target.id, { revision: target.revision, status }) };
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.all });
      onDone(result);
    },
  });

  async function reload() {
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await onReload(base.id);
      run.reset();
      if (!fresh) return setReloaded('gone');
      setBase(fresh);
      setReloaded('reloaded');
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  const targetStatus = action === 'suspend' ? 'suspended' : action === 'reactivate' ? 'active' : null;
  const alreadyDone = targetStatus !== null && base.status === targetStatus;
  const blocked = reloaded === 'gone' || alreadyDone;

  return (
    <Dialog title={copy.title} subtitle={base.email} onClose={onClose}>
      <p className="admin-confirm">{copy.text(base.name)}</p>
      {reloaded === 'reloaded' && !run.isError && (
        <div className="notice blue" role="status">
          <Icon name="info" size={17} />
          <span>{alreadyDone ? 'Versão atual carregada: a situação já é a que você pediu.' : 'Versão atual carregada. Confira e confirme de novo.'}</span>
        </div>
      )}
      {reloaded === 'gone' && <ErrorNotice error={null} message="Este usuário não existe mais. O convite pode ter sido cancelado em outra sessão." />}
      {reloadError ? <ErrorNotice error={reloadError} /> : null}
      {run.isError && (
        <MutationError
          error={run.error}
          onReload={() => void reload()}
          reloading={reloading}
          conflictHint="Recarregue para ver a situação atual antes de confirmar de novo."
        />
      )}
      <div className="admin-form-actions">
        <button type="button" className="button secondary" onClick={onClose}>
          {blocked ? 'Fechar' : 'Voltar'}
        </button>
        {!blocked && (
          <button
            type="button"
            className={action === 'suspend' || action === 'cancel' ? 'button danger' : 'button primary'}
            disabled={run.isPending}
            onClick={() => run.mutate(base)}
          >
            {run.isPending ? 'Enviando…' : copy.confirm}
          </button>
        )}
      </div>
    </Dialog>
  );
}
