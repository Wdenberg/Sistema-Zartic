import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/**
 * Chamadas de Integrações (`docs/spec/auvo-atendimentos.md`, RF-30 a RF-32) e as chaves de consulta do módulo
 * (ADR-013 §2.4 e §2.5). Os componentes usam só o que sai daqui. A integração é somente leitura no Auvo (RN-22).
 */

export type AuvoStatus = components['schemas']['AuvoIntegrationStatus'];
export type AuvoCredentials = components['schemas']['AuvoCredentialsRequest'];
export type SyncState = components['schemas']['SyncState'];
export type SyncResource = components['schemas']['AuvoSyncRequest']['resource'];

/**
 * Chaves `[módulo, recurso, parâmetros]`. A credencial salva invalida `auvo`; a sincronização invalida o estado
 * (`sync-state`) e as listas de Atendimentos.
 */
export const integrationsKeys = {
  all: ['integrations'] as const,
  auvo: ['integrations', 'auvo'] as const,
  syncState: ['integrations', 'sync-state'] as const,
};

/** `GET /api/integrations/auvo`: se há credencial e quando ela passou no teste. Nunca as credenciais (RN-28). */
export function getAuvoStatus(): Promise<AuvoStatus> {
  return unwrap(api.GET('/api/integrations/auvo'));
}

export const auvoStatusQuery = () => queryOptions({ queryKey: integrationsKeys.auvo, queryFn: getAuvoStatus });

/**
 * `PUT /api/integrations/auvo/credentials` (RF-30): a API testa o login e uma página de clientes no Auvo antes de
 * gravar. Falhou o teste → `502`, e nada é gravado.
 */
export function saveAuvoCredentials(credentials: AuvoCredentials): Promise<AuvoStatus> {
  return unwrap(api.PUT('/api/integrations/auvo/credentials', { body: credentials }));
}

/**
 * `POST /api/integrations/auvo/sync` (RF-31): um recurso e uma competência por chamada, síncrono. A resposta é o
 * estado final; a falha volta como erro (`502` do Auvo com `details.upstreamStatus`, `422` sem credencial, `409` com
 * outra execução em andamento), e o estado `failed` fica gravado.
 */
export function syncAuvo(resource: SyncResource, period: string): Promise<SyncState> {
  return unwrap(api.POST('/api/integrations/auvo/sync', { body: { resource, period } }));
}

/**
 * `GET /api/integrations/auvo/sync-state` (RF-32): um item por recurso e competência, da mais recente para a mais
 * antiga. Sem paginação: são dois itens por mês sincronizado. Lido por quem vê Integrações ou Atendimentos.
 */
export function listSyncStates(): Promise<SyncState[]> {
  return unwrap(api.GET('/api/integrations/auvo/sync-state')).then((list) => list.items);
}

export const syncStatesQuery = () => queryOptions({ queryKey: integrationsKeys.syncState, queryFn: listSyncStates });
