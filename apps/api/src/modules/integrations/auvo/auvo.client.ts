/**
 * Cliente HTTP do Auvo, portado de `lib/auvo.ts` (versão Sites) preservando o comportamento (RN-22, RN-23):
 *  - somente leitura: `POST /v2/login` é a única chamada não-GET; os demais caminhos passam por uma allowlist;
 *  - JWT renovado 2 min antes de expirar, com uma única renovação simultânea por organização;
 *  - em 401, renova e repete UMA vez;
 *  - paginação com detecção de página repetida e limite de páginas.
 * Mudanças: `fetch`, relógio e métricas injetados, timeout por `AbortSignal.timeout`, `X-Request-Id` propagado,
 * e todo erro vindo do Auvo é `AuvoError` (502 `UPSTREAM_ERROR` com `details: { resource, upstreamStatus }`).
 * As credenciais só vão no corpo do login: nunca em URL, log, métrica ou mensagem de erro.
 */
import { createHash } from 'node:crypto';
import type { Counter, Histogram } from 'prom-client';
import { getRequestContext } from '../../../infra/observability/request-context.js';
import { AppError, Errors } from '../../../shared/errors.js';

export const AUVO_BASE_URL = 'https://api.auvo.com.br/v2';
const AUVO_ORIGIN = new URL(AUVO_BASE_URL).origin;
/** RN-22: únicos caminhos de leitura permitidos. */
const ALLOWED_PATH = /^\/v2\/(customers|tickets|tasks|tasks\/\d+)$/;
/** RN-23: renova o JWT quando faltam 2 min para expirar. */
const RENEW_BEFORE_MS = 120_000;
/** Validade assumida quando o login não informa a expiração (comportamento da versão Sites). */
const DEFAULT_TOKEN_LIFETIME_MS = 30 * 60_000;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_PAGES = 40;

export type AuvoResource = 'customers' | 'tickets' | 'tasks';
/** Rótulo de métrica e de diagnóstico: conjunto fechado, para não explodir a cardinalidade. */
export type AuvoResourceLabel = 'login' | AuvoResource | 'task';

export interface AuvoCredentials {
  apiKey: string;
  apiToken: string;
}

export interface AuvoDiagnostic {
  resource: AuvoResourceLabel;
  /** HTTP devolvido pelo Auvo; `null` quando não houve resposta (timeout, rede) ou o problema está no conteúdo. */
  upstreamStatus: number | null;
  page?: number;
}

/** Falha vinda do Auvo. A mensagem é para o usuário (PT-BR); a página fica só no log (`diagnostic`). */
export class AuvoError extends AppError {
  readonly diagnostic: AuvoDiagnostic;
  constructor(message: string, diagnostic: AuvoDiagnostic) {
    super('UPSTREAM_ERROR', 502, message, { resource: diagnostic.resource, upstreamStatus: diagnostic.upstreamStatus });
    this.name = 'AuvoError';
    this.diagnostic = diagnostic;
  }
}

/** Erro de programação: caminho fora da allowlist. A chamada é recusada antes de qualquer acesso à rede. */
export class AuvoPathNotAllowedError extends Error {
  constructor(url: URL) {
    super(`Recurso Auvo não permitido: ${url.origin}${url.pathname}`);
    this.name = 'AuvoPathNotAllowedError';
  }
}

export interface AuvoMetrics {
  requests: Counter<'resource' | 'status'>;
  duration: Histogram<'resource'>;
}

interface Session {
  access: string;
  /** Epoch em ms. */
  expiration: number;
}

interface TokenEntry extends Session {
  /** SHA-256 das credenciais: trocar a credencial invalida o JWT guardado. */
  digest: string;
  renewing?: Promise<Session>;
}

/** Cache de JWT em memória do processo, com chave por organização (ADR-009: segredo não vai para o Redis). */
export type AuvoTokenCache = Map<string, TokenEntry>;
export const createAuvoTokenCache = (): AuvoTokenCache => new Map();
const MAX_CACHE_ENTRIES = 64;

export interface AuvoClientOptions {
  fetch: typeof fetch;
  clock: () => Date;
  tokenCache: AuvoTokenCache;
  metrics?: AuvoMetrics;
  timeoutMs?: number;
  maxPages?: number;
  /** Correlation id da requisição atual (ADR-008). Padrão: contexto assíncrono da requisição. */
  requestId?: () => string | undefined;
}

export interface AuvoPagesOptions {
  /** Competência `YYYY-MM` (tarefas e chamados). */
  month?: string;
  pageSize?: number;
  maxPages?: number;
  /** Amostra: no limite de páginas, devolve o que leu em vez de recusar a carga incompleta. */
  sample?: boolean;
  /** Chamados com interações, mudanças de situação e campos personalizados (só a amostra da D3; a sync não pede). */
  ticketDetails?: boolean;
}

const LABELS: Record<AuvoResource, string> = { customers: 'clientes', tickets: 'chamados', tasks: 'visitas / tarefas' };

function resourceOf(url: URL): AuvoResourceLabel {
  const [, , name, id] = url.pathname.split('/');
  if (name === 'tasks' && id) return 'task';
  return name === 'customers' || name === 'tickets' || name === 'tasks' ? name : 'customers';
}

