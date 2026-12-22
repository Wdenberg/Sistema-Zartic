import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { hasScope, type Me } from '../../../auth/session.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { AdminTabs } from '../components/AdminTabs.tsx';
import { adminKeys, fetchUser, loadedUsers, usersQuery, type Invitation, type User, type UserStatus } from '../api.ts';
import { InvitationDialog } from '../components/InvitationDialog.tsx';
import { UserActionDialog, type UserAction, type UserActionResult } from '../components/UserActionDialog.tsx';
import { UserCard, type CardAction } from '../components/UserCard.tsx';
import { UserFormDialog, type UserFormMode, type UserFormResult } from '../components/UserFormDialog.tsx';

type Open =
  | { kind: 'form'; mode: UserFormMode; user: User | null; reason?: string }
  | { kind: 'action'; action: UserAction; user: User }
  | { kind: 'link'; title: string; user: User; invitation: Invitation };

/** Filtro de situação, enviado à API (`?status`). Situação não identifica pessoa: pode ficar na URL (ADR-013 §2.5). */
const STATUS_FILTERS: readonly (readonly [UserStatus | '', string])[] = [
  ['', 'Todas as situações'],
  ['active', 'Ativos'],
  ['invited', 'Convites pendentes'],
  ['suspended', 'Suspensos'],
];

const parseStatus = (value: string | null): UserStatus | null =>
  value === 'active' || value === 'invited' || value === 'suspended' ? value : null;

const READ_ONLY = {
  owner: 'O proprietário tem todas as permissões e não pode ser alterado por este menu.',
  self: 'Você não altera o próprio acesso por este menu. Peça a outra pessoa com edição na Administração.',
  viewer: 'Seu acesso à Administração é só de consulta.',
};

/**
 * Usuários e permissões (RF-05 a RF-12): lista paginada por cursor, com a situação filtrada na API. Sem busca livre:
 * a API não filtra por texto, e filtrar só as páginas carregadas enganaria (ADR-013 §2.5).
 */
