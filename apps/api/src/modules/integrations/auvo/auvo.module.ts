import { createSecretVault } from '../../../infra/crypto/vault.js';
import type { AppModule } from '../../module.js';
import { createAuvoGateway } from './auvo.gateway.js';
import { createAuvoUnitOfWork } from './auvo.repository.js';
import { auvoRoutes } from './auvo.routes.js';
import { AuvoService } from './auvo.service.js';

/** Credenciais e pré-visualização do Auvo (docs/spec/auvo-atendimentos.md). Publica o serviço `auvo` para `operations`. */
export const auvoModule: AppModule = {
  name: 'auvo',
  async register(app, ctx) {
    const gateway = createAuvoGateway({
      fetch: ctx.auvoFetch,
      clock: ctx.clock,
      metrics: { requests: ctx.metrics.auvoRequests, duration: ctx.metrics.auvoDuration },
    });
    const auvo = new AuvoService(createAuvoUnitOfWork(ctx.db), gateway, createSecretVault(ctx.env.INTEGRATION_VAULT_KEY), ctx.log, ctx.clock, ctx.env.AUVO_TIMEZONE);
    ctx.provide('auvo', auvo);
    await app.register(auvoRoutes, { prefix: '/api/integrations/auvo', auvo });
  },
};
