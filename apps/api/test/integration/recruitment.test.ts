import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, recruitmentItems } from '../../src/infra/db/schema/index.js';
import catalogJson from '../../src/modules/recruitment/questionnaire-catalog.json' with { type: 'json' };
import { createTestContext, json, ORIGIN, seedOwner, seedServiceAccount, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { fields?: { field: string; message: string }[]; duplicates?: string[] } | null } };
type Item = { kind: string; id: string; revision: number; reviewStatus?: string; notes?: string; name?: string; externalId?: string | null; selection?: string | null };
type ListBody = { items: Item[]; nextCursor: string | null };
type OpenApi = { paths: Record<string, Record<string, { security?: unknown[] }>> };

const PASSWORD = 'frase longa e memorável';
/** Mensagem do guard quando o tipo de principal não está em `principals` (distinta da falta de escopo). */
const CREDENTIAL_KIND_MESSAGE = 'Este tipo de credencial não pode usar esta operação.';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const roles = catalogJson as unknown as Record<string, { schema: string; key: { scores: number[] }[] }>;

interface Browser {
  jar: CookieJar;
  csrf: string;
  organizationId: string;
}

/** Arquivo de respostas fictício com o gabarito da vaga. */
function roleResponse(role: string, nome = 'Pessoa de teste') {
  const c = roles[role] as { schema: string; key: { scores: number[] }[] };
  return {
    schema: c.schema,
    vaga: role,
    nome,
    data: '2026-11-17',
    respostas: c.key.map((k) => ({ best: 'ABCD'[k.scores.indexOf(4)], worst: 'ABCD'[k.scores.indexOf(1)] })),
    caso: 'Exemplo fictício de revisão da decisão.',
    relato: 'Exemplo fictício de comunicação.',
  };
}

function candidate(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: `Candidato fictício ${id}`,
    email: `${id}@exemplo.invalid`,
    location: 'Bairro Fictício',
    summary: 'Resumo fictício.',
    stability: 1,
    operations: 2,
    education: 1,
    sources: [{ url: `https://mail.google.com/mail/u/0/#inbox/${id}`, subject: 'Currículo', received: '2026-11-03', files: ['cv.pdf'] }],
    ...extra,
  };
}

const robotBatch = (candidates: unknown[], selectionId = 'selecao-2026-11') => ({
  selection: { id: selectionId, title: 'Técnico de manutenção', since: '2026-11-01', periodLabel: 'Novembro', messageCount: 12 },
  candidates,
});

