import { useId, useState } from 'react';
import { logout } from '../auth/logout.ts';
import { replaceLocation, type Me, type NavigateFn } from '../auth/session.ts';
import { Icon } from '../components/Icon.tsx';
import { initials } from '../lib/initials.ts';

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
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">{initials(me.user.name)}</span>
        <span className="sr-only">Menu de {me.user.name}</span>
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
