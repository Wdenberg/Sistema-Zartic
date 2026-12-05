/**
 * Porta de envio de e-mail. Na v1 não há SMTP: o link de convite volta na resposta para o
 * administrador enviar manualmente, e o `LogMailer` só registra que haveria um envio.
 */
export interface Mailer {
  sendInvitation(to: string, name: string, url: string): Promise<void>;
}

type LoggerLike = { info: (obj: object, msg: string) => void };

/**
 * Mascara o e-mail para log (dado pessoal, SPEC RNF-11/RNF-14): mantém a 1ª letra e o domínio.
 * `ana.souza@empresa.com.br` → `a***@empresa.com.br`. Sem `@` válido → `***`.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return '***';
  return `${email[0]}***@${email.slice(at + 1)}`;
}

/** Registra apenas o destinatário mascarado. NUNCA a URL: ela carrega o token do convite. */
export class LogMailer implements Mailer {
  constructor(private readonly log: LoggerLike) {}

  async sendInvitation(to: string, _name: string, _url: string): Promise<void> {
    this.log.info({ to: maskEmail(to) }, 'invitation_mail_not_sent');
  }
}
