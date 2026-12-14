import { useId, useState } from 'react';
import { logout } from '../auth/logout.ts';
import { replaceLocation, type Me, type NavigateFn } from '../auth/session.ts';
import { Icon } from '../components/Icon.tsx';

const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

/**
 * Menu do usuário: nome, e-mail e "Sair" (RF-03). A saída é uma navegação completa para `/login`, qualquer que seja a
 * resposta do logout (`logout.ts`).
 */
export function UserMenu({ me, navigate = replaceLocation }: { me: Me; navigate?: NavigateFn }) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const panelId = useId();

  function onLeave() {
    setLeaving(true);
    void logout(navigate);
  }

  return (
    <div
      className="user-menu"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        className="avatar amber user-menu-button"
        aria-label={`Menu de ${me.user.name}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        {initials(me.user.name)}
      </button>
      <div className="user-menu-panel" id={panelId} hidden={!open}>
        <strong>{me.user.name}</strong>
        <span>{me.user.email}</span>
        <button type="button" className="button secondary" disabled={leaving} onClick={onLeave}>
          <Icon name="logout" size={15} /> {leaving ? 'Saindo…' : 'Sair'}
        </button>
      </div>
    </div>
  );
}
