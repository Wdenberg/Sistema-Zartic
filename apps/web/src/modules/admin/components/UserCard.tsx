import { useId } from 'react';
import { Link } from 'react-router';
import { Icon } from '../../../components/Icon.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import type { User } from '../api.ts';
import { CUSTOM_PRESET_LABEL, LEVEL_LABELS, matrixSummary, PERMISSION_MODULES, PRESETS, presetOf, toMatrix } from '../permissions.ts';
import type { UserAction } from './UserActionDialog.tsx';

export type CardAction = UserAction | 'edit' | 'view';

const STATUS = {
  invited: { label: 'Convite pendente', color: 'blue' },
  active: { label: 'Ativo', color: 'green' },
  suspended: { label: 'Suspenso', color: 'red' },
} as const;

const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

function accessText(user: User): string {
  if (user.lastLoginAt) return `Último acesso em ${formatDateTime(user.lastLoginAt)}`;
  return user.status === 'invited' ? 'Aguardando o aceite do convite' : 'Ainda não entrou';
}

/**
 * Cartão de um usuário. As ações aparecem só com `admin:edit` e nunca para o proprietário (RN-03) nem para o próprio
 * usuário (RN-04): a API recusa com 403 de qualquer jeito, e a tela não oferece o que vai falhar.
 */
export function UserCard({ user, self, canEdit, onAction }: { user: User; self: boolean; canEdit: boolean; onAction: (action: CardAction) => void }) {
  const owner = user.role === 'owner';
  const matrix = toMatrix(user.permissions);
  const presetId = presetOf(matrix);
  const profile = owner ? 'Proprietário' : (PRESETS.find((preset) => preset.id === presetId)?.label ?? CUSTOM_PRESET_LABEL);
  const status = STATUS[user.status];
  const visible = PERMISSION_MODULES.filter((module) => matrix[module.id] !== 'none');
  const editable = canEdit && !owner && !self;
  // Os botões repetem o mesmo nome em todos os cartões ("Editar", "Suspender"): a descrição diz de quem é, para quem
  // percorre os botões pelo leitor de tela.
  const nameId = useId();

  return (
    <article className="user-card" aria-label={user.name}>
      <div className="user-card-head">
        <span className="user-initial" aria-hidden="true">
          {initials(user.name)}
        </span>
        <div>
          <h3 id={nameId}>
            {user.name}
            {self && <span className="user-self"> (você)</span>}
          </h3>
          <p>{user.email}</p>
        </div>
        <span className={`chip ${status.color}`}>{status.label}</span>
      </div>
      <div className="user-profile">
        <strong>{profile}</strong>
        <span>{owner ? 'Todas as permissões, protegidas' : matrixSummary(matrix)}</span>
      </div>
      <div className="user-modules">
        {visible.length ? (
          visible.map((module) => (
            <span key={module.id} title={LEVEL_LABELS[matrix[module.id]]}>
              {module.label} <Icon name={matrix[module.id] === 'edit' ? 'edit' : 'eye'} size={11} />
              <span className="sr-only">: {LEVEL_LABELS[matrix[module.id]]}</span>
            </span>
          ))
        ) : (
          <span>Nenhuma área liberada</span>
        )}
      </div>
      <p className="user-access-state">
        <Icon name={user.lastLoginAt ? 'circlecheck' : 'clock'} size={14} /> {accessText(user)}
      </p>
      <div className="user-card-foot">
        <small>Atualizado em {formatDateTime(user.updatedAt)}</small>
        <div>
          {editable ? (
            <button type="button" aria-describedby={nameId} className="button secondary" onClick={() => onAction('edit')}>
              Editar
            </button>
          ) : (
            <button type="button" aria-describedby={nameId} className="button secondary" onClick={() => onAction('view')}>
              Ver permissões
            </button>
          )}
          {editable && user.status === 'invited' && (
            <>
              <button type="button" aria-describedby={nameId} className="text-link" onClick={() => onAction('resend')}>
                Novo link
              </button>
              <button type="button" aria-describedby={nameId} className="text-link danger-link" onClick={() => onAction('cancel')}>
                Cancelar convite
              </button>
            </>
          )}
          {editable && user.status === 'active' && (
            <button type="button" aria-describedby={nameId} className="text-link danger-link" onClick={() => onAction('suspend')}>
              Suspender
            </button>
          )}
          {editable && user.status === 'suspended' && (
            <button type="button" aria-describedby={nameId} className="text-link" onClick={() => onAction('reactivate')}>
              Reativar
            </button>
          )}
          <Link className="text-link" aria-describedby={nameId} to={`/admin/auditoria?entityType=user&entityId=${encodeURIComponent(user.id)}`}>
            Histórico
          </Link>
        </div>
      </div>
    </article>
  );
}
