/**
 * Porta de envio de e-mail. Na v1 não há SMTP: o link de convite volta na resposta para o
 * administrador enviar manualmente, e o `LogMailer` só registra que haveria um envio.
 */
export interface Mailer {
  sendInvitation(to: string, name: string, url: string): Promise<void>;
}

type LoggerLike = { info: (obj: object, msg: string) => void };

/** Registra apenas o destinatário. NUNCA a URL: ela carrega o token do convite. */
export class LogMailer implements Mailer {
  constructor(private readonly log: LoggerLike) {}

  async sendInvitation(to: string, _name: string, _url: string): Promise<void> {
    this.log.info({ to }, 'invitation_mail_not_sent');
  }
}
