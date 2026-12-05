import { describe, expect, it } from 'vitest';
import { LogMailer } from './mailer.js';

describe('LogMailer', () => {
  it('registra só o destinatário, nunca a URL com o token', async () => {
    const lines: unknown[] = [];
    const mailer = new LogMailer({ info: (obj, msg) => lines.push({ obj, msg }) });
    await mailer.sendInvitation('pessoa@empresa.invalid', 'Pessoa', 'http://app.zartic.invalid/convite#token=segredo-do-convite');

    expect(lines).toEqual([{ obj: { to: 'pessoa@empresa.invalid' }, msg: 'invitation_mail_not_sent' }]);
    expect(JSON.stringify(lines)).not.toContain('segredo-do-convite');
  });
});
