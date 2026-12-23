import { z } from 'zod';
import type { SecretVault } from '../../../infra/crypto/vault.js';
import { Errors } from '../../../shared/errors.js';
import type { UserPrincipal } from '../../access/principal.js';
import { AuvoError, type AuvoCredentials } from './auvo.client.js';
import { normalizeAuvoCustomer } from './auvo.customers.js';
import type { AuvoGateway } from './auvo.gateway.js';
import { kindOf, linkedTicketId, normalizeOperation, technicalDetail, type NormalizedOperation, type OperationResource, type TechnicalDetail } from './auvo.operations.js';
import type { AuvoUnitOfWork } from './auvo.repository.js';
import type { AuvoCredentialsInput, AuvoCustomersPreviewDto, AuvoStatusDto } from './auvo.schemas.js';

/** Provedor em `connection_secrets` e no AAD do cofre (RN-28: AAD = organização + provedor). */
export const AUVO_PROVIDER = 'auvo';

export const NOT_CONFIGURED_MESSAGE = 'Configure a API Key e o API Token para conectar o Auvo.';
export const VAULT_UNAVAILABLE_MESSAGE = 'A configuração segura da conexão está indisponível.';
export const DUPLICATE_IDS_MESSAGE = 'A consulta retornou IDs repetidos. Nenhum cadastro foi salvo.';

const sealedCredentialsSchema = z.object({ apiKey: z.string().min(1), apiToken: z.string().min(1) });

type ErrorLogger = { error: (obj: object, msg: string) => void };

/** Ficha de uma OS lida no Auvo, com os IDs que permitem conferir se ela corresponde ao atendimento. */
export interface AuvoTaskDetail {
  taskId: string | null;
  customerSourceId: string | null;
  ticketId: string | null;
  detail: TechnicalDetail;
}

const idText = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, 80) || null : null);

/** RF-23 e RF-30: credenciais do Auvo e pré-visualização de clientes. Nada é escrito no Auvo (RN-22). */
export class AuvoService {
  constructor(
    private readonly uow: AuvoUnitOfWork,
    private readonly gateway: AuvoGateway,
    private readonly vault: SecretVault,
    private readonly log: ErrorLogger,
    private readonly clock: () => Date,
    /** Fuso das datas sem fuso do Auvo (`AUVO_TIMEZONE`). */
    private readonly timeZone: string,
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
      // Sem valores (auditoria em docs/spec/auvo-atendimentos.md): só o fato, o momento do teste e se substituiu uma credencial anterior.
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

  /**
   * RF-31: tarefas finalizadas ou chamados da competência, normalizados (somente leitura no Auvo).
   * Usado pelo `SyncService`; a organização vem do principal ou do job, nunca do cliente.
   */
  async fetchOperations(organizationId: string, resource: OperationResource, period: string): Promise<NormalizedOperation[]> {
    const credentials = await this.credentialsOf(organizationId);
    const raw = await this.gateway.listOperations(organizationId, credentials, resource, period);
    const opts = { timeZone: this.timeZone, now: this.clock() };
    const rows = raw.map((item) => normalizeOperation(kindOf(resource), item, opts));
    if (new Set(rows.map((r) => r.sourceId)).size !== rows.length) {
      throw new AuvoError(`O Auvo retornou IDs repetidos em ${resource}.`, { resource, upstreamStatus: null });
    }
    return rows;
  }

  /** RF-33: ficha técnica de uma OS (`GET /v2/tasks/{id}`). */
  async fetchTaskDetail(organizationId: string, taskId: string): Promise<AuvoTaskDetail> {
    const credentials = await this.credentialsOf(organizationId);
    const raw = await this.gateway.getTask(organizationId, credentials, taskId);
    return {
      taskId: idText(raw.taskID),
      customerSourceId: idText(raw.customerId),
      ticketId: linkedTicketId(raw.ticketId),
      detail: technicalDetail(raw, { timeZone: this.timeZone, now: this.clock() }),
    };
  }

  /**
   * D3 (mapeamento do AuvoDesk, RN-27): chamados crus da competência, até `maxPages` páginas, para o comando
   * `auvo:ticket-fields`, que imprime a estrutura deles (`auvo.fields.ts`). Somente leitura no Auvo (RN-22).
   */
  async sampleTickets(organizationId: string, period: string, maxPages: number): Promise<unknown[]> {
    const credentials = await this.credentialsOf(organizationId);
    return this.gateway.sampleTickets(organizationId, credentials, period, maxPages);
  }

  /** Organizações com a credencial do Auvo gravada (comandos de operação). */
  configuredOrganizations(): Promise<string[]> {
    return this.uow.repo.organizationsWith(AUVO_PROVIDER);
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
