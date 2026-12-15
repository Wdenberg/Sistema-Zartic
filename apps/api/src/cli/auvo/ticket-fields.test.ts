import { beforeEach, describe, expect, it } from 'vitest';
import { FAKE_CREDENTIALS, fakeAuvo, rawAuvoTicket, type FakeAuvo } from '../../../test/fakes/auvo.js';
import { FakeAuvoUnitOfWork } from '../../../test/fakes/auvo-uow.js';
import { fakeClock } from '../../../test/fakes/clock.js';
import { createSecretVault } from '../../infra/crypto/vault.js';
import type { UserPrincipal } from '../../modules/access/principal.js';
import { createAuvoGateway } from '../../modules/integrations/auvo/auvo.gateway.js';
import { AuvoService, NOT_CONFIGURED_MESSAGE } from '../../modules/integrations/auvo/auvo.service.js';
import { AppError } from '../../shared/errors.js';
import { runTicketFields, TICKET_FIELDS_USAGE } from './ticket-fields.js';

const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';
const owner = (organizationId: string): UserPrincipal => ({
  kind: 'user',
  userId: '00000000-0000-4000-a000-000000000001',
  organizationId,
  name: 'Pessoa Teste',
  email: 'pessoa@empresa.invalid',
  role: 'owner',
  scopes: new Set(['integrations:edit']),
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

describe('cli auvo:ticket-fields (D3)', () => {
  let auvo: FakeAuvo;
  let service: AuvoService;
  let lines: string[];
  let logs: { obj: object; msg: string }[];
  const run = (...argv: string[]) => runTicketFields(argv, { auvo: service, log: { info: (obj, msg) => logs.push({ obj, msg }) }, out: (l) => lines.push(l) });

  beforeEach(() => {
    const clock = fakeClock();
    auvo = fakeAuvo({ clock });
    service = new AuvoService(
      new FakeAuvoUnitOfWork(),
      createAuvoGateway({ fetch: auvo.fetch, clock, requestId: () => undefined }),
      createSecretVault(Buffer.alloc(32, 7).toString('base64')),
      { error: () => undefined },
      clock,
      'America/Sao_Paulo',
    );
    lines = [];
    logs = [];
  });

  it('lê a amostra da única organização configurada e imprime só a estrutura', async () => {
    await service.configureCredentials(owner(ORG_A), FAKE_CREDENTIALS);
    auvo.tickets = Array.from({ length: 25 }, (_, i) =>
      rawAuvoTicket(i + 1, { priority: i % 2 ? 'Alta' : 'Normal', requesterEmail: `pessoa${i}@cliente.invalid`, description: `Relato livre ${i}` }),
    );
    auvo.calls.length = 0;

    // O pnpm repassa o `--` de `pnpm auvo:ticket-fields -- --period ...`.
    await run('--', '--period', '2026-11', '--pages', '2');

    expect(auvo.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(['POST /v2/login', 'GET /v2/tickets', 'GET /v2/tickets']);
    const output = lines.join('\n');
    expect(lines[0]).toBe('Chamados do Auvo · competência 2026-11 · 20 lido(s), até 2 página(s)');
    expect(output).toContain('| priority | string | 20/20 | - | "Alta" ×10 · "Normal" ×10 |');
    expect(output).toContain('| tasks[].taskID | number | 20/20 |');
    for (const secret of ['Chamado fictício', 'Atendente Fictícia', '@cliente.invalid', 'Relato livre', FAKE_CREDENTIALS.apiKey, FAKE_CREDENTIALS.apiToken, 'jwt-ficticio']) {
      expect(output, secret).not.toContain(secret);
    }
    // O log leva só contagens.
    expect(logs).toEqual([{ obj: { organizationId: ORG_A, period: '2026-11', pages: 2, count: 20 }, msg: 'auvo_ticket_fields_read' }]);
  });

  it('3 páginas por padrão; competência vazia avisa', async () => {
    await service.configureCredentials(owner(ORG_A), FAKE_CREDENTIALS);
    auvo.tickets = Array.from({ length: 45 }, (_, i) => rawAuvoTicket(i + 1));
    await run('--period', '2026-11');
    expect(lines[0]).toContain('30 lido(s), até 3 página(s)');

    auvo.tickets = [];
    lines = [];
    await run('--period', '2026-10');
    expect(lines.at(-1)).toBe('Nenhum chamado nesta competência. Tente outra, com chamados abertos ou encerrados.');
  });

  it.each([
    [['--pages', '2'], 'Informe a competência no formato AAAA-MM.'],
    [['--period', '2026-13'], 'Informe a competência no formato AAAA-MM.'],
    [['--period', '26-11'], 'Informe a competência no formato AAAA-MM.'],
    [['--period', '2026-11', '--pages', '0'], '--pages vai de 1 a 40.'],
    [['--period', '2026-11', '--pages', '41'], '--pages vai de 1 a 40.'],
    [['--period', '2026-11', '--pages', '2.5'], '--pages vai de 1 a 40.'],
    [['--period', '2026-11', '--pages', '1e1'], '--pages vai de 1 a 40.'],
    [['--period', '2026-11', '--org', 'organizacao-a'], '--org precisa ser o UUID da organização.'],
    [['--period', '2026-11', '--api-key', 'x'], "Unknown option '--api-key'"],
  ])('argumentos inválidos %j → 400 com o uso, sem chamar o Auvo', async (argv, message) => {
    await service.configureCredentials(owner(ORG_A), FAKE_CREDENTIALS);
    auvo.calls.length = 0;
    const err = await appErrorOf(run(...argv));
    expect(err).toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    expect(err.message).toContain(message);
    expect(err.message).toContain(TICKET_FIELDS_USAGE);
    expect(auvo.calls).toHaveLength(0);
    expect(lines).toEqual([]);
  });

  it('nenhuma organização com o Auvo → 422, sem chamar o Auvo', async () => {
    const err = await appErrorOf(run('--period', '2026-11'));
    expect(err).toMatchObject({ code: 'UNPROCESSABLE', message: 'Nenhuma organização tem o Auvo configurado. Configure a conexão em Integrações.' });
    expect(auvo.calls).toHaveLength(0);
  });

  it('mais de uma organização: exige --org e lê só a informada', async () => {
    await service.configureCredentials(owner(ORG_A), FAKE_CREDENTIALS);
    await service.configureCredentials(owner(ORG_B), FAKE_CREDENTIALS);
    auvo.tickets = [rawAuvoTicket(1)];
    auvo.calls.length = 0;

    const err = await appErrorOf(run('--period', '2026-11'));
    expect(err.message).toContain('Há 2 organizações com o Auvo configurado: informe --org.');
    expect(auvo.calls).toHaveLength(0);

    await run('--period', '2026-11', '--org', ORG_B);
    expect(logs).toEqual([{ obj: { organizationId: ORG_B, period: '2026-11', pages: 3, count: 1 }, msg: 'auvo_ticket_fields_read' }]);
  });

  it('--org de organização sem o Auvo → 422, sem usar a credencial de outra', async () => {
    await service.configureCredentials(owner(ORG_A), FAKE_CREDENTIALS);
    auvo.calls.length = 0;
    await expect(run('--period', '2026-11', '--org', ORG_B)).rejects.toThrow(NOT_CONFIGURED_MESSAGE);
    expect(auvo.calls).toHaveLength(0);
  });
});