function readPage(url: URL): number | undefined {
  const page = Number(url.searchParams.get('page'));
  return Number.isInteger(page) && page > 0 ? page : undefined;
}

/**
 * Filtro por competência da versão Sites: chamados por data e hora; tarefas finalizadas (`status: 4`) por data.
 * `ticketDetails` pede também as interações, as mudanças de situação e os campos personalizados dos chamados.
 */
export function operationFilter(month: string, resource: 'tickets' | 'tasks', opts: { ticketDetails?: boolean } = {}) {
  const match = /^(20\d{2})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw Errors.validation('Selecione uma competência válida.');
  const lastDay = new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate();
  const start = `${month}-01`;
  const end = `${month}-${String(lastDay).padStart(2, '0')}`;
  return resource === 'tickets'
    ? {
        startDate: `${start}T00:00:00`,
        endDate: `${end}T23:59:59`,
        searchTasks: true,
        searchInteractions: opts.ticketDetails === true,
        searchModifications: false,
        searchCustomFields: opts.ticketDetails === true,
        searchStatusChanges: opts.ticketDetails === true,
      }
    : { startDate: start, endDate: end, status: 4 };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export class AuvoClient {
  private readonly digest: string;
  private readonly timeoutMs: number;
  private readonly maxPages: number;
  private readonly requestId: () => string | undefined;

  /** `cacheKey` é a organização: o JWT é reaproveitado entre requisições da mesma organização. */
  constructor(
    private readonly cacheKey: string,
    private readonly credentials: AuvoCredentials,
    private readonly opts: AuvoClientOptions,
  ) {
    this.digest = createHash('sha256').update(`${credentials.apiKey}\0${credentials.apiToken}`).digest('hex');
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxPages = opts.maxPages ?? DEFAULT_MAX_PAGES;
    this.requestId = opts.requestId ?? (() => getRequestContext()?.requestId);
  }

  /** GET autenticado num caminho da allowlist. Em 401, renova o JWT e repete uma única vez. */
  async get(url: URL): Promise<Response> {
    if (url.origin !== AUVO_ORIGIN || !ALLOWED_PATH.test(url.pathname)) throw new AuvoPathNotAllowedError(url);
    const resource = resourceOf(url);
    const send = (access: string) => this.send(resource, url, { method: 'GET', headers: { Authorization: `Bearer ${access}` } }, readPage(url));

    let response = await send(await this.authorize());
    if (response.status === 401) {
      await discard(response);
      response = await send(await this.authorize(true));
    }
    if (response.status === 401) {
      await discard(response);
      throw new AuvoError('O Auvo recusou a consulta mesmo após renovar o token (HTTP 401). Confira as credenciais.', {
        resource,
        upstreamStatus: 401,
        page: readPage(url),
      });
    }
    return response;
  }

  /**
   * Percorre as páginas de um recurso. Para na última página, em 204 ou numa página menor que `pageSize`.
   * Passar do limite de páginas é erro (carga incompleta), exceto numa amostra (`sample`).
   */
  async pages(resource: AuvoResource, options: AuvoPagesOptions = {}): Promise<unknown[]> {
    const all: unknown[] = [];
    const seen = new Set<string>();
    const pageSize = options.pageSize ?? (resource === 'tickets' ? 10 : 100);
    const maxPages = options.maxPages ?? this.maxPages;

    for (let page = 1; page <= maxPages; page++) {
      const url = new URL(`${AUVO_BASE_URL}/${resource}`);
      url.searchParams.set('page', String(page));
      url.searchParams.set('pageSize', String(pageSize));
      url.searchParams.set('order', 'asc');
      if (options.month && resource !== 'customers') {
        url.searchParams.set('paramFilter', JSON.stringify(operationFilter(options.month, resource, { ticketDetails: options.ticketDetails })));
      } else if (resource === 'tasks') url.searchParams.set('paramFilter', JSON.stringify({ status: 4 }));
      else if (resource === 'tickets') url.searchParams.set('paramFilter', '{}');

      const response = await this.get(url);
      const diagnostic: AuvoDiagnostic = { resource, upstreamStatus: response.status, page };
      if (!response.ok) {
        await discard(response);
        const label = LABELS[resource];
        throw new AuvoError(
          response.status === 403 || response.status === 429
            ? `O Auvo limitou ou recusou a consulta de ${label} (HTTP ${response.status}). Aguarde antes de repetir.`
            : `O Auvo recusou a consulta de ${label} (HTTP ${response.status}).`,
          diagnostic,
        );
      }
      if (response.status === 204) return all;

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new AuvoError(`A resposta de ${LABELS[resource]} do Auvo não é um JSON válido.`, diagnostic);
      }
      const result = isRecord(body) && isRecord(body.result) ? body.result : null;
      const list = result?.entityList;
      if (!result || !Array.isArray(list)) throw new AuvoError(`Formato de resposta Auvo não reconhecido para ${LABELS[resource]}.`, diagnostic);

      const signature = JSON.stringify(list);
      if (list.length && seen.has(signature)) {
        throw new AuvoError('A paginação Auvo repetiu uma página. Importação interrompida para evitar duplicidades.', diagnostic);
      }
      seen.add(signature);
      all.push(...(list as unknown[]));

      const meta = isRecord(result.pageInformation) ? result.pageInformation : isRecord(result.pagedSearchReturnData) ? result.pagedSearchReturnData : null;
      const totalPages = totalPagesOf(meta);
      if (totalPages !== null) {
        if (page >= totalPages) return all;
        if (!list.length) throw new AuvoError('A consulta terminou antes do total informado pelo Auvo.', diagnostic);
      } else if (list.length < pageSize) {
        return all;
      }
    }
    if (options.sample) return all;
    throw new AuvoError('O volume excede o limite desta primeira carga. É necessário dividir a importação por período.', {
      resource,
      upstreamStatus: null,
      page: maxPages,
    });
  }

  // ─────────────────────────── internos ────────────────────────────

  /** JWT válido da organização. Uma só renovação por vez: chamadas simultâneas esperam a mesma. */
  private async authorize(force = false): Promise<string> {
    const now = this.opts.clock().getTime();
    const cache = this.opts.tokenCache;
    let entry = cache.get(this.cacheKey);
    if (entry && entry.digest !== this.digest) entry = undefined;
    if (!force && entry && !entry.renewing && entry.expiration - now > RENEW_BEFORE_MS) return entry.access;
    if (entry?.renewing) return (await entry.renewing).access;

    if (cache.size > MAX_CACHE_ENTRIES) {
      for (const [key, value] of cache) if (!value.renewing && value.expiration < now) cache.delete(key);
    }
    const renewing = this.login();
    cache.set(this.cacheKey, { digest: this.digest, access: entry?.access ?? '', expiration: 0, renewing });
    try {
      const next = await renewing;
      cache.set(this.cacheKey, { digest: this.digest, ...next });
      return next.access;
    } catch (error) {
      cache.delete(this.cacheKey);
      throw error;
    }
  }

  private async login(): Promise<Session> {
    const response = await this.send('login', new URL(`${AUVO_BASE_URL}/login`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: this.credentials.apiKey, apiToken: this.credentials.apiToken }),
    });
    const diagnostic: AuvoDiagnostic = { resource: 'login', upstreamStatus: response.status };
    if (!response.ok) await discard(response);
    if (response.status === 404 || response.status === 400) {
      throw new AuvoError('O Auvo não reconheceu as credenciais. Confira a API Key e o API Token em Menu > Integração.', diagnostic);
    }
    if (response.status === 403 || response.status === 429) {
      throw new AuvoError('O Auvo limitou as consultas. Aguarde cerca de 60 segundos antes de tentar novamente.', diagnostic);
    }
    if (!response.ok) throw new AuvoError('O Auvo não autorizou a conexão. Verifique a liberação e as credenciais da API.', diagnostic);

    const body: unknown = await response.json().catch(() => null);
    const result = isRecord(body) && isRecord(body.result) ? body.result : null;
    const access = result?.accessToken;
    if (typeof access !== 'string' || !access) throw new AuvoError('Resposta de autenticação Auvo incompatível. Nenhum dado foi importado.', diagnostic);
    const parsed = Date.parse(typeof result?.expiration === 'string' ? result.expiration : '');
    return { access, expiration: Number.isFinite(parsed) ? parsed : this.opts.clock().getTime() + DEFAULT_TOKEN_LIFETIME_MS };
  }

  /** Única saída para a rede: timeout, `X-Request-Id`, métricas e tradução de falha de transporte. */
  private async send(resource: AuvoResourceLabel, url: URL, init: RequestInit & { headers: Record<string, string> }, page?: number): Promise<Response> {
    const requestId = this.requestId();
    const headers = { ...init.headers, ...(requestId ? { 'X-Request-Id': requestId } : {}) };
    const started = performance.now();
    let status = 'error';
    try {
      const response = await this.opts.fetch(url, { ...init, headers, signal: AbortSignal.timeout(this.timeoutMs) });
      status = String(response.status);
      return response;
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      status = timedOut ? 'timeout' : 'error';
      throw new AuvoError(
        timedOut
          ? `O Auvo não respondeu em ${Math.round(this.timeoutMs / 1000)} s. Tente novamente em instantes.`
          : 'Não foi possível conectar ao Auvo. Tente novamente em instantes.',
        { resource, upstreamStatus: null, page },
      );
    } finally {
      this.opts.metrics?.requests.inc({ resource, status });
      this.opts.metrics?.duration.observe({ resource }, (performance.now() - started) / 1000);
    }
  }
}

function totalPagesOf(meta: Record<string, unknown> | null): number | null {
  if (!meta) return null;
  const total = Number(meta.totalPages);
  if (total) return total;
  const items = meta.totalItems;
  const size = Number(meta.pageSize);
  return items != null && size > 0 ? Math.ceil(Number(items) / size) : null;
}

/** Libera a conexão de uma resposta cujo corpo não será lido. */
async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // corpo já consumido ou conexão encerrada: nada a liberar
  }
}
