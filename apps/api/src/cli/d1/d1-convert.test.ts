import { describe, expect, it } from 'vitest';
import { seal, unseal } from '../../infra/crypto/vault.js';
import { importedCandidateId } from '../../modules/recruitment/recruitment.rules.js';
import {
  convertAccessAudit,
  convertCustomers,
  convertMembers,
  convertOperations,
  convertProcessRuns,
  convertRecruitment,
  convertSecrets,
} from './d1-convert.js';
import { ConversionLog } from './d1-legacy.js';

const TZ = 'America/Fortaleza';
const AT = '2026-11-20T15:00:00.000Z';
const KEY = Buffer.alloc(32, 3).toString('base64');
const ORG = '7d1f5a3e-9b2c-4e8f-a1d0-6c5b4a3e2f1d';
const json = (v: unknown) => JSON.stringify(v);

describe('convertOperations', () => {
  const op = (id: string, payload: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: 'task', id, customer_id: 'auvo:1', payload: json(payload), updated_at: AT, ...extra });

  it('datas sem fuso no AUVO_TIMEZONE, vazias viram null; competência deduzida quando falta', () => {
    const log = new ConversionLog();
    const [task] = convertOperations(
      [op('auvo:10', { title: 'T', openedAt: '2026-12-01 01:00:00', scheduledAt: '2026-12-01 01:00:00', firstAt: '', slaDue: 'amanhã', sourceStatus: 'x'.repeat(70) })],
      { timeZone: TZ, customerIdOf: () => 'cliente-novo' },
      log,
    );
    expect(task).toMatchObject({ sourceId: '10', sourcePeriod: '2026-12', customerId: 'cliente-novo', status: 'x'.repeat(60) });
    expect(task?.scheduledAt?.toISOString()).toBe('2026-12-01T04:00:00.000Z');
    expect(task?.payload).toMatchObject({ openedAt: '2026-12-01T04:00:00.000Z', firstAt: null, slaDue: null, customerSourceId: '1', needsMapping: true });
    expect(log.discards.map((d) => d.field).sort()).toEqual(['slaDue', 'sourcePeriod', 'sourceStatus']);
  });

  it('responsável na coluna da busca (D10): aparado, até 250; vazio e "Não informado" ficam null', () => {
    const log = new ConversionLog();
    const out = convertOperations(
      [
        op('auvo:20', { owner: '  José Antônio ', sourcePeriod: '2026-11' }),
        op('auvo:21', { owner: 'Não informado', sourcePeriod: '2026-11' }),
        op('auvo:22', { sourcePeriod: '2026-11' }),
        op('auvo:23', { owner: 'x'.repeat(260), sourcePeriod: '2026-11' }),
      ],
      { timeZone: TZ, customerIdOf: () => null },
      log,
    );
    expect(out.map((o) => [o.owner, o.payload.owner])).toEqual([
      ['José Antônio', 'José Antônio'],
      [null, 'Não informado'],
      [null, 'Não informado'],
      ['x'.repeat(250), 'x'.repeat(260)],
    ]);
    expect(log.discards.filter((d) => d.field === 'owner')).toHaveLength(1);
  });

  it('rejeita tipo desconhecido, sem data nem competência, e id repetido', () => {
    const log = new ConversionLog();
    const out = convertOperations(
      [op('auvo:1', {}, { kind: 'visita' }), op('auvo:2', { title: 'sem data' }), op('auvo:3', { sourcePeriod: '2026-01' }), op('3', { sourceId: '3', sourcePeriod: '2026-01' })],
      { timeZone: TZ, customerIdOf: () => null },
      log,
    );
    expect(out.map((o) => o.legacyKey)).toEqual(['task:auvo:3']);
    expect(log.rejections.map((r) => r.reason)).toEqual([
      'tipo desconhecido (esperado task ou ticket)',
      'sem competência (sourcePeriod) e sem data para deduzi-la',
      'tipo + origem + id do Auvo repetidos no D1',
    ]);
  });
});

