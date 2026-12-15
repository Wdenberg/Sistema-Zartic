import { beforeEach, describe, expect, it } from 'vitest';
import { FAKE_CREDENTIALS, fakeAuvo, jsonResponse, rawAuvoCustomer, rawAuvoTicket, type FakeAuvo } from '../../../../test/fakes/auvo.js';
import { FakeAuvoUnitOfWork } from '../../../../test/fakes/auvo-uow.js';
import { fakeClock, type FakeClock } from '../../../../test/fakes/clock.js';
import { createSecretVault } from '../../../infra/crypto/vault.js';
import { AppError } from '../../../shared/errors.js';
import type { UserPrincipal } from '../../access/principal.js';
import { createAuvoGateway, type AuvoGateway } from './auvo.gateway.js';
import { AUVO_PROVIDER, AuvoService, DUPLICATE_IDS_MESSAGE, NOT_CONFIGURED_MESSAGE, VAULT_UNAVAILABLE_MESSAGE } from './auvo.service.js';

const KEY = Buffer.alloc(32, 7).toString('base64');
const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';

const principal = (organizationId = ORG_A): UserPrincipal => ({
  kind: 'user',
  userId: '00000000-0000-4000-a000-000000000001',
  organizationId,
  name: 'Pessoa Teste',
  email: 'pessoa@empresa.invalid',
  role: 'owner',
  scopes: new Set(['integrations:edit', 'customers:edit']),
  sessionId: '00000000-0000-4000-a000-000000000099',
});

async function appErrorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof AppError) return err;
    throw err;
  }
  throw new Error('deveria ter falhado');
}

