import { z } from 'zod';
import type { SecretVault } from '../../../infra/crypto/vault.js';
import { Errors } from '../../../shared/errors.js';
import type { UserPrincipal } from '../../access/principal.js';
import { AuvoError, type AuvoCredentials } from './auvo.client.js';
import { normalizeAuvoCustomer } from './auvo.customers.js';
import type { AuvoGateway } from './auvo.gateway.js';
import type { AuvoUnitOfWork } from './auvo.repository.js';
import type { AuvoCredentialsInput, AuvoCustomersPreviewDto, AuvoStatusDto } from './auvo.schemas.js';

/** Provedor em `connection_secrets` e no AAD do cofre (RN-28: AAD = organização + provedor). */
export const AUVO_PROVIDER = 'auvo';

export const NOT_CONFIGURED_MESSAGE = 'Configure a API Key e o API Token para conectar o Auvo.';
export const VAULT_UNAVAILABLE_MESSAGE = 'A configuração segura da conexão está indisponível.';
export const DUPLICATE_IDS_MESSAGE = 'A consulta retornou IDs repetidos. Nenhum cadastro foi salvo.';

const sealedCredentialsSchema = z.object({ apiKey: z.string().min(1), apiToken: z.string().min(1) });

type ErrorLogger = { error: (obj: object, msg: string) => void };

/** RF-23 e RF-30: credenciais do Auvo e pré-visualização de clientes. Nada é escrito no Auvo (RN-22). */
export class AuvoService {
  constructor(
    private readonly uow: AuvoUnitOfWork,
    private readonly gateway: AuvoGateway,
    private readonly vault: SecretVault,
    private readonly log: ErrorLogger,
    private readonly clock: () => Date,
  ) {}

  async status(principal: UserPrincipal): Promise<AuvoStatusDto> {
    const secret = await this.uow.repo.find(principal.organizationId, AUVO_PROVIDER);
    return { configured: secret !== null, testedAt: secret?.testedAt?.toISOString() ?? null };
  }

  /** RF-30: testa login + uma página de clientes ANTES de gravar; só grava credencial que funcionou. */
  async configureCredentials(principal: UserPrincipal, input: AuvoCredentialsInput): Promise<AuvoStatusDto> {
    const organizationId = principal.organizationId;
    const credentials: AuvoCredentials = { apiKey: input.apiKey, apiToken: input.apiToken };
    await this.gateway.verifyCredentials(credentials);

    const testedAt = this.clock();
    const sealed = await this.vault.seal(organizationId, AUVO_PROVIDER, credentials);
    await this.uow.run(async ({ repo, audit }) => {
      const { replaced } = await repo.upsert(organizationId, AUVO_PROVIDER, sealed, testedAt);
      // Sem valores (SPEC §6): só o fato, o momento do teste e se substituiu uma credencial anterior.
      await audit(principal, {
        action: 'auvo.credentials_configured',
        entityType: 'integration',
        entityId: AUVO_PROVIDER,
        organizationId,
        after: { testedAt, replaced },
      });
    });
    // O JWT guardado pertence à credencial anterior.
    this.gateway.forget(organizationId);
    return { configured: true, testedAt: testedAt.toISOString() };
  }

  /** RF-23: clientes do Auvo no formato de importação do B03. Somente leitura: nada é gravado aqui nem no Auvo. */
  async previewCustomers(principal: UserPrincipal): Promise<AuvoCustomersPreviewDto> {
    const credentials = await this.credentialsOf(principal.organizationId);
    const customers = (await this.gateway.listCustomers(principal.organizationId, credentials)).map(normalizeAuvoCustomer);
    if (new Set(customers.map((c) => c.sourceId)).size !== customers.length) {
      throw new AuvoError(DUPLICATE_IDS_MESSAGE, { resource: 'customers', upstreamStatus: null });
    }
    return { customers, count: customers.length };
  }

  private async credentialsOf(organizationId: string): Promise<AuvoCredentials> {
    const secret = await this.uow.repo.find(organizationId, AUVO_PROVIDER);
    if (!secret) throw Errors.unprocessable(NOT_CONFIGURED_MESSAGE);
    try {
      return sealedCredentialsSchema.parse(await this.vault.unseal(organizationId, AUVO_PROVIDER, secret.sealed));
    } catch (err) {
      // Chave do cofre trocada ou registro adulterado. Só o tipo do erro vai para o log: nunca o conteúdo.
      this.log.error({ organizationId, errorType: err instanceof Error ? err.name : typeof err }, 'auvo_credentials_unseal_failed');
      throw Errors.unavailable(VAULT_UNAVAILABLE_MESSAGE);
    }
  }
}