describe('convertSecrets', () => {
  const row = async (owner: string, value: unknown, key = KEY) => ({ provider: 'auvo', sealed: await seal(key, owner, 'auvo', value), updated_at: AT });

  it('recriptografa com o id novo; com o mesmo id mantém o envelope', async () => {
    const log = new ConversionLog();
    const secret = { apiKey: 'k', apiToken: 't' };
    const [moved] = await convertSecrets([await row('dono-antigo', secret)], { vaultKey: KEY, legacyOwnerId: 'dono-antigo', organizationId: ORG, timeZone: TZ }, log);
    expect(await unseal(KEY, ORG, 'auvo', moved?.sealed as string)).toEqual(secret);
    await expect(unseal(KEY, 'dono-antigo', 'auvo', moved?.sealed as string)).rejects.toThrow();

    const same = await row(ORG, secret);
    const [kept] = await convertSecrets([same], { vaultKey: KEY, legacyOwnerId: ORG, organizationId: ORG, timeZone: TZ }, log);
    expect(kept?.sealed).toBe(same.sealed);
    expect(log.rejections).toEqual([]);
  });

  it('chave errada ou conteúdo fora do formato: rejeita sem expor o conteúdo', async () => {
    const log = new ConversionLog();
    const other = Buffer.alloc(32, 4).toString('base64');
    const out = await convertSecrets(
      [await row('dono', { apiKey: 'segredo-a', apiToken: 'segredo-b' }, other), await row('dono', { token: 'segredo-c' })],
      { vaultKey: KEY, legacyOwnerId: 'dono', organizationId: ORG, timeZone: TZ },
      log,
    );
    expect(out).toEqual([]);
    expect(log.rejections).toHaveLength(2);
    expect(JSON.stringify(log.rejections)).not.toMatch(/segredo/);
  });
});

describe('convertMembers e convertAccessAudit', () => {
  const matrix = { home: 'view', customers: 'edit', records: 'view', reports: 'view', articles: 'view', integrations: 'none', admin: 'none', processes: 'none', peopleProcesses: 'edit' };
  const member = (id: string, email: string, status = 'active') => ({ id, name: `Pessoa ${id}`, email, status, subject_id: `sub-${id}`, permissions: json(matrix), created_at: AT, updated_at: AT });

  it('rejeita e-mail repetido, igual ao do proprietário e situação desconhecida; ajusta DP pelo RN-06', () => {
    const log = new ConversionLog();
    const out = convertMembers(
      [member('a', 'A@x.invalid'), member('b', 'a@x.invalid'), member('c', 'dona@x.invalid'), member('d', 'd@x.invalid', 'blocked'), member('e', 'e@x.invalid', 'paused')],
      'dona@x.invalid',
      TZ,
      log,
    );
    expect(out.map((u) => [u.legacyId, u.email, u.invite])).toEqual([
      ['a', 'a@x.invalid', true],
      ['e', 'e@x.invalid', false],
    ]);
    expect(out[0]?.permissions.peopleProcesses).toBe('none');
    expect(log.rejections.map((r) => r.reason)).toEqual(['e-mail repetido no D1', 'mesmo e-mail do proprietário', 'situação desconhecida (esperado active ou paused)']);
  });

  it('mapeia as ações antigas e converte módulos e situação', () => {
    const log = new ConversionLog();
    const [entry] = convertAccessAudit(
      [
        {
          id: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
          actor_id: 'sub-dona',
          actor_name: 'Dona',
          action: 'Usuário suspenso',
          target_name: 'Pessoa',
          details: json({ email: 'P@x.invalid', status: 'paused', changes: [{ module: 'Clientes', before: 'edit', after: 'view' }] }),
          created_at: '2026-03-01T10:00:00.000Z',
        },
      ],
      { timeZone: TZ, userIdOfEmail: (e) => (e === 'p@x.invalid' ? 'u-p' : null), userIdOfSubject: (s) => (s === 'sub-dona' ? 'u-dona' : null) },
      log,
    );
    expect(entry).toMatchObject({
      action: 'user.suspended',
      actorId: 'u-dona',
      entityId: 'u-p',
      before: { status: 'active', permissions: { customers: 'edit' } },
      after: { status: 'suspended', permissions: { customers: 'view' }, source: 'd1' },
    });
  });
});

