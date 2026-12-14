import { CopyField } from '../../../components/CopyField.tsx';
import { Dialog } from '../../../components/Dialog.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import type { Invitation } from '../api.ts';

/**
 * Link de convite para copiar (RF-05, RF-07). A v1 não envia e-mail (`docs/spec/identidade.md`): o administrador
 * entrega o link por um canal seguro. O link só existe nesta janela: não vai para URL, armazenamento nem log.
 */
export function InvitationDialog({
  title,
  person,
  invitation,
  onClose,
}: {
  title: string;
  person: { name: string; email: string };
  invitation: Invitation;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} subtitle={`${person.name} · ${person.email}`} onClose={onClose}>
      <p className="admin-confirm">
        Envie este link para {person.name} por um canal seguro. Ele vale uma única vez, até {formatDateTime(invitation.expiresAt)}, e a
        pessoa define a própria senha ao abrir.
      </p>
      <CopyField label="Link de convite" value={invitation.url} copyLabel="Copiar link" />
      <div className="notice">
        <Icon name="alert" size={17} />
        <span>O link não aparece de novo depois que esta janela fecha. Se ele se perder, gere um novo link no cadastro da pessoa.</span>
      </div>
      <div className="admin-form-actions">
        <button type="button" className="button primary" onClick={onClose}>
          Concluir
        </button>
      </div>
    </Dialog>
  );
}
