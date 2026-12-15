/**
 * Decisão D3 (mapeamento dos chamados do AuvoDesk, RN-27): lê os chamados de uma competência no Auvo, com a
 * credencial já gravada da organização, e imprime **só a estrutura** dos campos: tipos, preenchimento, formato das
 * datas e os valores de campos que são lista curta de opções (prioridade, situação). Nenhum texto livre, nome,
 * e-mail, telefone ou documento é impresso (`auvo.fields.ts`). Somente leitura: `POST /v2/login` e
 * `GET /v2/tickets` (RN-22). Nada é gravado no banco.
 *
 *   pnpm --filter @zartic360/api auvo:ticket-fields -- --period 2026-11 [--pages 3] [--org <uuid>]
 */
import { createSecretVault } from '../infra/crypto/vault.js';
import { createAuvoGateway } from '../modules/integrations/auvo/auvo.gateway.js';
import { createAuvoUnitOfWork } from '../modules/integrations/auvo/auvo.repository.js';
import { AuvoService } from '../modules/integrations/auvo/auvo.service.js';
import { runCli } from './_shared.js';
import { runTicketFields } from './auvo/ticket-fields.js';

await runCli('auvo:ticket-fields', async ({ env, db, log, out }) => {
  const clock = () => new Date();
  const auvo = new AuvoService(
    createAuvoUnitOfWork(db.db),
    createAuvoGateway({ fetch: globalThis.fetch, clock, requestId: () => undefined }),
    createSecretVault(env.INTEGRATION_VAULT_KEY),
    log,
    clock,
    env.AUVO_TIMEZONE,
  );
  await runTicketFields(process.argv.slice(2), { auvo, log, out });
});