describe('recrutamento (integração)', () => {
  let ctx: TestContext;
  let owner: Browser;
  let otherOwner: Browser;
  let editor: Browser;
  let viewer: Browser;
  let outsider: Browser;
  let robotKey: string;
  let robotId: string;
  let otherRobotKey: string;
  let adminRobotKey: string;
  let fullRobotKey: string;
  let ipSeq = 0;
  const nextIp = () => `10.8.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { organizationId: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, organizationId: body.user.organizationId };
  }

  type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';
  const send = (b: Browser | null, method: Method, url: string, payload?: unknown) =>
    ctx.app.inject({
      method,
      url,
      cookies: b?.jar ?? {},
      headers: method === 'GET' ? {} : { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });

  /** Conta de serviço: só `Authorization`, sem cookie, CSRF ou Origin. */
  const asService = (key: string, method: Method, url: string, payload?: unknown) =>
    ctx.app.inject({ method, url, headers: { authorization: `Bearer ${key}` }, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });

  async function member(email: string, permissions: Record<string, string>): Promise<Browser> {
    const res = await send(owner, 'POST', '/api/admin/users/invitations', { name: `Pessoa ${email.split('@')[0]}`, email, permissions: { ...none, ...permissions } });
    expect(res.statusCode, res.body).toBe(201);
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }

  const list = async (b: Browser, query = '') => {
    const res = await send(b, 'GET', `/api/recruitment${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return json<ListBody>(res);
  };

  const countItems = async (organizationId: string, kind: string) =>
    (await ctx.db.db.select({ id: recruitmentItems.id }).from(recruitmentItems).where(and(eq(recruitmentItems.organizationId, organizationId), eq(recruitmentItems.kind, kind)))).length;

  /** Todas as rotas de usuário, com um corpo válido no formato (os ids não precisam existir). */
  const userRoutes: [Method, string, unknown][] = [
    ['GET', '/api/recruitment', undefined],
    ['GET', '/api/recruitment/questionnaires', undefined],
    ['GET', '/api/recruitment/settings', undefined],
    ['GET', '/api/recruitment/candidates', undefined],
    ['GET', '/api/recruitment/candidates/summary', undefined],
    ['GET', '/api/recruitment/candidates/export.csv', undefined],
    ['GET', '/api/recruitment/assessments', undefined],
    ['POST', '/api/recruitment/candidates', { name: 'Pessoa' }],
    ['PATCH', '/api/recruitment/candidates/00000000-0000-4000-8000-000000000001', { revision: 1, notes: 'x' }],
    ['POST', '/api/recruitment/questionnaires/import', { responses: [roleResponse('supervisor')] }],
    ['POST', `/api/recruitment/assessments/${'a'.repeat(64)}/review`, { revision: 1, reviewStatus: 'A revisar' }],
    ['PUT', '/api/recruitment/settings', { Olinda: 'Rua', Paiva: '' }],
  ];

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    otherOwner = await accept((await seedOwner(ctx, 'dona-b@empresa.invalid')).token);
    editor = await member('rh@empresa.invalid', { recruitment: 'edit' });
    viewer = await member('rh-leitura@empresa.invalid', { recruitment: 'view' });
    outsider = await member('atendimentos@empresa.invalid', { records: 'view' });
    const robot = await seedServiceAccount(ctx, owner.organizationId, ['recruitment:import'], 'Robô de recrutamento');
    robotKey = robot.key;
    robotId = robot.serviceAccount.id;
    otherRobotKey = (await seedServiceAccount(ctx, otherOwner.organizationId, ['recruitment:import'], 'Robô B')).key;
    adminRobotKey = (await seedServiceAccount(ctx, owner.organizationId, ['admin:view'], 'Robô admin')).key;
    fullRobotKey = (await seedServiceAccount(ctx, owner.organizationId, ['recruitment:import', 'recruitment:view', 'recruitment:edit'], 'Robô com escopos de usuário')).key;
  });
  afterAll(async () => ctx.close());

  describe('autenticação e autorização', () => {
    it('401 sem sessão em todas as rotas', async () => {
      for (const [method, url, body] of [...userRoutes, ['POST', '/api/recruitment/import', robotBatch([])] as [Method, string, unknown]]) {
        const res = await send(null, method, url, body);
        expect(res.statusCode, `${method} ${url}`).toBe(401);
        expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
      }
    });

    it('403 sem o escopo de recrutamento', async () => {
      for (const [method, url, body] of userRoutes) {
        const res = await send(outsider, method, url, body);
        expect(res.statusCode, `${method} ${url}`).toBe(403);
        expect(json<ErrorBody>(res).error.code).toBe('FORBIDDEN');
      }
    });

    it('recruitment:view lê, mas não altera', async () => {
      for (const [method, url, body] of userRoutes) {
        const res = await send(viewer, method, url, body);
        expect(res.statusCode, `${method} ${url}`).toBe(method === 'GET' ? 200 : 403);
      }
    });

    it('usuário com recruitment:edit não acessa /api/recruitment/import (403)', async () => {
      for (const b of [editor, owner]) {
        const res = await send(b, 'POST', '/api/recruitment/import', robotBatch([candidate('c1')]));
        expect(res.statusCode).toBe(403);
        // Barrado pelo tipo de credencial (principals: ['service']), antes mesmo da checagem de escopo.
        expect(json<ErrorBody>(res).error).toMatchObject({ code: 'FORBIDDEN', message: CREDENTIAL_KIND_MESSAGE });
      }
      expect(await countItems(owner.organizationId, 'candidate')).toBe(0);
    });

    it('conta de serviço com recruitment:import não acessa rotas de usuário (403)', async () => {
      // Mesmo com os escopos de usuário do módulo: o que barra é o tipo de credencial (RN-10).
      for (const key of [robotKey, fullRobotKey]) {
        for (const [method, url, body] of userRoutes) {
          const res = await asService(key, method, url, body);
          expect(res.statusCode, `${method} ${url}`).toBe(403);
          expect(json<ErrorBody>(res).error).toMatchObject({ code: 'FORBIDDEN', message: CREDENTIAL_KIND_MESSAGE });
        }
      }
      expect(await countItems(owner.organizationId, 'candidate')).toBe(0);
    });

    it('conta de serviço sem recruitment:import → 403; chave inválida → 401', async () => {
      const res = await asService(adminRobotKey, 'POST', '/api/recruitment/import', robotBatch([]));
      expect(res.statusCode).toBe(403);
      expect((await asService(`${robotKey.slice(0, -2)}xx`, 'POST', '/api/recruitment/import', robotBatch([]))).statusCode).toBe(401);
    });
  });

  describe('POST /api/recruitment/import (RF-61)', () => {
    it('importa pelo robô sem CSRF nem Origin, idempotente por id externo; audita com ator service', async () => {
      const first = await asService(robotKey, 'POST', '/api/recruitment/import', robotBatch([candidate('c1'), candidate('c2@lista')]));
      expect(first.statusCode, first.body).toBe(200);
      const result = json<{ selection: string; selectionCreated: boolean; added: number; existing: number; total: number; runId: string }>(first);
      expect(result).toMatchObject({ selection: 'selecao-2026-11', selectionCreated: true, added: 2, existing: 0, total: 2 });

      const again = await asService(robotKey, 'POST', '/api/recruitment/import', robotBatch([candidate('c1'), candidate('c2@lista'), candidate('c3')]));
      expect(json(again)).toMatchObject({ selectionCreated: false, added: 1, existing: 2, total: 3 });
      expect(await countItems(owner.organizationId, 'candidate')).toBe(3);
      expect(await countItems(owner.organizationId, 'run')).toBe(2);

      const candidates = (await list(editor, '?kind=candidate')).items;
      expect(candidates).toHaveLength(3);
      // O id público é UUID: o id externo (que pode ser e-mail) não vai para a URL.
      for (const c of candidates) expect(c.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(candidates.map((c) => c.externalId).sort()).toEqual(['c1', 'c2@lista', 'c3']);

      const audits = await ctx.db.db.select().from(auditLog).where(eq(auditLog.action, 'recruitment.candidates_imported'));
      expect(audits).toHaveLength(2);
      expect(audits[0]).toMatchObject({ organizationId: owner.organizationId, actorType: 'service', actorId: robotId, actorName: 'Robô de recrutamento', entityType: 'recruitment_selection', entityId: 'selecao-2026-11' });
      expect(JSON.stringify(audits)).not.toContain('exemplo.invalid');
    });

    it('400 com lote inválido (id repetido, origem fora do Gmail, campo desconhecido), sem gravar', async () => {
      const before = await countItems(owner.organizationId, 'candidate');
      const dup = await asService(robotKey, 'POST', '/api/recruitment/import', robotBatch([candidate('d1'), candidate('d1')], 'selecao-dup'));
      expect(dup.statusCode).toBe(400);
      expect(json<ErrorBody>(dup).error.details?.duplicates).toEqual(['d1']);

      for (const batch of [
        robotBatch([candidate('d2', { sources: [{ url: 'https://exemplo.invalid/cv' }] })], 'selecao-dup'),
        { ...robotBatch([candidate('d3')], 'selecao-dup'), extra: 1 },
        { candidates: [] },
      ]) {
        const res = await asService(robotKey, 'POST', '/api/recruitment/import', batch);
        expect(res.statusCode, JSON.stringify(batch).slice(0, 80)).toBe(400);
        expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
      }
      expect(await countItems(owner.organizationId, 'candidate')).toBe(before);
      expect(await countItems(owner.organizationId, 'selection')).toBe(1);
    });

    it('cada organização só vê o que o próprio robô importou', async () => {
      const res = await asService(otherRobotKey, 'POST', '/api/recruitment/import', robotBatch([candidate('c1')]));
      expect(json(res)).toMatchObject({ selectionCreated: true, added: 1 });
      const mine = (await list(owner, '?kind=candidate')).items;
      const theirs = (await list(otherOwner, '?kind=candidate')).items;
      expect(theirs).toHaveLength(1);
      expect(mine.map((c) => c.id)).not.toContain(theirs[0]?.id);
    });
  });

  describe('candidatos (RF-60, RN-51, RN-52)', () => {
    let candidateId: string;

    it('POST 201 cadastra; 400 com payload inválido ou seleção inexistente', async () => {
      const res = await send(editor, 'POST', '/api/recruitment/candidates', { name: 'Pessoa Indicada', selection: 'selecao-2026-11', email: 'indicada@exemplo.invalid' });
      expect(res.statusCode, res.body).toBe(201);
      const created = json<Item>(res);
      expect(created).toMatchObject({ kind: 'candidate', name: 'Pessoa Indicada', selection: 'selecao-2026-11', reviewStatus: 'A revisar', revision: 1, externalId: null });
      candidateId = created.id;

      for (const body of [{}, { name: 'X', email: 'invalido' }, { name: 'X', operations: 9 }, { name: 'X', foo: 1 }, { name: 'X', selection: 'nao-existe' }]) {
        const bad = await send(editor, 'POST', '/api/recruitment/candidates', body);
        expect(bad.statusCode, JSON.stringify(body)).toBe(400);
      }
      const [audit] = await ctx.db.db.select().from(auditLog).where(and(eq(auditLog.action, 'recruitment.candidate_created'), eq(auditLog.entityId, candidateId)));
      expect(audit).toMatchObject({ actorType: 'user', organizationId: owner.organizationId, after: { origin: 'manual', selection: 'selecao-2026-11' } });
    });

    it('PATCH com revision: 200, 409 revisão antiga, 400 regra, 404 de outra organização', async () => {
      const url = `/api/recruitment/candidates/${candidateId}`;
      const ok = await send(editor, 'PATCH', url, { revision: 1, reviewStatus: 'Entrevistar', distance: { Olinda: 6.4 }, distanceEvidence: { Olinda: 'Rota consultada em 02/12' } });
      expect(ok.statusCode, ok.body).toBe(200);
      expect(json<Item>(ok)).toMatchObject({ revision: 2, reviewStatus: 'Entrevistar' });

      const stale = await send(editor, 'PATCH', url, { revision: 1, notes: 'outra' });
      expect(stale.statusCode).toBe(409);
      expect(json<ErrorBody>(stale).error.code).toBe('REVISION_CONFLICT');

      const rule = await send(editor, 'PATCH', url, { revision: 2, reviewStatus: 'Contratado' });
      expect(rule.statusCode).toBe(400);
      expect(json<ErrorBody>(rule).error.details?.fields).toEqual([{ field: 'body.notes', message: 'Registre a justificativa da decisão humana.' }]);

      expect((await send(otherOwner, 'PATCH', url, { revision: 2, notes: 'x' })).statusCode).toBe(404);
      expect((await send(editor, 'PATCH', '/api/recruitment/candidates/nao-e-uuid', { revision: 2, notes: 'x' })).statusCode).toBe(400);
      expect((await send(editor, 'PATCH', url, { revision: 2 })).statusCode).toBe(400);
    });
  });

  describe('questionários (RN-50)', () => {
    let assessmentId: string;

    it('importa e analisa; reimportação idêntica não duplica', async () => {
      const body = { responses: [roleResponse('manutencao'), roleResponse('supervisor')] };
      const res = await send(editor, 'POST', '/api/recruitment/questionnaires/import', body);
      expect(res.statusCode, res.body).toBe(200);
      const result = json<{ added: number; existing: number; total: number; ids: string[] }>(res);
      expect(result).toMatchObject({ added: 2, existing: 0, total: 2 });
      assessmentId = result.ids[0] as string;
      expect(json((await send(editor, 'POST', '/api/recruitment/questionnaires/import', body)))).toMatchObject({ added: 0, existing: 2 });
      const assessment = (await list(viewer, '?kind=assessment')).items.find((i) => i.id === assessmentId);
      expect(assessment).toMatchObject({ kind: 'assessment', reviewStatus: 'A revisar', revision: 1 });
    });

    it('lote com 1 arquivo inválido não grava nenhum', async () => {
      const before = await countItems(owner.organizationId, 'assessment');
      const res = await send(editor, 'POST', '/api/recruitment/questionnaires/import', {
        responses: [roleResponse('instalacao', 'Pessoa nova'), { ...roleResponse('aux_instalacao', 'Outra pessoa'), partial: true }],
      });
      expect(res.statusCode).toBe(400);
      const error = json<ErrorBody>(res).error;
      expect(error.message).toBe('Arquivo 2: Arquivo parcial: finalize o questionário antes de importar.');
      expect(error.details?.fields).toEqual([{ field: 'body.responses.1', message: 'Arquivo parcial: finalize o questionário antes de importar.' }]);
      expect(await countItems(owner.organizationId, 'assessment')).toBe(before);
    });

    it('400 fora de 1–20 arquivos; 413 acima de 4 MiB', async () => {
      expect((await send(editor, 'POST', '/api/recruitment/questionnaires/import', { responses: [] })).statusCode).toBe(400);
      expect((await send(editor, 'POST', '/api/recruitment/questionnaires/import', { responses: Array.from({ length: 21 }, () => roleResponse('supervisor')) })).statusCode).toBe(400);
      const big = await send(editor, 'POST', '/api/recruitment/questionnaires/import', { responses: [{ caso: 'x'.repeat(4 * 1024 * 1024) }] });
      expect(big.statusCode).toBe(413);
      expect(json<ErrorBody>(big).error.code).toBe('PAYLOAD_TOO_LARGE');
      const bigBatch = await asService(robotKey, 'POST', '/api/recruitment/import', robotBatch([candidate('big', { text: 'x'.repeat(60000) })].concat(Array.from({ length: 80 }, (_, i) => candidate(`big${i}`, { text: 'x'.repeat(60000) })))));
      expect(bigBatch.statusCode).toBe(413);
    });

    it('revisão: 200, 409 revisão antiga, 400 "Revisado" sem evidências, 404 de outra organização ou inexistente', async () => {
      const url = `/api/recruitment/assessments/${assessmentId}/review`;
      const missingNotes = await send(editor, 'POST', url, { revision: 1, reviewStatus: 'Revisado' });
      expect(missingNotes.statusCode).toBe(400);
      expect(json<ErrorBody>(missingNotes).error.message).toBe('Registre as evidências e a avaliação das respostas abertas.');

      const ok = await send(editor, 'POST', url, { revision: 1, reviewStatus: 'Revisado', notes: 'Conferido com evidências.' });
      expect(ok.statusCode, ok.body).toBe(200);
      expect(json(ok)).toMatchObject({ revision: 2, reviewStatus: 'Revisado', reviewedBy: 'Pessoa rh' });

      expect((await send(editor, 'POST', url, { revision: 1, reviewStatus: 'A revisar' })).statusCode).toBe(409);
      expect((await send(otherOwner, 'POST', url, { revision: 2, reviewStatus: 'A revisar' })).statusCode).toBe(404);
      expect((await send(editor, 'POST', `/api/recruitment/assessments/${'b'.repeat(64)}/review`, { revision: 1, reviewStatus: 'A revisar' })).statusCode).toBe(404);
      expect((await send(editor, 'POST', '/api/recruitment/assessments/curto/review', { revision: 1, reviewStatus: 'A revisar' })).statusCode).toBe(400);
      expect((await send(editor, 'POST', url, { revision: 2, reviewStatus: 'Aprovado' })).statusCode).toBe(400);

      const [audit] = await ctx.db.db.select().from(auditLog).where(and(eq(auditLog.action, 'recruitment.assessment_reviewed'), eq(auditLog.entityId, assessmentId)));
      expect(audit).toMatchObject({ before: { revision: 1, reviewStatus: 'A revisar' }, after: { revision: 2, reviewStatus: 'Revisado', notesChanged: true } });
    });
  });

  describe('bases da vaga (settings)', () => {
    it('GET padrão; PUT cria, recriar → 409, atualiza com a revision; isolado por organização', async () => {
      expect(json(await send(viewer, 'GET', '/api/recruitment/settings'))).toEqual({ Olinda: '', Paiva: '', radiusKm: 10, revision: null, updatedAt: null });

      const created = await send(editor, 'PUT', '/api/recruitment/settings', { Olinda: 'Rua Fictícia, 57', Paiva: '' });
      expect(created.statusCode, created.body).toBe(200);
      expect(json(created)).toMatchObject({ Olinda: 'Rua Fictícia, 57', revision: 1 });
      expect((await send(editor, 'PUT', '/api/recruitment/settings', { Olinda: 'Outra', Paiva: '' })).statusCode).toBe(409);

      const updated = await send(editor, 'PUT', '/api/recruitment/settings', { revision: 1, Olinda: 'Rua Fictícia, 57', Paiva: 'Avenida Fictícia, 100' });
      expect(json(updated)).toMatchObject({ Paiva: 'Avenida Fictícia, 100', revision: 2 });
      expect((await send(editor, 'PUT', '/api/recruitment/settings', { revision: 2, Olinda: 'x'.repeat(501), Paiva: '' })).statusCode).toBe(400);
      expect((await send(editor, 'PUT', '/api/recruitment/settings', { revision: 2, Olinda: 'Rua' })).statusCode).toBe(400);
      expect(json(await send(otherOwner, 'GET', '/api/recruitment/settings'))).toMatchObject({ revision: null });

      const audits = await ctx.db.db.select().from(auditLog).where(and(eq(auditLog.action, 'recruitment.settings_updated'), eq(auditLog.organizationId, owner.organizationId)));
      expect(audits).toHaveLength(2);
    });
  });

  describe('GET /api/recruitment', () => {
    it('pagina por cursor, filtra por tipo e não mistura organizações; cursor adulterado → 400', async () => {
      const seen = new Set<string>();
      let url: string | null = '/api/recruitment?limit=2';
      let pages = 0;
      while (url) {
        const res = await send(viewer, 'GET', url);
        expect(res.statusCode, res.body).toBe(200);
        expect(res.headers['cache-control']).toBe('private, no-store');
        const page = json<ListBody>(res);
        expect(page.items.length).toBeLessThanOrEqual(2);
        for (const i of page.items) seen.add(`${i.kind}:${i.id}`);
        url = page.nextCursor ? `/api/recruitment?limit=2&cursor=${page.nextCursor}` : null;
        pages++;
      }
      const all = await list(viewer, '?limit=100');
      expect(seen.size).toBe(all.items.length);
      expect(pages).toBe(Math.ceil(all.items.length / 2));
      expect(all.items.some((i) => i.kind === 'settings')).toBe(false);
      expect(new Set(all.items.map((i) => i.kind))).toEqual(new Set(['candidate', 'assessment', 'selection', 'run']));

      expect((await list(otherOwner, '?kind=assessment')).items).toEqual([]);
      expect((await send(viewer, 'GET', '/api/recruitment?cursor=abc')).statusCode).toBe(400);
      expect((await send(viewer, 'GET', '/api/recruitment?kind=settings')).statusCode).toBe(400);
      expect((await send(viewer, 'GET', '/api/recruitment?limit=101')).statusCode).toBe(400);
    });

    it('catálogo de questionários', async () => {
      const res = await send(viewer, 'GET', '/api/recruitment/questionnaires');
      expect(json<{ items: { id: string }[] }>(res).items.map((q) => q.id)).toEqual(['manutencao', 'instalacao', 'aux_instalacao', 'adm_olinda', 'adm_paiva', 'supervisor', 'financeiro']);
    });
  });

  describe('triagem (RF-62 a RF-64, RN-54)', () => {
    type Triage = { id: string; name: string; score: number; distanceGroup: number; reviewStatus: string; revision: number };
    type TriageBody = { items: Triage[]; nextCursor: string | null };
    let tri: Browser;
    const ids = new Map<string, string>();
    const triage = async (query = '', b: Browser = tri) => {
      const res = await send(b, 'GET', `/api/recruitment/candidates${query}`);
      expect(res.statusCode, res.body).toBe(200);
      return json<TriageBody>(res);
    };
    const names = async (query = '') => (await triage(query)).items.map((c) => c.name);

    beforeAll(async () => {
      // Organização própria: os outros blocos deste arquivo gravam candidatos na organização da `owner`.
      tri = await accept((await seedOwner(ctx, 'dona-triagem@empresa.invalid')).token);
      const key = (await seedServiceAccount(ctx, tri.organizationId, ['recruitment:import'], 'Robô da triagem')).key;
      const imported = await asService(
        key,
        'POST',
        '/api/recruitment/import',
        robotBatch([
          candidate('a', { name: 'Ana', stability: 1, operations: 3, education: null }),
          candidate('b', { name: 'Bruno', stability: 0, operations: 1, education: 2 }),
          candidate('c', { name: 'Carla', stability: 1, operations: 2, education: 1 }),
          candidate('d', { name: 'Davi', stability: 1, operations: 3, education: 2 }),
          candidate('e', { name: 'Caio', stability: 1, operations: 2, education: 1 }),
        ]),
      );
      expect(imported.statusCode, imported.body).toBe(200);
      expect((await asService(key, 'POST', '/api/recruitment/import', robotBatch([candidate('x', { name: 'Xavier' })], 'outra-selecao'))).statusCode).toBe(200);
      for (const c of (await triage('?limit=100')).items) ids.set(c.name, c.id);
      for (const [name, km] of [['Ana', 4], ['Bruno', 10], ['Davi', 25]] as const) {
        const res = await send(tri, 'PATCH', `/api/recruitment/candidates/${ids.get(name)}`, { revision: 1, distance: { Olinda: km }, distanceEvidence: { Olinda: 'Rota fictícia, 01/12/2026' } });
        expect(res.statusCode, res.body).toBe(200);
      }
    });

    it('ordem da RN-54 calculada no banco: grupo de distância, pontuação e nome', async () => {
      const page = await triage('?selection=selecao-2026-11');
      expect(page.items.map((c) => [c.name, c.distanceGroup, c.score])).toEqual([
        ['Ana', 0, 85],
        ['Bruno', 0, 30],
        ['Caio', 1, 80],
        ['Carla', 1, 80],
        ['Davi', 2, 100],
      ]);
      expect(await names('?selection=selecao-2026-11&base=Paiva')).toEqual(['Davi', 'Ana', 'Caio', 'Carla', 'Bruno']);
      // Xavier tem 80 e entra no empate do grupo 1, pelo nome.
      expect(await names()).toEqual(['Ana', 'Bruno', 'Caio', 'Carla', 'Xavier', 'Davi']);
    });

    it('critérios e etapa vão à API', async () => {
      const sel = '?selection=selecao-2026-11';
      expect(await names(`${sel}&criterion=near`)).toEqual(['Ana', 'Bruno']);
      expect(await names(`${sel}&criterion=pending`)).toEqual(['Caio', 'Carla']);
      expect(await names(`${sel}&criterion=far`)).toEqual(['Davi']);
      expect(await names(`${sel}&criterion=stable`)).toEqual(['Ana', 'Caio', 'Carla', 'Davi']);
      const res = await send(tri, 'PATCH', `/api/recruitment/candidates/${ids.get('Carla')}`, { revision: 1, reviewStatus: 'Entrevistar' });
      expect(res.statusCode, res.body).toBe(200);
      expect(await names(`${sel}&reviewStatus=Entrevistar`)).toEqual(['Carla']);
      expect(await names('?selection=selecao-inexistente')).toEqual([]);
    });

    it('RF-65: busca no corpo por nome, local, resumo e e-mail, sem acentos, com os filtros e a ordem da triagem', async () => {
      // Organização própria: os candidatos da busca não entram nas contagens dos outros testes.
      const hr = await accept((await seedOwner(ctx, 'dona-busca@empresa.invalid')).token);
      const key = (await seedServiceAccount(ctx, hr.organizationId, ['recruitment:import'], 'Robô da busca')).key;
      const batch = robotBatch(
        [
          candidate('s1', { name: 'João Araújo', location: 'Jardim Atlântico', summary: 'Manutenção de elevadores', email: 'joao.busca@candidato.invalid', stability: 0, operations: 1, education: null }),
          candidate('s2', { name: 'Maria 100%', location: 'Casa Caiada', summary: 'Auxiliar de manutencao predial', email: 'maria.busca@candidato.invalid', stability: 1, operations: 3, education: null, text: 'Segredo do currículo' }),
        ],
        'selecao-busca',
      );
      expect((await asService(key, 'POST', '/api/recruitment/import', batch)).statusCode).toBe(200);
      const search = async (body: Record<string, unknown>, b: Browser = hr) => {
        const res = await send(b, 'POST', '/api/recruitment/candidates/search', body);
        expect(res.statusCode, res.body).toBe(200);
        return json<TriageBody>(res);
      };
      const found = async (body: Record<string, unknown>, b: Browser = hr) => (await search(body, b)).items.map((c) => c.name);

      expect(await found({ q: 'JOAO' })).toEqual(['João Araújo']);
      expect(await found({ q: 'jardim atlantico' })).toEqual(['João Araújo']);
      expect(await found({ q: 'maria.busca@' })).toEqual(['Maria 100%']);
      expect(await found({ q: '100%' })).toEqual(['Maria 100%']);
      // Mesma ordem da triagem (pontuação), e não a de cadastro.
      expect(await found({ q: 'manutenção', selection: 'selecao-busca' })).toEqual(['Maria 100%', 'João Araújo']);
      expect(await found({ q: 'manutenção', selection: 'selecao-busca', criterion: 'stable' })).toEqual(['Maria 100%']);
      expect(await found({ q: 'joao', reviewStatus: 'Entrevistar' })).toEqual([]);
      // O texto do currículo fica de fora.
      expect(await found({ q: 'Segredo do currículo' })).toEqual([]);

      const first = await search({ q: 'manutenção', selection: 'selecao-busca', limit: 1 });
      expect(first.items.map((c) => c.name)).toEqual(['Maria 100%']);
      expect(Buffer.from(first.nextCursor!, 'base64url').toString()).not.toMatch(/manuten|Maria/i);
      expect(await found({ q: 'manutenção', selection: 'selecao-busca', limit: 1, cursor: first.nextCursor })).toEqual(['João Araújo']);

      // Outra organização não acha; entradas inválidas → 400.
      expect(await found({ q: 'joao' }, owner)).toEqual([]);
      for (const body of [{}, { q: '   ' }, { q: 'x'.repeat(121) }, { q: 'joao', outro: 1 }, { q: 'joao', cursor: 'adulterado' }]) {
        expect((await send(hr, 'POST', '/api/recruitment/candidates/search', body)).statusCode, JSON.stringify(body)).toBe(400);
      }
    });

    it('RF-65: 401 sem sessão, 403 sem o escopo ou sem CSRF; recruitment:view basta', async () => {
      const url = '/api/recruitment/candidates/search';
      expect((await send(null, 'POST', url, { q: 'joao' })).statusCode).toBe(401);
      const outsider = await member('fora-busca@empresa.invalid', { customers: 'edit' });
      expect((await send(outsider, 'POST', url, { q: 'joao' })).statusCode).toBe(403);
      const reader = await member('leitura-busca@empresa.invalid', { recruitment: 'view' });
      expect((await send(reader, 'POST', url, { q: 'joao' })).statusCode).toBe(200);
      expect((await send({ ...reader, csrf: 'invalido' }, 'POST', url, { q: 'joao' })).statusCode).toBe(403);
    });

    it('pagina por posição sem repetir; o cursor não leva dado do candidato; entradas inválidas → 400', async () => {
      const seen: string[] = [];
      let url: string | null = '/api/recruitment/candidates?limit=2';
      while (url) {
        const res = await send(tri, 'GET', url);
        expect(res.statusCode, res.body).toBe(200);
        const page = json<TriageBody>(res);
        seen.push(...page.items.map((c) => c.name));
        url = page.nextCursor ? `/api/recruitment/candidates?limit=2&cursor=${page.nextCursor}` : null;
        if (page.nextCursor) expect(Buffer.from(page.nextCursor, 'base64url').toString('utf8')).toMatch(/^\["p","\d+"\]$/);
      }
      expect(seen).toEqual(['Ana', 'Bruno', 'Caio', 'Carla', 'Xavier', 'Davi']);
      for (const query of ['cursor=abc', 'base=Recife', 'criterion=perto', 'reviewStatus=Aprovado', 'limit=101', 'selection=com%20espa%C3%A7o']) {
        expect((await send(tri, 'GET', `/api/recruitment/candidates?${query}`)).statusCode, query).toBe(400);
      }
    });

    it('resumo da seleção, com as distâncias pendentes até a base', async () => {
      const summary = async (query: string) => json(await send(tri, 'GET', `/api/recruitment/candidates/summary${query}`));
      expect(await summary('?selection=selecao-2026-11')).toEqual({ total: 5, stable: 4, directOperations: 2, distancePending: 2 });
      expect(await summary('?selection=selecao-2026-11&base=Paiva')).toMatchObject({ distancePending: 5 });
      expect(await summary('')).toMatchObject({ total: 6 });
    });

    it('um candidato, com a base pedida; outra organização recebe 404', async () => {
      const res = await send(tri, 'GET', `/api/recruitment/candidates/${ids.get('Ana')}?base=Paiva`);
      expect(json(res)).toMatchObject({ name: 'Ana', score: 85, distanceGroup: 1, revision: 2 });
      const other = await send(otherOwner, 'GET', `/api/recruitment/candidates/${ids.get('Ana')}`);
      expect(other.statusCode).toBe(404);
      expect(json<ErrorBody>(other).error.message).toBe('Candidato não encontrado.');
      expect((await send(tri, 'GET', '/api/recruitment/candidates/nao-e-uuid')).statusCode).toBe(400);
    });

    it('CSV com os filtros da tela, auditado sem dado pessoal; outra organização não vê os candidatos', async () => {
      const res = await send(tri, 'GET', '/api/recruitment/candidates/export.csv?selection=selecao-2026-11&criterion=near');
      expect(res.statusCode, res.body).toBe(200);
      expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(res.headers['content-disposition']).toBe('attachment; filename="zartic-recrutamento-olinda.csv"');
      const lines = res.body.replace(/^\uFEFF/, '').split('\r\n');
      expect(lines.map((l) => l.split(';')[0])).toEqual(['"Nome"', '"Ana"', '"Bruno"']);
      expect(res.body).not.toContain('exemplo.invalid');

      const [audit] = await ctx.db.db.select().from(auditLog).where(and(eq(auditLog.action, 'recruitment.candidates_exported'), eq(auditLog.organizationId, tri.organizationId)));
      expect(audit).toMatchObject({ entityType: 'recruitment_candidate', after: { rows: 2, base: 'Olinda', criterion: 'near', selection: 'selecao-2026-11' } });
      expect(JSON.stringify(audit)).not.toMatch(/Ana|Bruno|Fictício/);

      const other = await send(otherOwner, 'GET', '/api/recruitment/candidates/export.csv');
      expect(other.body).not.toMatch(/Ana|Bruno/);
      expect((await triage('', otherOwner)).items.map((c) => c.name)).not.toContain('Ana');
    });

    it('avaliações por vaga, em ordem de vaga e nome; 404 de outra organização', async () => {
      const imported = await send(tri, 'POST', '/api/recruitment/questionnaires/import', { responses: [roleResponse('supervisor', 'Zélia'), roleResponse('manutencao', 'Mateus'), roleResponse('manutencao', 'Lia')] });
      expect(imported.statusCode, imported.body).toBe(200);
      const list = async (query: string) => json<{ items: { name: string; role: string }[]; nextCursor: string | null }>(await send(tri, 'GET', `/api/recruitment/assessments${query}`));
      expect((await list('')).items.map((a) => [a.role, a.name])).toEqual([['manutencao', 'Lia'], ['manutencao', 'Mateus'], ['supervisor', 'Zélia']]);
      expect((await list('?role=supervisor')).items.map((a) => a.name)).toEqual(['Zélia']);
      const first = await list('?role=manutencao&limit=1');
      expect((await list(`?role=manutencao&limit=1&cursor=${first.nextCursor}`)).items.map((a) => a.name)).toEqual(['Mateus']);
      expect((await send(tri, 'GET', '/api/recruitment/assessments?role=com%20espa%C3%A7o')).statusCode).toBe(400);

      const id = json<{ ids: string[] }>(imported).ids[0];
      expect(json(await send(tri, 'GET', `/api/recruitment/assessments/${id}`))).toMatchObject({ id, name: 'Zélia' });
      expect((await send(otherOwner, 'GET', `/api/recruitment/assessments/${id}`)).statusCode).toBe(404);
      expect((await send(outsider, 'GET', `/api/recruitment/assessments/${id}`)).statusCode).toBe(403);
      expect((await send(null, 'GET', `/api/recruitment/candidates/${ids.get('Ana')}`)).statusCode).toBe(401);
    });
  });

  it('/docs/json documenta as rotas; a importação aceita só a chave de serviço', async () => {
    const doc = json<OpenApi>(await ctx.app.inject({ method: 'GET', url: '/docs/json' }));
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/api/recruitment',
        '/api/recruitment/questionnaires',
        '/api/recruitment/candidates',
        '/api/recruitment/candidates/{id}',
        '/api/recruitment/candidates/summary',
        '/api/recruitment/candidates/export.csv',
        '/api/recruitment/assessments',
        '/api/recruitment/assessments/{id}',
        '/api/recruitment/questionnaires/import',
        '/api/recruitment/assessments/{id}/review',
        '/api/recruitment/settings',
        '/api/recruitment/import',
      ]),
    );
    expect(doc.paths['/api/recruitment/import']?.post?.security).toEqual([{ serviceKey: ['recruitment:import'] }]);
    expect(doc.paths['/api/recruitment/candidates']?.post?.security).toEqual([{ cookieAuth: [], csrfToken: [] }]);
  });
});