describe('convertCustomers', () => {
  it('payload → colunas; externalId em attributes; origem + id repetidos são rejeitados', () => {
    const log = new ConversionLog();
    const row = (id: string, sourceId: string | null, source = 'auvo') => ({ id, name: ` Cliente ${id} `, source, source_id: sourceId, document: '', active: 0, payload: json({ externalId: 'E1', city: 'Cidade', email: '' }), updated_at: AT });
    const out = convertCustomers([row('auvo:1', '1'), row('auvo:1b', '1'), row('m', 'ignorado', 'manual'), row('auvo:2', null)], TZ, log);
    expect(out.map((c) => [c.legacyId, c.sourceId, c.name, c.active])).toEqual([
      ['auvo:1', '1', 'Cliente auvo:1', false],
      ['m', null, 'Cliente m', false],
    ]);
    expect(out[0]).toMatchObject({ attributes: { externalId: 'E1' }, city: 'Cidade', email: null });
    expect(log.rejections.map((r) => r.reason)).toEqual(['source + source_id repetidos no D1', 'cliente importado sem source_id']);
  });
});

describe('convertProcessRuns', () => {
  const step = (id: string, assignee: string | null) => ({ id, title: `Etapa ${id}`, status: 'Não iniciada', assignee, assigneeName: assignee ? 'Nome' : null });

  it('responsável owner/membro → UUID; desconhecido → sem responsável, listado', () => {
    const log = new ConversionLog();
    const [run] = convertProcessRuns(
      [{ id: 'r1', sector: 'DP', payload: json({ title: 'P', templateName: 'Modelo', steps: [step('a', 'owner'), step('b', 'm1'), step('c', 'sumiu')], history: [] }), revision: 2, created_at: AT, updated_at: AT }],
      { timeZone: TZ, userIdOf: (l) => ({ owner: '11111111-1111-4111-8111-111111111111', m1: '22222222-2222-4222-8222-222222222222' })[l] ?? null },
      log,
    );
    expect(run?.payload.steps.map((s) => [s.assignee, s.assigneeName])).toEqual([
      ['11111111-1111-4111-8111-111111111111', 'Nome'],
      ['22222222-2222-4222-8222-222222222222', 'Nome'],
      [null, null],
    ]);
    expect(log.discards).toEqual([expect.objectContaining({ field: 'steps[].assignee' })]);
  });

  it('payload fora do formato é rejeitado com o caminho do problema', () => {
    const log = new ConversionLog();
    convertProcessRuns([{ id: 'r2', sector: 'DP', payload: json({ title: 'P', templateName: 'M', steps: [] }), revision: 1, created_at: AT, updated_at: AT }], { timeZone: TZ, userIdOf: () => null }, log);
    expect(log.rejections[0]?.reason).toMatch(/^payload fora do formato \(steps/);
  });
});

describe('convertRecruitment', () => {
  it('candidato: UUID com o id novo da seleção, externalId do id antigo, e-mail mascarado no relatório', () => {
    const log = new ConversionLog();
    const candidate = {
      kind: 'candidate',
      id: 'Seleção X:fulano@exemplo.invalid',
      payload: json({ selection: 'Seleção X', name: 'Fulano', stability: null, operations: 1, education: null, sources: [{ url: 'https://mail.google.com/x', extra: 1 }], history: [] }),
      revision: 1,
      updated_at: AT,
    };
    const [item] = convertRecruitment([candidate, { ...candidate, id: 'Outra:1' }], { timeZone: TZ, organizationId: ORG, selectionIdOf: (s) => (s === 'Seleção X' ? 'Selecao-X' : s) }, log);
    expect(item?.id).toBe(importedCandidateId(ORG, 'Selecao-X', 'fulano@exemplo.invalid'));
    expect(item?.payload).toMatchObject({ origin: 'import', externalId: 'fulano@exemplo.invalid', selection: 'Selecao-X', sources: [{ url: 'https://mail.google.com/x', subject: '', received: '', files: [] }] });
    expect(log.rejections).toEqual([{ table: 'recruitment_items', key: 'candidate:Outra:1', reason: 'id fora do formato {seleção}:{id externo}' }]);
    expect(log.discards).toEqual([expect.objectContaining({ field: 'sources[].extra', key: 'candidate:Seleção X:f***@exemplo.invalid' })]);
  });
});
