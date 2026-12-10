/**
 * Reemite o link de acesso de um usuário (RF-15, ADR-016) e o imprime. Serve para:
 *  - convidado cujo link venceu ou se perdeu (inclusive o proprietário, que o menu não alcança);
 *  - usuário ativo que esqueceu a senha: o link define uma senha nova e encerra todas as sessões.
 * Os links pendentes do usuário são revogados. Nenhuma senha passa pela linha de comando.
 *
 *   pnpm --filter @zartic360/api user:reinvite -- --email fulano@empresa.com.br
 */
import { createBootstrapUnitOfWork } from '../modules/bootstrap/bootstrap.repository.js';
import { BootstrapService } from '../modules/bootstrap/bootstrap.service.js';
import { Errors } from '../shared/errors.js';
import { parseCliArgs, runCli } from './_shared.js';

const USAGE = 'Uso: user:reinvite -- --email <e-mail>';

await runCli('user:reinvite', async ({ env, db, out }) => {
  const values = parseCliArgs({ email: { type: 'string' } }, USAGE);
  if (!values.email) throw Errors.validation(USAGE);

  const service = new BootstrapService(createBootstrapUnitOfWork(db.db), {
    publicAppUrl: env.PUBLIC_APP_URL,
    inviteTtlSeconds: env.INVITE_TTL_SECONDS,
  });
  const result = await service.reissueAccess({ email: values.email }, { kind: 'system', name: 'cli:user:reinvite' });

  out(`Usuário: ${result.userId} (${result.role === 'owner' ? 'proprietário' : 'membro'}, ${result.status === 'active' ? 'ativo' : 'convidado'})`);
  if (result.revokedInvitations > 0) out(`Links anteriores revogados: ${result.revokedInvitations}`);
  if (result.status === 'active') {
    out('Ao usar o link, a pessoa define uma senha nova e todas as sessões abertas são encerradas.');
    out('A senha atual continua valendo até o link ser usado.');
  }
  out('');
  out('Link de acesso (uso único; envie por canal seguro):');
  out(result.invitationUrl);
  out(`Válido até: ${result.expiresAt.toISOString()}`);
});