describe('AuvoService', () => {
  let clock: FakeClock;
  let auvo: FakeAuvo;
  let uow: FakeAuvoUnitOfWork;
  let gateway: AuvoGateway & { forgotten: string[] };
  let logs: { obj: object; msg: string }[];
  let service: AuvoService;
  const vault = createSecretVault(KEY);

  beforeEach(() => {
    clock = fakeClock();
    auvo = fakeAuvo({ clock });
    uow = new FakeAuvoUnitOfWork();
    const real = createAuvoGateway({ fetch: auvo.fetch, clock, requestId: () => undefined });
    const forgotten: string[] = [];
    gateway = { ...real, forget: (org) => (forgotten.push(org), real.forget(org)), forgotten };
    logs = [];
    service = new AuvoService(uow, gateway, vault, { error: (obj, msg) => logs.push({ obj, msg }) }, clock, 'America/Sao_Paulo');
  });

  describe('configureCredentials (RF-30)', () => {
    it('testa login + uma página de clientes antes de gravar; grava cifrado e audita sem valores', async () => {
      const result = await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      expect(result).toEqual({ configured: true, testedAt: '2026-12-02T12:00:00.000Z' });

      expect(auvo.calls.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`)).toEqual(['POST /v2/login', 'GET /v2/customers?page=1&pageSize=1']);

      const stored = uow.state.secrets.get(`${ORG_A}:${AUVO_PROVIDER}`);
      expect(stored?.testedAt).toEqual(new Date('2026-12-02T12:00:00.000Z'));
      expect(stored?.sealed).not.toContain(FAKE_CREDENTIALS.apiKey);
      expect(stored?.sealed).not.toContain(FAKE_CREDENTIALS.apiToken);
      expect(await vault.unseal(ORG_A, AUVO_PROVIDER, stored?.sealed ?? '')).toEqual(FAKE_CREDENTIALS);

      expect(uow.state.audit).toHaveLength(1);
      expect(uow.state.audit[0]?.entry).toEqual({
        action: 'auvo.credentials_configured',
        entityType: 'integration',
        entityId: 'auvo',
        organizationId: ORG_A,
        after: { testedAt: new Date('2026-12-02T12:00:00.000Z'), replaced: false },
      });
      expect(JSON.stringify(uow.state.audit)).not.toContain(FAKE_CREDENTIALS.apiToken);
      expect(gateway.forgotten).toEqual([ORG_A]);
    });

    it('a segunda configuração substitui a primeira e audita `replaced: true`', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      clock.advance(60_000);
      auvo.credentials = { apiKey: 'nova-chave-ficticia', apiToken: 'novo-token-ficticio' };
      await service.configureCredentials(principal(), auvo.credentials);

      const stored = uow.state.secrets.get(`${ORG_A}:${AUVO_PROVIDER}`);
      expect(await vault.unseal(ORG_A, AUVO_PROVIDER, stored?.sealed ?? '')).toEqual(auvo.credentials);
      expect(uow.state.audit.map((a) => (a.entry.after as { replaced: boolean }).replaced)).toEqual([false, true]);
    });

    it('credencial recusada pelo Auvo: 502, nada gravado, nada auditado', async () => {
      const err = await appErrorOf(service.configureCredentials(principal(), { apiKey: 'errada', apiToken: 'errado' }));
      expect(err).toMatchObject({ code: 'UPSTREAM_ERROR', statusCode: 502, details: { resource: 'login', upstreamStatus: 404 } });
      expect(uow.state.secrets.size).toBe(0);
      expect(uow.state.audit).toHaveLength(0);
    });

    it('login aceito mas consulta de clientes recusada: 502 e nada gravado', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({}, 403) : undefined);
      const err = await appErrorOf(service.configureCredentials(principal(), FAKE_CREDENTIALS));
      expect(err).toMatchObject({
        code: 'UPSTREAM_ERROR',
        message: 'As credenciais autenticaram, mas o Auvo não permitiu consultar clientes. Confira as permissões da API.',
        details: { resource: 'customers', upstreamStatus: 403 },
      });
      expect(uow.state.secrets.size).toBe(0);
    });

    it('consulta de clientes em formato desconhecido: 502 e nada gravado', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({ result: {} }) : undefined);
      await expect(service.configureCredentials(principal(), FAKE_CREDENTIALS)).rejects.toThrow('A consulta de clientes retornou um formato não reconhecido.');
      expect(uow.state.secrets.size).toBe(0);
    });

    it('o teste usa sessão própria: não reaproveita o JWT da organização', async () => {
      auvo.customers = [rawAuvoCustomer(1)];
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      await service.previewCustomers(principal());
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      expect(auvo.logins()).toBe(3);
    });
  });

  describe('status', () => {
    it('sem credencial → não configurado; nunca devolve credenciais', async () => {
      expect(await service.status(principal())).toEqual({ configured: false, testedAt: null });
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      const status = await service.status(principal());
      expect(status).toEqual({ configured: true, testedAt: '2026-12-02T12:00:00.000Z' });
    });

    it('isolamento: a credencial da organização A não aparece para a B', async () => {
      await service.configureCredentials(principal(ORG_A), FAKE_CREDENTIALS);
      expect(await service.status(principal(ORG_B))).toEqual({ configured: false, testedAt: null });
    });
  });

  describe('previewCustomers (RF-23)', () => {
    it('lê todas as páginas e devolve no formato de importação, sem gravar nada', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      auvo.customers = Array.from({ length: 150 }, (_, i) => rawAuvoCustomer(i + 1));
      const auditBefore = uow.state.audit.length;

      const preview = await service.previewCustomers(principal());
      expect(preview.count).toBe(150);
      expect(preview.customers[0]).toMatchObject({ sourceId: '1', name: 'Cliente Fictício 1', attributes: { externalId: 'EXT-1' } });
      expect(auvo.gets().slice(1).map((c) => c.url.searchParams.get('page'))).toEqual(['1', '2']);
      expect(auvo.calls.every((c) => c.method === 'GET' || c.url.pathname === '/v2/login')).toBe(true);
      expect(uow.state.audit).toHaveLength(auditBefore);
    });

    it('sem credencial configurada → 422, sem chamar o Auvo', async () => {
      const err = await appErrorOf(service.previewCustomers(principal()));
      expect(err).toMatchObject({ code: 'UNPROCESSABLE', statusCode: 422, message: NOT_CONFIGURED_MESSAGE });
      expect(auvo.calls).toHaveLength(0);
    });

    it('isolamento: a organização B não usa a credencial da A', async () => {
      await service.configureCredentials(principal(ORG_A), FAKE_CREDENTIALS);
      await expect(service.previewCustomers(principal(ORG_B))).rejects.toThrow(NOT_CONFIGURED_MESSAGE);
    });

    it('cofre ilegível (chave trocada ou registro de outra organização) → 503, log sem segredo', async () => {
      await service.configureCredentials(principal(ORG_A), FAKE_CREDENTIALS);
      const sealedForA = uow.state.secrets.get(`${ORG_A}:${AUVO_PROVIDER}`);
      if (!sealedForA) throw new Error('credencial não gravada');
      uow.state.secrets.set(`${ORG_B}:${AUVO_PROVIDER}`, sealedForA); // cópia indevida: AAD não confere

      const err = await appErrorOf(service.previewCustomers(principal(ORG_B)));
      expect(err).toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503, message: VAULT_UNAVAILABLE_MESSAGE });
      expect(logs).toEqual([{ obj: { organizationId: ORG_B, errorType: expect.any(String) }, msg: 'auvo_credentials_unseal_failed' }]);
      expect(JSON.stringify(logs)).not.toContain(sealedForA.sealed);
    });

    it('envelope com formato inesperado → 503', async () => {
      uow.state.secrets.set(`${ORG_A}:${AUVO_PROVIDER}`, { sealed: await vault.seal(ORG_A, AUVO_PROVIDER, { apiKey: 'só-a-chave' }), testedAt: null });
      await expect(service.previewCustomers(principal())).rejects.toThrow(VAULT_UNAVAILABLE_MESSAGE);
    });

    it('IDs repetidos no Auvo → 502, nada devolvido', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      auvo.customers = [rawAuvoCustomer(1), rawAuvoCustomer(2), rawAuvoCustomer(1, { description: 'Outro' })];
      const err = await appErrorOf(service.previewCustomers(principal()));
      expect(err).toMatchObject({ code: 'UPSTREAM_ERROR', message: DUPLICATE_IDS_MESSAGE, details: { resource: 'customers', upstreamStatus: null } });
    });

    it('cadastro sem nome → 502 com a mensagem de mapeamento', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      auvo.customers = [rawAuvoCustomer(1), { id: 2 }];
      await expect(service.previewCustomers(principal())).rejects.toThrow('Um cadastro retornou sem ID ou nome.');
    });

    it('Auvo limitando (429) → 502 com recurso e status', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({}, 429) : undefined);
      const err = await appErrorOf(service.previewCustomers(principal()));
      expect(err).toMatchObject({ code: 'UPSTREAM_ERROR', statusCode: 502, details: { resource: 'customers', upstreamStatus: 429 } });
    });
  });

  describe('amostra de chamados para o mapeamento (D3, comando auvo:ticket-fields)', () => {
    it('só login e GET de chamados da competência, até o limite de páginas; nada gravado', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      auvo.tickets = Array.from({ length: 35 }, (_, i) => rawAuvoTicket(i + 1));
      const auditBefore = uow.state.audit.length;
      const secretsBefore = new Map(uow.state.secrets);
      auvo.calls.length = 0;

      // Passa do limite sem erro: é uma amostra, não a carga da sync.
      const sample = await service.sampleTickets(ORG_A, '2026-11', 2);
      expect(sample).toHaveLength(20); // 2 páginas de 10
      expect(auvo.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(['POST /v2/login', 'GET /v2/tickets', 'GET /v2/tickets']);
      // A amostra pede também interações, mudanças de situação e campos personalizados (onde devem estar o primeiro
      // atendimento, o encerramento e a prioridade).
      const filter = JSON.parse(auvo.calls[1]?.url.searchParams.get('paramFilter') ?? '{}') as Record<string, unknown>;
      expect(filter).toEqual({
        startDate: '2026-11-01T00:00:00',
        endDate: '2026-11-30T23:59:59',
        searchTasks: true,
        searchInteractions: true,
        searchModifications: false,
        searchCustomFields: true,
        searchStatusChanges: true,
      });
      expect(uow.state.audit).toHaveLength(auditBefore);
      expect(uow.state.secrets).toEqual(secretsBefore);
    });

    it('competência com menos chamados que o limite: lê até a última página', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      auvo.tickets = Array.from({ length: 12 }, (_, i) => rawAuvoTicket(i + 1));
      expect(await service.sampleTickets(ORG_A, '2026-11', 40)).toHaveLength(12);
    });

    it('a sync continua recusando a carga que passa do limite de páginas', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      auvo.tickets = Array.from({ length: 401 }, (_, i) => rawAuvoTicket(i + 1));
      await expect(service.fetchOperations(ORG_A, 'tickets', '2026-11')).rejects.toThrow('O volume excede o limite desta primeira carga.');
    });

    it('a sync continua sem os detalhes dos chamados', async () => {
      await service.configureCredentials(principal(), FAKE_CREDENTIALS);
      auvo.tickets = [rawAuvoTicket(1)];
      auvo.calls.length = 0;
      await service.fetchOperations(ORG_A, 'tickets', '2026-11');
      const filter = JSON.parse(auvo.gets()[0]?.url.searchParams.get('paramFilter') ?? '{}') as Record<string, unknown>;
      expect(filter).toMatchObject({ searchInteractions: false, searchCustomFields: false, searchStatusChanges: false });
    });

    it('isolamento: a organização sem credencial não usa a de outra', async () => {
      await service.configureCredentials(principal(ORG_A), FAKE_CREDENTIALS);
      auvo.calls.length = 0;
      await expect(service.sampleTickets(ORG_B, '2026-11', 1)).rejects.toThrow(NOT_CONFIGURED_MESSAGE);
      expect(auvo.calls).toHaveLength(0);
    });

    it('lista só as organizações com o Auvo configurado', async () => {
      expect(await service.configuredOrganizations()).toEqual([]);
      await service.configureCredentials(principal(ORG_B), FAKE_CREDENTIALS);
      await service.configureCredentials(principal(ORG_A), FAKE_CREDENTIALS);
      uow.state.secrets.set(`${ORG_A}:outro-provedor`, { sealed: 'x', testedAt: null });
      expect(await service.configuredOrganizations()).toEqual([ORG_A, ORG_B]);
    });
  });
});
