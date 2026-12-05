import { describe, expect, it } from 'vitest';
import { LogMailer, maskEmail } from './mailer.js';

describe('LogMailer', () => {
  it('registra só o destinatário mascarado, nunca o e-mail completo nem a URL com o token', async () => {
    const lines: unknown[] = [];
    const mailer = new LogMailer({ info: (obj, msg) => lines.push({ obj, msg }) });
    await mailer.sendInvitation('pessoa@empresa.invalid', 'Pessoa', 'http://app.zartic.invalid/convite#token=segredo-do-convite');

    expect(lines).toEqual([{ obj: { to: 'p***@empresa.invalid' }, msg: 'invitation_mail_not_sent' }]);
    const dump = JSON.stringify(lines);
    expect(dump).not.toContain('segredo-do-convite');
    expect(dump).not.toContain('pessoa@');
    expect(dump).not.toContain('Pessoa');
  });
});

describe('maskEmail', () => {
  it('mantém a primeira letra e o domínio', () => {
    expect(maskEmail('ana.souza@empresa.com.br')).toBe('a***@empresa.com.br');
    expect(maskEmail('a@empresa.invalid')).toBe('a***@empresa.invalid');
    // O domínio é o que vem depois do último @.
    expect(maskEmail('"x@y"@empresa.invalid')).toBe('"***@empresa.invalid');
  });

  it('entrada sem formato de e-mail vira *** (não vaza o valor)', () => {
    for (const v of ['', 'sem-arroba', '@empresa.invalid', 'pessoa@']) expect(maskEmail(v)).toBe('***');
  });
});
