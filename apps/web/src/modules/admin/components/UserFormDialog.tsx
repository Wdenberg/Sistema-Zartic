import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../api/errors.ts';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { MutationError } from '../../../components/MutationError.tsx';
import { adminKeys, inviteUser, updateUser, type Invitation, type User } from '../api.ts';
import { PermissionMatrixField } from './PermissionMatrixField.tsx';
import {
  CUSTOM_PRESET_LABEL,
  DEFAULT_PRESET,
  PRESETS,
  presetMatrix,
  presetOf,
  toMatrix,
  type PermissionMatrix,
  type PresetId,
} from '../permissions.ts';

export type UserFormMode = 'invite' | 'edit' | 'view';

export type UserFormResult =
  | { kind: 'invited'; user: User; invitation: Invitation }
  | { kind: 'updated'; user: User };

/** Depois de um 409: o aviso de conflito, a versão atual já recarregada, ou o usuário que não existe mais. */
type Conflict = 'none' | 'reloaded' | 'gone';

const TITLES: Record<UserFormMode, string> = {
  invite: 'Convidar usuário',
  edit: 'Editar usuário e permissões',
  view: 'Permissões do usuário',
};

/**
 * Convite (RF-05), edição (RF-11) e consulta de um usuário, com a matriz de permissões.
 * - A API valida: `400` vira erro no campo (`details.fields`) e o aviso geral.
 * - Edição: envia a `revision` lida ao abrir. `409 REVISION_CONFLICT` mantém o que foi digitado e oferece
 *   "Recarregar", que traz a versão atual (nova `revision`) sem apagar o rascunho. Depois, salvar aplica o rascunho
 *   sobre a versão atual, ou "Descartar minhas alterações" volta para ela (ADR-013 §2.5).
 * - `onReload` relê a lista e devolve o usuário atual (`null` se ele não existe mais).
 */
export function UserFormDialog({
  mode,
  user,
  readOnlyReason,
  onClose,
  onReload,
  onSaved,
}: {
  mode: UserFormMode;
  user: User | null;
  readOnlyReason?: string;
  onClose: () => void;
  onReload: (id: string) => Promise<User | null>;
  onSaved: (result: UserFormResult) => void;
}) {
  const queryClient = useQueryClient();
  const ids = { name: useId(), email: useId(), preset: useId(), nameError: useId(), emailError: useId() };
  const [base, setBase] = useState<User | null>(user);
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [matrix, setMatrix] = useState<PermissionMatrix>(() => (user ? toMatrix(user.permissions) : presetMatrix(DEFAULT_PRESET)));
  const [conflict, setConflict] = useState<Conflict>('none');
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const readOnly = mode === 'view';

  const save = useMutation({
    // O resultado do convite traz o link de uso único: sai do cache assim que o diálogo fecha.
    gcTime: 0,
    mutationFn: async (draft: { name: string; email: string; permissions: PermissionMatrix; revision: number }): Promise<UserFormResult> => {
      if (mode === 'invite') {
        const created = await inviteUser({ name: draft.name, email: draft.email, permissions: draft.permissions });
        return { kind: 'invited', user: created.user, invitation: created.invitation };
      }
      if (!base) throw new Error('Usuário ausente na edição.');
      return { kind: 'updated', user: await updateUser(base.id, { revision: draft.revision, name: draft.name, permissions: draft.permissions }) };
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.all });
      onSaved(result);
    },
  });

  const errors = fieldErrors(save.error);
  const formRef = useRef<HTMLFormElement>(null);
  // 400: o foco vai para o primeiro campo recusado, que pode estar fora da vista no alto da janela.
  useEffect(() => {
    if (save.error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [save.error]);
  const permissionsError = Object.entries(errors).find(([field]) => field === 'permissions' || field.startsWith('permissions.'))?.[1];
  const preset = presetOf(matrix);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || save.isPending || conflict === 'gone') return;
    save.mutate({ name, email, permissions: matrix, revision: base?.revision ?? 0 });
  }

  async function reload() {
    if (!base) return;
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await onReload(base.id);
      save.reset();
      if (!fresh) return setConflict('gone');
      setBase(fresh);
      setConflict('reloaded');
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  function discardDraft() {
    if (!base) return;
    setName(base.name);
    setMatrix(toMatrix(base.permissions));
    setConflict('none');
  }

  return (
    <Dialog
      title={TITLES[mode]}
      subtitle={mode === 'invite' ? 'Cadastro interno · Entrada por convite' : user?.email}
      onClose={onClose}
      className="admin-modal"
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate>
        {readOnly && readOnlyReason && (
          <div className="notice blue">
            <Icon name="info" size={17} />
            <span>{readOnlyReason}</span>
          </div>
        )}
        <div className="form-grid">
          <div className="field">
            <label htmlFor={ids.name}>Nome completo</label>
            <input
              id={ids.name}
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              autoComplete="off"
              readOnly={readOnly}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? ids.nameError : undefined}
            />
            {errors.name && (
              <p className="form-error" id={ids.nameError}>
                {errors.name}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor={ids.email}>E-mail</label>
            <input
              id={ids.email}
              name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={254}
              autoComplete="off"
              readOnly={mode !== 'invite'}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? ids.emailError : undefined}
            />
            <small>O e-mail é o login da pessoa e não muda depois do convite.</small>
            {errors.email && (
              <p className="form-error" id={ids.emailError}>
                {errors.email}
              </p>
            )}
          </div>
          {!readOnly && (
            <div className="field">
              <label htmlFor={ids.preset}>Perfil de permissões</label>
              <select
                id={ids.preset}
                value={preset ?? 'custom'}
                onChange={(event) => {
                  if (event.target.value !== 'custom') setMatrix(presetMatrix(event.target.value as PresetId));
                }}
              >
                {PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
                <option value="custom">{CUSTOM_PRESET_LABEL}</option>
              </select>
              <small>Escolha uma base e ajuste as áreas abaixo.</small>
            </div>
          )}
        </div>
        <PermissionMatrixField matrix={matrix} onChange={setMatrix} readOnly={readOnly} error={permissionsError} />
        <div className="notice blue permission-note">
          <Icon name="info" size={16} />
          <span>
            Relatórios incluem os dados de clientes e atendimentos necessários à análise: quem visualiza Relatórios consulta e
            exporta esses dados. Editar Administração permite gerenciar o acesso de outras pessoas.
          </span>
        </div>

        {conflict === 'reloaded' && !save.isError && (
          <div className="notice blue" role="status">
            <Icon name="info" size={17} />
            <div className="notice-stack">
              <p>Versão atual carregada. O que você digitou foi mantido: salve para aplicar sobre a versão atual, ou descarte.</p>
              <button type="button" className="button secondary" onClick={discardDraft}>
                Descartar minhas alterações
              </button>
            </div>
          </div>
        )}
        {conflict === 'gone' && <ErrorNotice error={null} message="Este usuário não existe mais. O convite pode ter sido cancelado em outra sessão." />}
        {reloadError ? <ErrorNotice error={reloadError} /> : null}
        {save.isError && <MutationError error={save.error} onReload={() => void reload()} reloading={reloading} />}

        <div className="admin-form-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            {readOnly ? 'Fechar' : 'Cancelar'}
          </button>
          {!readOnly && (
            <button type="submit" className="button primary" disabled={save.isPending || conflict === 'gone'}>
              {save.isPending ? 'Salvando…' : mode === 'invite' ? 'Convidar e gerar link' : 'Salvar alterações'}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
