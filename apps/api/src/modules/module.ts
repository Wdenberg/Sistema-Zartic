import type { FastifyBaseLogger, FastifyInstance, RawReplyDefaultExpression, RawRequestDefaultExpression, RawServerDefault } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Env } from '../config/env.js';
import type { Cache } from '../infra/cache/cache.js';
import type { Database } from '../infra/db/client.js';
import type { CookieNames } from '../infra/http/cookies.js';
import type { CsrfService } from '../infra/http/csrf.js';
import type { Mailer } from '../infra/mail/mailer.js';
import type { Metrics } from '../infra/observability/metrics.js';
import type { ObjectStorage } from '../infra/storage/object-storage.js';
import type { AuthService } from './auth/auth.service.js';
import type { AuvoService } from './integrations/auvo/auvo.service.js';

/** A instância do Fastify que os módulos recebem, já com o provedor de tipos do Zod. */
export type ModuleApp = FastifyInstance<RawServerDefault, RawRequestDefaultExpression, RawReplyDefaultExpression, FastifyBaseLogger, ZodTypeProvider>;

/**
 * Serviços que um módulo publica para outros (ADR-017). Cada chave tem um único dono, que a publica com
 * `ctx.provide()`; quem usa lê com `ctx.service()`. Nunca por import do `*.module.ts` do outro módulo.
 */
export interface ModuleServices {
  /** Publicado por `integrations/auvo`; usado por `operations` (sincronização e ficha técnica). */
  auvo: AuvoService;
}

/** O que o núcleo (`app.ts`) monta e entrega a todos os módulos. */
export interface ModuleBase {
  env: Env;
  db: Database;
  /** Com métricas (`cache_operations_total`). */
  cache: Cache;
  /** Com métricas (`storage_operation_duration_seconds`). */
  storage: ObjectStorage;
  clock: () => Date;
  log: FastifyBaseLogger;
  metrics: Metrics;
  mailer: Mailer;
  auvoFetch: typeof fetch;
  /** Do núcleo porque o guard depende dele; o módulo `auth` só registra as rotas. */
  auth: AuthService;
  csrf: CsrfService;
  cookies: CookieNames;
  secureCookies: boolean;
}

export interface ModuleContext extends ModuleBase {
  provide<K extends keyof ModuleServices>(name: K, service: ModuleServices[K]): void;
  service<K extends keyof ModuleServices>(name: K): ModuleServices[K];
}

/** Um módulo HTTP da API: monta repository e service com o que vem no `ctx` e registra as próprias rotas. */
export interface AppModule {
  /** Nome curto, em inglês, igual ao diretório (`customers`; `integrations/auvo` → `auvo`). */
  readonly name: string;
  register(app: ModuleApp, ctx: ModuleContext): Promise<void>;
}

/**
 * Registra os módulos na ordem da lista. Falha no boot (a API não sobe) se um nome se repetir, se um serviço for
 * publicado duas vezes ou se um módulo pedir um serviço que nenhum módulo anterior publicou.
 */
export async function registerModules(app: ModuleApp, base: ModuleBase, modules: readonly AppModule[]): Promise<void> {
  const services = new Map<keyof ModuleServices, ModuleServices[keyof ModuleServices]>();
  let current = '';
  const ctx: ModuleContext = {
    ...base,
    provide(name, service) {
      if (services.has(name)) throw new Error(`O serviço "${name}" já foi publicado; o módulo ${current} não pode publicá-lo de novo.`);
      services.set(name, service);
    },
    service<K extends keyof ModuleServices>(name: K): ModuleServices[K] {
      const found = services.get(name);
      if (!found) {
        throw new Error(`O módulo ${current} usa o serviço "${name}", que ainda não foi publicado. Quem o publica precisa vir antes em src/modules/index.ts.`);
      }
      return found as ModuleServices[K];
    },
  };
  const seen = new Set<string>();
  for (const mod of modules) {
    if (seen.has(mod.name)) throw new Error(`O módulo ${mod.name} aparece duas vezes em src/modules/index.ts.`);
    seen.add(mod.name);
    current = mod.name;
    await mod.register(app, ctx);
  }
}
