import type { Redis } from 'ioredis';

/**
 * Porta de cache (cache-aside). Valores serializados em JSON; TTL sempre explícito.
 * Falhas do Redis NÃO derrubam a requisição: o cache é otimização, a fonte da verdade é o PostgreSQL.
 */
export interface Cache {
  get<T>(key: string): Promise<T | undefined>;
  /** `retry`: para marcas que invalidam ou revogam. Se o Redis falhar, a gravação é refeita quando ele voltar. */
  set<T>(key: string, value: T, ttlSeconds: number, opts?: { retry?: boolean }): Promise<void>;
  del(...keys: string[]): Promise<void>;
  ping(): Promise<void>;
}

export async function getOrSet<T>(cache: Cache, key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const hit = await cache.get<T>(key);
  if (hit !== undefined) return hit;
  const value = await load();
  if (value !== undefined && value !== null) await cache.set(key, value, ttlSeconds);
  return value;
}

/** Catálogo central de chaves e TTLs — invalidação documentada junto de quem escreve. */
export const CacheKeys = {
  /** Principal do usuário (status, permissões, permission_version). Invalidado ao salvar usuário/permissões. */
  principal: (userId: string) => `principal:v1:${userId}`,
  /** Marca de revogação de sessão (família de refresh). TTL = vida do access token. */
  revokedSession: (familyId: string) => `session-revoked:v1:${familyId}`,
  /**
   * Relatório de um cliente/período. `versions` = resumo da versão do cliente (`reportCustomerVersion`) e da versão
   * dos dados da organização (`reportDataVersion`), lidas ANTES de carregar os dados: quando uma muda, a chave muda.
   * TTL: `reportSummary` com o período em curso; `reportSummaryClosed` (ou até o próximo prazo de ação) com ele encerrado.
   * v3: o `Report` ganhou `customer.address` e `customer.city`; um relatório da v2 não passaria no schema da resposta.
   */
  reportSummary: (orgId: string, customerId: string, start: string, end: string, versions: string) => `report:v3:${orgId}:${customerId}:${start}:${end}:${versions}`,
  /** Versão das revisões e notas de um cliente: trocada ao salvar revisão de atendimento dele ou notas de relatório. */
  reportCustomerVersion: (orgId: string, customerId: string) => `report-customer:v1:${orgId}:${customerId}`,
  /**
   * Agregados da visão geral da organização (sem filtro por escopo; o serviço filtra na resposta).
   * Invalidado no cadastro e na importação de clientes e no fim da sync (sucesso ou falha). Processos só pelo TTL.
   */
  overview: (orgId: string) => `overview:v1:${orgId}`,
  /**
   * Versão dos dados que os relatórios da organização leem: atendimentos, estado das sincronizações e nomes dos
   * clientes. Trocada no início e no fim de cada sync (sucesso ou falha), na ficha técnica e na importação de clientes.
   * Vale para a organização inteira porque o relatório lê o histórico do cliente antes do período, não só as
   * competências dele. TTL maior que o do relatório: quando a versão expira, os relatórios dela já expiraram.
   */
  reportDataVersion: (orgId: string) => `report-data:v1:${orgId}`,
} as const;

export const CacheTtl = {
  principal: 60,
  reportSummary: 10 * 60,
  reportSummaryClosed: 24 * 3600,
  overview: 60,
  reportDataVersion: 48 * 3600,
  reportCustomerVersion: 48 * 3600,
} as const;

type LoggerLike = { warn: (obj: object, msg: string) => void };

/** `raw: null` = invalidação. Sempre um objeto novo: a identidade distingue uma pendência da seguinte. */
type PendingWrite = { raw: string | null; expiresAt: number };
const MAX_PENDING_WRITES = 10_000;

export class RedisCache implements Cache {
  /**
   * Revogações e invalidações que o Redis não recebeu. Enquanto estão aqui, valem para as leituras deste processo; vão
   * ao Redis assim que um comando voltar a dar certo. Sem isto, um logout durante um reinício do Redis se perderia.
   */
  private readonly pending = new Map<string, PendingWrite>();
  private flushing = false;

  constructor(
    private readonly redis: Redis,
    private readonly log: LoggerLike,
    private readonly namespace = 'zartic360:',
    private readonly now: () => number = Date.now,
  ) {}

  async get<T>(key: string): Promise<T | undefined> {
    const waiting = this.pending.get(key);
    if (waiting?.raw === null) return undefined;
    if (waiting && waiting.expiresAt > this.now()) return JSON.parse(waiting.raw) as T;
    try {
      const raw = await this.redis.get(this.namespace + key);
      this.flushPending();
      return raw == null ? undefined : (JSON.parse(raw) as T);
    } catch (err) {
      this.log.warn({ err, key }, 'cache_get_failed');
      return undefined;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds: number, opts: { retry?: boolean } = {}): Promise<void> {
    const raw = JSON.stringify(value);
    const waiting = this.pending.get(key);
    try {
      await this.redis.set(this.namespace + key, raw, 'EX', ttlSeconds);
      // Só a pendência que já existia: uma invalidação feita durante a gravação ainda precisa ir.
      if (waiting && this.pending.get(key) === waiting) this.pending.delete(key);
      this.flushPending();
    } catch (err) {
      if (opts.retry) this.keep(key, { raw, expiresAt: this.now() + ttlSeconds * 1000 });
      this.log.warn({ err, key }, 'cache_set_failed');
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (!keys.length) return;
    try {
      await this.redis.del(...keys.map((k) => this.namespace + k));
      for (const key of keys) this.pending.delete(key);
      this.flushPending();
    } catch (err) {
      for (const key of keys) this.keep(key, { raw: null, expiresAt: 0 });
      this.log.warn({ err, keys }, 'cache_invalidation_failed');
    }
  }

  async ping(): Promise<void> {
    await this.redis.ping();
    this.flushPending();
  }

  private keep(key: string, write: PendingWrite): void {
    this.pending.delete(key);
    this.pending.set(key, write);
    // Teto de memória numa queda longa: sai a mais antiga (o TTL curto do dado limita o efeito).
    if (this.pending.size > MAX_PENDING_WRITES) this.pending.delete(this.pending.keys().next().value!);
  }

  /** Em segundo plano: a requisição que percebeu a volta do Redis não espera. */
  private flushPending(): void {
    if (this.flushing || this.pending.size === 0) return;
    this.flushing = true;
    void (async () => {
      try {
        for (const [key, write] of [...this.pending]) {
          if (this.pending.get(key) !== write) continue;
          const ttlMs = write.expiresAt - this.now();
          if (write.raw === null) await this.redis.del(this.namespace + key);
          else if (ttlMs > 0) await this.redis.set(this.namespace + key, write.raw, 'PX', ttlMs);
          if (this.pending.get(key) === write) this.pending.delete(key);
        }
      } catch (err) {
        this.log.warn({ err, pending: this.pending.size }, 'cache_pending_writes_failed');
      } finally {
        this.flushing = false;
      }
    })();
  }
}

/** Implementação em memória para desenvolvimento sem Redis e para testes. */
export class MemoryCache implements Cache {
  private readonly store = new Map<string, { value: string; expiresAt: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return JSON.parse(entry.value) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value: JSON.stringify(value), expiresAt: this.now() + ttlSeconds * 1000 });
  }

  async del(...keys: string[]): Promise<void> {
    for (const k of keys) this.store.delete(k);
  }

  async ping(): Promise<void> {}
}
