/**
 * Cria a organização e o proprietário (status `invited`) e imprime o link de convite.
 * Nenhuma senha passa pela linha de comando: o proprietário define a senha ao aceitar o convite.
 *
 *   pnpm --filter @zartic360/api owner:create -- --org "Zartic" --name "Fulano" --email fulano@empresa.com.br
 */
import { createBootstrapUnitOfWork } from '../modules/bootstrap/bootstrap.repository.js';
import { BootstrapService } from '../modules/bootstrap/bootstrap.service.js';
import { Errors } from '../shared/errors.js';
import { parseCliArgs, runCli } from './_shared.js';

const USAGE = 'Uso: owner:create -- --org "<organização>" --name "<nome>" --email <e-mail>';

await runCli('owner:create', async ({ env, db, out }) => {
  const values = parseCliArgs({ org: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' } }, USAGE);
  if (!values.org || !values.name || !values.email) throw Errors.validation(USAGE);

  const service = new BootstrapService(createBootstrapUnitOfWork(db.db), {
    publicAppUrl: env.PUBLIC_APP_URL,
    inviteTtlSeconds: env.INVITE_TTL_SECONDS,
  });
  const result = await service.createOwner(
    { organizationName: values.org, name: values.name, email: values.email },
    { kind: 'system', name: 'cli:owner:create' },
  );

  out(`Organização criada: ${result.organizationId}`);
  out(`Proprietário convidado: ${result.userId}`);
  out('');
  out('Link de convite (uso único; envie por canal seguro):');
  out(result.invitationUrl);
  out(`Válido até: ${result.expiresAt.toISOString()}`);
});