export function UsersPage({ me }: { me: Me }) {
  const canEdit = hasScope(me.scopes, 'admin', 'edit');
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const status = parseStatus(params.get('status'));
  const users = useInfiniteQuery(usersQuery(status));
  const [open, setOpen] = useState<Open | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  // O cartão do convite cancelado some da lista: o foco que a janela devolveu a ele iria para o <body>. Ele vai para o
  // aviso, que o leitor de tela anuncia. O aviso nasce de novo a cada ação (a ação limpa o anterior), e o React liga o
  // ref depois de a janela fechar e devolver o foco, então este foco vale.
  const focusFlash = useRef(false);
  const list = loadedUsers(users.data);

  async function reloadUser(id: string): Promise<User | null> {
    const fresh = await fetchUser(id);
    void queryClient.invalidateQueries({ queryKey: adminKeys.users });
    return fresh;
  }

  function onCardAction(user: User, action: CardAction) {
    setFlash(null);
    if (action === 'edit') return setOpen({ kind: 'form', mode: 'edit', user });
    if (action === 'view') {
      const reason = user.role === 'owner' ? READ_ONLY.owner : user.id === me.user.id ? READ_ONLY.self : READ_ONLY.viewer;
      return setOpen({ kind: 'form', mode: 'view', user, reason });
    }
    setOpen({ kind: 'action', action, user });
  }

  function onSaved(result: UserFormResult) {
    if (result.kind === 'invited') {
      setFlash(`Convite criado para ${result.user.name}.`);
      return setOpen({ kind: 'link', title: 'Convite criado', user: result.user, invitation: result.invitation });
    }
    setFlash(`Alterações de ${result.user.name} salvas.`);
    setOpen(null);
  }

  function onActionDone(result: UserActionResult) {
    if (result.kind === 'resent') return setOpen({ kind: 'link', title: 'Novo link de convite', user: result.user, invitation: result.invitation });
    if (result.kind === 'cancelled') {
      setFlash(`Convite de ${result.user.name} cancelado.`);
      focusFlash.current = true;
    } else setFlash(result.user.status === 'suspended' ? `${result.user.name} foi suspenso.` : `${result.user.name} foi reativado.`);
    setOpen(null);
  }

  function onStatusFilter(value: string) {
    const next = new URLSearchParams(params);
    if (parseStatus(value)) next.set('status', value);
    else next.delete('status');
    setParams(next, { replace: true });
  }

  return (
    <>
      <PageHead
        eyebrow="CONTROLE DE ACESSO"
        title="Usuários e permissões"
        subtitle="Defina quem participa da gestão e o que cada pessoa pode visualizar ou editar."
        actions={
          <>
            <button type="button" className="button secondary" disabled={users.isFetching} onClick={() => void users.refetch()}>
              <Icon name="refresh" size={15} /> Atualizar
            </button>
            {canEdit && (
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  setFlash(null);
                  setOpen({ kind: 'form', mode: 'invite', user: null });
                }}
              >
                <Icon name="plus" size={16} /> Convidar usuário
              </button>
            )}
          </>
        }
      />
      <AdminTabs />
      <div className="notice blue admin-sharing">
        <Icon name="lock" size={18} />
        <div>
          <strong>Entrada por convite</strong>
          <p>
            O convidado recebe um link de uso único e define a própria senha. O sistema não envia e-mail: copie o link e envie
            por um canal seguro.
          </p>
        </div>
      </div>
      {flash && (
        <div
          className="notice blue"
          role="status"
          tabIndex={-1}
          ref={(element) => {
            if (!element || !focusFlash.current) return;
            focusFlash.current = false;
            element.focus();
          }}
        >
          <Icon name="circlecheck" size={17} />
          <span>{flash}</span>
        </div>
      )}
      <div className="toolbar admin-toolbar">
        <label className="toolbar-field">
          <span>Situação</span>
          <select value={status ?? ''} onChange={(event) => onStatusFilter(event.target.value)}>
            {STATUS_FILTERS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {users.isRefetchError && <ErrorNotice error={users.error} />}
      {users.isPending ? (
        <LoadingState label="Carregando usuários…" />
      ) : users.isError && !users.data ? (
        <ErrorState error={users.error} onRetry={() => void users.refetch()} retrying={users.isFetching} />
      ) : list.length === 0 ? (
        <EmptyState title={status ? 'Nenhum usuário nesta situação.' : 'Nenhum usuário cadastrado.'} icon="info">
          {status ? 'Escolha outra situação no filtro.' : canEdit ? 'Convide a primeira pessoa da equipe.' : null}
        </EmptyState>
      ) : (
        <>
          <div className="user-grid">
            {list.map((user) => (
              <UserCard
                key={user.id}
                user={user}
                self={user.id === me.user.id}
                canEdit={canEdit}
                onAction={(action) => onCardAction(user, action)}
              />
            ))}
          </div>
          <LoadMore
            hasNextPage={users.hasNextPage}
            isFetchingNextPage={users.isFetchingNextPage}
            fetchNextPage={users.fetchNextPage}
            error={users.isFetchNextPageError ? users.error : null}
          />
        </>
      )}

      {open?.kind === 'form' && (
        <UserFormDialog
          // Uma instância por pessoa: o rascunho de uma nunca aparece no formulário de outra.
          key={open.user?.id ?? 'convite'}
          mode={open.mode}
          user={open.user}
          readOnlyReason={open.reason}
          onClose={() => setOpen(null)}
          onReload={reloadUser}
          onSaved={onSaved}
        />
      )}
      {open?.kind === 'action' && (
        <UserActionDialog action={open.action} user={open.user} onClose={() => setOpen(null)} onReload={reloadUser} onDone={onActionDone} />
      )}
      {open?.kind === 'link' && <InvitationDialog title={open.title} person={open.user} invitation={open.invitation} onClose={() => setOpen(null)} />}
    </>
  );
}
