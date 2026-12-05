/**
 * Cria uma conta de serviço e imprime a chave UMA ÚNICA VEZ (só o SHA-256 do segredo é guardado).
 * Usa o mesmo caso de uso de `POST /api/admin/service-accounts` (geração de chave, validação e auditoria).
 *
 *   pnpm --filter @zartic360/api service-account:create -- --org-id <uuid> --name "Importador" --scopes recruitment:import [--expires-in-days 90]
 */
import { createServiceAccountsUnitOfWork } from '../modules/service-accounts/service-accounts.repository.js';
import { ServiceAccountsService } from '../modules/service-accounts/service-accounts.service.js';
import { Errors } from '../shared/errors.js';
import { parseCliArgs, runCli } from './_shared.js';

const USAGE = 'Uso: service-account:create -- --org-id <uuid> --name "<nome>" --scopes a:view,b:edit [--expires-in-days N]';

await runCli('service-account:create', async ({ db, out }) => {
  const values = parseCliArgs(
    { 'org-id': { type: 'string' }, name: { type: 'string' }, scopes: { type: 'string' }, 'expires-in-days': { type: 'string' } },
    USAGE,
  );
  if (!values['org-id'] || !values.name || !values.scopes) throw Errors.validation(USAGE);
  const days = values['expires-in-days'];
  if (days !== undefined && !/^\d+$/.test(days)) throw Errors.validation('--expires-in-days precisa ser um número inteiro de dias.');

  const service = new ServiceAccountsService(createServiceAccountsUnitOfWork(db.db));
  const result = await service.createForOrganization(
    {
      organizationId: values['org-id'],
      name: values.name,
      scopes: values.scopes.split(',').map((s) => s.trim()).filter(Boolean),
      ...(days !== undefined ? { expiresInDays: Number(days) } : {}),
    },
    { kind: 'system', name: 'cli:service-account:create' },
  );

  out(`Conta de serviço criada: ${result.serviceAccount.id}`);
  out(`Expira em: ${result.serviceAccount.expiresAt ?? 'não expira'}`);
  out('');
  out('Chave (exibida UMA ÚNICA VEZ; guarde num cofre de segredos):');
  out(result.key);
});
