import { beforeEach, describe, expect, it } from 'vitest';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { FakeAuthUnitOfWork } from '../../../test/fakes/auth-uow.js';
import { fakeHasher, type FakeHasher } from '../../../test/fakes/hasher.js';
import { CacheKeys, MemoryCache } from '../../infra/cache/cache.js';
import { createAccessTokenService, sha256 } from '../../infra/crypto/tokens.js';
import { AppError } from '../../shared/errors.js';
import { allScopes } from '../access/permissions.js';
import { AuthService, defaultAuthPolicy } from './auth.service.js';

const ORG = '00000000-0000-4000-8000-00000000000a';
const USER = '00000000-0000-4000-8000-000000000001';
const EMAIL = 'ana@empresa.invalid';
const PASSWORD = 'correta-horse-battery';
const client = { ip: '203.0.113.10', userAgent: 'vitest' };

const policy = { ...defaultAuthPolicy, accessTtlSeconds: 900, refreshTtlSeconds: 14 * 86_400, sessionMaxTtlSeconds: 30 * 86_400 };

async function expectAppError(promise: Promise<unknown>, code: string, status?: number) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (status) expect((error as AppError).statusCode).toBe(status);
  return error as AppError;
}

describe('AuthService', () => {
  let clock: FakeClock;
  let uow: FakeAuthUnitOfWork;
  let hasher: FakeHasher;
  let cache: MemoryCache;
  let service: AuthService;

  beforeEach(async () => {
    clock = fakeClock();
    uow = new FakeAuthUnitOfWork();
    hasher = fakeHasher();
    cache = new MemoryCache(() => clock().getTime());
    const tokens = createAccessTokenService({ secret: 's'.repeat(48), issuer: 'test', ttlSeconds: policy.accessTtlSeconds, clock });
    service = new AuthService(uow, hasher, tokens, cache, policy, clock);
    uow.addUser({ id: USER, email: EMAIL, passwordHash: await hasher.hash(PASSWORD) });
  });

  describe('login', () => {
    it('autentica, grava o refresh só como hash e audita auth.login', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);

      expect(session.user).toMatchObject({ id: USER, organizationId: ORG, email: EMAIL, role: 'member' });
      expect(session.accessExpiresAt).toEqual(new Date(clock().getTime() + 900_000));
      const stored = uow.tokensOfFamily(session.sessionId);
      expect(stored).toHaveLength(1);
      expect(stored[0]?.tokenHash).toBe(sha256(session.refreshToken));
      expect(stored[0]?.tokenHash).not.toBe(session.refreshToken);
      expect(uow.audit.at(-1)?.entry.action).toBe('auth.login');
      expect(uow.state.users.get(USER)?.lastLoginAt).toEqual(clock());
    });

    it('normaliza o e-mail (maiúsculas e espaços)', async () => {
      await expect(service.login('  ANA@Empresa.INVALID ', PASSWORD, client)).resolves.toBeDefined();
    });

    it('e-mail inexistente: mesma mensagem, verificação falsa para igualar o tempo e auditoria', async () => {
      const err = await expectAppError(service.login('ninguem@empresa.invalid', PASSWORD, client), 'UNAUTHENTICATED', 401);
      expect(err.message).toBe('E-mail ou senha inválidos.');
      expect(hasher.dummyCalls).toBe(1);
      expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'auth.login_failed', after: { reason: 'unknown_email' } });
    });

    it('senha errada: mesma mensagem (RN-09) e incrementa o contador', async () => {
      const err = await expectAppError(service.login(EMAIL, 'senha-errada-123', client), 'UNAUTHENTICATED', 401);
      expect(err.message).toBe('E-mail ou senha inválidos.');
      expect(uow.state.users.get(USER)?.failedLoginCount).toBe(1);
      expect(uow.audit.at(-1)?.entry.action).toBe('auth.login_failed');
    });

    it('usuário convidado (sem senha) recebe a mesma mensagem genérica', async () => {
      uow.addUser({ id: '00000000-0000-4000-8000-000000000002', email: 'convidada@empresa.invalid', status: 'invited', passwordHash: null });
      const err = await expectAppError(service.login('convidada@empresa.invalid', 'qualquer-coisa', client), 'UNAUTHENTICATED');
      expect(err.message).toBe('E-mail ou senha inválidos.');
    });

    it('5 falhas bloqueiam a conta por 15 min (RNF-04), mesmo com a senha certa', async () => {
      for (let i = 0; i < 4; i++) await expectAppError(service.login(EMAIL, 'errada-000000', client), 'UNAUTHENTICATED');
      await expectAppError(service.login(EMAIL, 'errada-000000', client), 'UNAUTHENTICATED');
      expect(uow.audit.at(-1)?.entry.action).toBe('auth.account_locked');
      expect(uow.state.users.get(USER)?.lockedUntil).toEqual(new Date(clock().getTime() + 15 * 60_000));

      await expectAppError(service.login(EMAIL, PASSWORD, client), 'RATE_LIMITED', 429);

      clock.advanceSeconds(15 * 60 + 1);
      await expect(service.login(EMAIL, PASSWORD, client)).resolves.toBeDefined();
      expect(uow.state.users.get(USER)?.failedLoginCount).toBe(0);
    });

    it('usuário suspenso com a senha certa → 403', async () => {
      uow.state.users.get(USER)!.status = 'suspended';
      await expectAppError(service.login(EMAIL, PASSWORD, client), 'FORBIDDEN', 403);
    });

    it('a tentativa é reservada antes de conferir a senha: na 5ª, a senha certa ainda entra e zera o contador', async () => {
      for (let i = 0; i < 4; i++) await expectAppError(service.login(EMAIL, 'errada-000000', client), 'UNAUTHENTICATED');
      expect(uow.state.users.get(USER)?.failedLoginCount).toBe(4);
      await expect(service.login(EMAIL, PASSWORD, client)).resolves.toBeDefined();
      expect(uow.state.users.get(USER)).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
    });

    it('senha certa de usuário suspenso não conta como falha', async () => {
      await expectAppError(service.login(EMAIL, 'errada-000000', client), 'UNAUTHENTICATED');
      uow.state.users.get(USER)!.status = 'suspended';
      await expectAppError(service.login(EMAIL, PASSWORD, client), 'FORBIDDEN', 403);
      expect(uow.state.users.get(USER)).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
    });

    it('bloqueio expirado: a próxima falha volta a bloquear (o contador só zera com a senha certa)', async () => {
      for (let i = 0; i < 5; i++) await expectAppError(service.login(EMAIL, 'errada-000000', client), 'UNAUTHENTICATED');
      clock.advanceSeconds(15 * 60 + 1);
      await expectAppError(service.login(EMAIL, 'errada-000000', client), 'UNAUTHENTICATED');
      expect(uow.audit.at(-1)?.entry.action).toBe('auth.account_locked');
      await expectAppError(service.login(EMAIL, PASSWORD, client), 'RATE_LIMITED', 429);
    });

    it('refaz o hash quando os parâmetros do argon2 mudaram', async () => {
      hasher.rehashNeeded = true;
      uow.state.users.get(USER)!.passwordHash = await hasher.hash(PASSWORD);
      hasher.hash = async (plain) => `rehashed$${plain}`;
      await service.login(EMAIL, PASSWORD, client);
      expect(uow.state.users.get(USER)?.passwordHash).toBe(`rehashed$${PASSWORD}`);
    });
  });

  describe('refresh', () => {
    it('rotaciona: o token usado é revogado como "rotated" e um novo é emitido na mesma família', async () => {
      const first = await service.login(EMAIL, PASSWORD, client);
      clock.advanceSeconds(60);
      const second = await service.refresh(first.refreshToken, client);

      expect(second.sessionId).toBe(first.sessionId);
      expect(second.refreshToken).not.toBe(first.refreshToken);
      const family = uow.tokensOfFamily(first.sessionId);
      const old = family.find((t) => t.tokenHash === sha256(first.refreshToken));
      const current = family.find((t) => t.tokenHash === sha256(second.refreshToken));
      expect(old).toMatchObject({ revokedReason: 'rotated', replacedById: current?.id });
      expect(current?.revokedAt).toBeNull();
      // Deslizante: nova validade a partir de agora, respeitando o teto da sessão.
      expect(current?.expiresAt).toEqual(new Date(clock().getTime() + policy.refreshTtlSeconds * 1000));
      expect(current?.sessionExpiresAt).toEqual(old?.sessionExpiresAt);
    });

    it('reuso de token rotacionado fora da janela revoga a família, audita e derruba o access token (RN-08)', async () => {
      const first = await service.login(EMAIL, PASSWORD, client);
      const second = await service.refresh(first.refreshToken, client);
      clock.advanceSeconds(policy.rotationGraceSeconds + 1);

      await expectAppError(service.refresh(first.refreshToken, client), 'SESSION_REVOKED', 401);

      expect(uow.tokensOfFamily(first.sessionId).every((t) => t.revokedAt !== null)).toBe(true);
      expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'auth.refresh_reuse_detected', entityId: first.sessionId });
      expect(uow.audit.at(-1)?.actor).toMatchObject({ kind: 'anonymous', userId: USER, organizationId: ORG });
      await expectAppError(service.refresh(second.refreshToken, client), 'SESSION_REVOKED');
      await expectAppError(service.authenticateAccessToken(second.accessToken), 'SESSION_REVOKED');
    });

    it('reuso dentro da janela de 10 s é corrida entre abas: 409 refresh_race, sem revogar', async () => {
      const first = await service.login(EMAIL, PASSWORD, client);
      const second = await service.refresh(first.refreshToken, client);
      clock.advanceSeconds(policy.rotationGraceSeconds);

      const err = await expectAppError(service.refresh(first.refreshToken, client), 'CONFLICT', 409);
      expect(err.details).toEqual({ reason: 'refresh_race' });
      await expect(service.refresh(second.refreshToken, client)).resolves.toBeDefined();
    });

    it('token revogado por logout não é tratado como roubo', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      await service.logout(session.refreshToken);
      const before = uow.audit.length;
      clock.advanceSeconds(60);
      await expectAppError(service.refresh(session.refreshToken, client), 'SESSION_REVOKED');
      expect(uow.audit.length).toBe(before);
    });

    it('sem cookie ou com token desconhecido → 401 UNAUTHENTICATED', async () => {
      await expectAppError(service.refresh(undefined, client), 'UNAUTHENTICATED');
      await expectAppError(service.refresh('desconhecido', client), 'UNAUTHENTICATED');
    });

    it('refresh expirado (14 dias sem uso) → SESSION_REVOKED', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      clock.advanceSeconds(policy.refreshTtlSeconds + 1);
      await expectAppError(service.refresh(session.refreshToken, client), 'SESSION_REVOKED');
    });

    it('respeita o teto absoluto de 30 dias mesmo com renovações', async () => {
      let session = await service.login(EMAIL, PASSWORD, client);
      for (let day = 0; day < 29; day++) {
        clock.advanceSeconds(86_400);
        session = await service.refresh(session.refreshToken, client);
      }
      const current = uow.tokensOfFamily(session.sessionId).find((t) => t.tokenHash === sha256(session.refreshToken));
      expect(current?.expiresAt).toEqual(current?.sessionExpiresAt);
      clock.advanceSeconds(86_400 + 1);
      await expectAppError(service.refresh(session.refreshToken, client), 'SESSION_REVOKED');
    });

    it('usuário suspenso: revoga a família e responde SESSION_REVOKED', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      uow.state.users.get(USER)!.status = 'suspended';
      await expectAppError(service.refresh(session.refreshToken, client), 'SESSION_REVOKED');
      expect(uow.tokensOfFamily(session.sessionId).every((t) => t.revokedReason === 'user_suspended')).toBe(true);
    });
  });

  describe('authenticateAccessToken', () => {
    it('devolve o principal com os escopos da matriz', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      const principal = await service.authenticateAccessToken(session.accessToken);
      expect(principal).toMatchObject({ kind: 'user', userId: USER, organizationId: ORG, sessionId: session.sessionId });
      expect([...principal.scopes].sort()).toEqual(['articles:view', 'customers:view', 'home:view', 'records:edit', 'records:view', 'reports:edit', 'reports:view']);
    });

    it('proprietário recebe todos os escopos de usuário', async () => {
      uow.state.users.get(USER)!.role = 'owner';
      const session = await service.login(EMAIL, PASSWORD, client);
      const principal = await service.authenticateAccessToken(session.accessToken);
      expect([...principal.scopes].sort()).toEqual(allScopes.filter((s) => s !== 'recruitment:import').sort());
    });

    it('permission_version divergente → TOKEN_EXPIRED; o refresh emite token válido (RN-07)', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      uow.state.users.get(USER)!.permissionVersion += 1;
      await cache.del(CacheKeys.principal(USER)); // o escritor invalida o cache (B01)

      await expectAppError(service.authenticateAccessToken(session.accessToken), 'TOKEN_EXPIRED', 401);
      const renewed = await service.refresh(session.refreshToken, client);
      await expect(service.authenticateAccessToken(renewed.accessToken)).resolves.toMatchObject({ userId: USER });
    });

    it('usuário suspenso → SESSION_REVOKED', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      uow.state.users.get(USER)!.status = 'suspended';
      await cache.del(CacheKeys.principal(USER));
      await expectAppError(service.authenticateAccessToken(session.accessToken), 'SESSION_REVOKED');
    });

    it('access expirado → TOKEN_EXPIRED; token adulterado → UNAUTHENTICATED', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      await expectAppError(service.authenticateAccessToken(`${session.accessToken}x`), 'UNAUTHENTICATED');
      clock.advanceSeconds(policy.accessTtlSeconds + 1);
      await expectAppError(service.authenticateAccessToken(session.accessToken), 'TOKEN_EXPIRED');
    });

    it('usa o cache do principal por 60 s', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      await service.authenticateAccessToken(session.accessToken);
      uow.state.users.get(USER)!.name = 'Nome Novo';
      expect((await service.authenticateAccessToken(session.accessToken)).name).toBe('Usuária Teste');
      clock.advanceSeconds(61);
      expect((await service.authenticateAccessToken(session.accessToken)).name).toBe('Nome Novo');
    });
  });

  describe('logout', () => {
    it('revoga a família, marca a sessão no cache e audita com a organização', async () => {
      const session = await service.login(EMAIL, PASSWORD, client);
      await service.logout(session.refreshToken);
      expect(uow.tokensOfFamily(session.sessionId).every((t) => t.revokedReason === 'logout')).toBe(true);
      expect(await cache.get(CacheKeys.revokedSession(session.sessionId))).toBe(true);
      expect(uow.audit.at(-1)).toMatchObject({ entry: { action: 'auth.logout' }, actor: { organizationId: ORG } });
      await expectAppError(service.authenticateAccessToken(session.accessToken), 'SESSION_REVOKED');
    });

    it('sem token é um no-op', async () => {
      await expect(service.logout(undefined)).resolves.toBeUndefined();
      expect(uow.transactions).toBe(0);
    });
  });

  describe('changePassword (RF-08)', () => {
    const NEW_PASSWORD = 'nova-frase-bem-longa';
    let current: Awaited<ReturnType<AuthService['login']>>;
    let other: Awaited<ReturnType<AuthService['login']>>;
    const principalOf = async (s: typeof current) => service.authenticateAccessToken(s.accessToken);
    const fieldOf = (err: AppError) => (err.details as { fields: { field: string }[] }).fields[0]?.field;

    beforeEach(async () => {
      current = await service.login(EMAIL, PASSWORD, client);
      other = await service.login(EMAIL, PASSWORD, client);
    });

    it('troca a senha, mantém a sessão atual, revoga as outras e audita', async () => {
      const auditBefore = uow.audit.length;
      await service.changePassword(await principalOf(current), { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

      expect(uow.state.users.get(USER)).toMatchObject({ passwordHash: `fake$${NEW_PASSWORD}`, failedLoginCount: 0, permissionVersion: 1 });
      await expect(service.authenticateAccessToken(current.accessToken)).resolves.toMatchObject({ userId: USER });
      await expect(service.refresh(current.refreshToken, client)).resolves.toMatchObject({ sessionId: current.sessionId });
      await expectAppError(service.authenticateAccessToken(other.accessToken), 'SESSION_REVOKED');
      await expectAppError(service.refresh(other.refreshToken, client), 'SESSION_REVOKED');
      expect(uow.tokensOfFamily(other.sessionId).every((t) => t.revokedReason === 'password_changed')).toBe(true);

      expect(uow.audit.slice(auditBefore).map((a) => a.entry)).toEqual([
        expect.objectContaining({ action: 'auth.password_changed', entityId: USER, after: { revokedSessions: 1 } }),
      ]);
      expect(JSON.stringify(uow.audit)).not.toContain(NEW_PASSWORD);
      await expectAppError(service.login(EMAIL, PASSWORD, client), 'UNAUTHENTICATED');
      await expect(service.login(EMAIL, NEW_PASSWORD, client)).resolves.toMatchObject({ user: { id: USER } });
    });

    it('senha atual errada → 400 em body.currentPassword, conta como falha e audita', async () => {
      const err = await expectAppError(
        service.changePassword(await principalOf(current), { currentPassword: 'senha-que-nao-e-a-certa', newPassword: NEW_PASSWORD }),
        'VALIDATION_ERROR',
        400,
      );
      expect(fieldOf(err)).toBe('body.currentPassword');
      expect(uow.state.users.get(USER)).toMatchObject({ passwordHash: `fake$${PASSWORD}`, failedLoginCount: 1 });
      expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'auth.password_change_failed', after: { failedLoginCount: 1 } });
      await expect(service.authenticateAccessToken(other.accessToken)).resolves.toMatchObject({ userId: USER });
    });

    it('5 falhas bloqueiam a conta (RNF-04): 429 aqui e no login, mesmo com a senha certa', async () => {
      const principal = await principalOf(current);
      for (let i = 0; i < 5; i++) {
        await expectAppError(service.changePassword(principal, { currentPassword: `errada-numero-${i}-x`, newPassword: NEW_PASSWORD }), 'VALIDATION_ERROR');
      }
      expect(uow.audit.at(-1)?.entry.action).toBe('auth.account_locked');
      await expectAppError(service.changePassword(principal, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }), 'RATE_LIMITED', 429);
      await expectAppError(service.login(EMAIL, PASSWORD, client), 'RATE_LIMITED', 429);
    });

    it('senha nova fraca, com o e-mail ou igual à atual → 400 em body.newPassword, sem contar falha', async () => {
      const principal = await principalOf(current);
      for (const newPassword of ['curta', 'Senha@2026', 'minha ana@empresa.invalid', PASSWORD]) {
        const err = await expectAppError(service.changePassword(principal, { currentPassword: PASSWORD, newPassword }), 'VALIDATION_ERROR');
        expect(fieldOf(err)).toBe('body.newPassword');
      }
      expect(uow.state.users.get(USER)).toMatchObject({ passwordHash: `fake$${PASSWORD}`, failedLoginCount: 0 });
    });

    it('usuário suspenso entre a autenticação e a troca → SESSION_REVOKED, nada muda', async () => {
      const principal = await principalOf(current);
      uow.state.users.get(USER)!.status = 'suspended';
      await expectAppError(service.changePassword(principal, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }), 'SESSION_REVOKED', 401);
      expect(uow.state.users.get(USER)?.passwordHash).toBe(`fake$${PASSWORD}`);
    });
  });

  describe('acceptInvitation', () => {
    const INVITED = '00000000-0000-4000-8000-000000000003';
    const TOKEN = 'convite-token-de-teste-com-entropia-suficiente';
    beforeEach(() => {
      uow.addUser({ id: INVITED, email: 'novo.colaborador@empresa.invalid', status: 'invited', passwordHash: null });
      uow.addInvitation({ id: 'inv-1', userId: INVITED, tokenHash: sha256(TOKEN), expiresAt: new Date(clock().getTime() + 72 * 3_600_000), acceptedAt: null, revokedAt: null });
    });

    it('define a senha, ativa a conta, abre a sessão, audita e invalida o cache', async () => {
      await cache.set(CacheKeys.principal(INVITED), { stale: true }, 60);
      const session = await service.acceptInvitation(TOKEN, 'uma-senha-bem-forte', client);

      const user = uow.state.users.get(INVITED);
      expect(user).toMatchObject({ status: 'active', passwordHash: 'fake$uma-senha-bem-forte', permissionVersion: 2 });
      expect(session.user.id).toBe(INVITED);
      expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'user.invitation_accepted', before: { status: 'invited' }, after: { status: 'active' } });
      expect(await cache.get(CacheKeys.principal(INVITED))).toBeUndefined();
      await expect(service.authenticateAccessToken(session.accessToken)).resolves.toMatchObject({ userId: INVITED });
    });

    it('convite usado não vale de novo', async () => {
      await service.acceptInvitation(TOKEN, 'uma-senha-bem-forte', client);
      await expectAppError(service.acceptInvitation(TOKEN, 'outra-senha-forte', client), 'VALIDATION_ERROR', 400);
    });

    it('convite expirado ou desconhecido → 400', async () => {
      await expectAppError(service.acceptInvitation('token-que-nao-existe-em-lugar-nenhum', 'uma-senha-bem-forte', client), 'VALIDATION_ERROR');
      clock.advanceSeconds(72 * 3600 + 1);
      await expectAppError(service.acceptInvitation(TOKEN, 'uma-senha-bem-forte', client), 'VALIDATION_ERROR');
    });

    describe('link de redefinição para usuário ativo (RF-15)', () => {
      const RESET = 'link-de-redefinicao-com-entropia-suficiente';
      const NEW_PASSWORD = 'nova-frase-bem-longa';
      beforeEach(() => {
        uow.addInvitation({ id: 'inv-reset', userId: USER, tokenHash: sha256(RESET), expiresAt: new Date(clock().getTime() + 72 * 3_600_000), acceptedAt: null, revokedAt: null });
      });

      it('troca a senha, zera o bloqueio, encerra todas as sessões abertas e abre uma nova', async () => {
        const tab1 = await service.login(EMAIL, PASSWORD, client);
        const tab2 = await service.login(EMAIL, PASSWORD, client);
        Object.assign(uow.state.users.get(USER)!, { failedLoginCount: 5, lockedUntil: new Date(clock().getTime() + 900_000) });
        await cache.set(CacheKeys.principal(USER), { stale: true }, 60);

        const session = await service.acceptInvitation(RESET, NEW_PASSWORD, client);

        expect(uow.state.users.get(USER)).toMatchObject({
          status: 'active', passwordHash: `fake$${NEW_PASSWORD}`, permissionVersion: 2, failedLoginCount: 0, lockedUntil: null,
        });
        for (const old of [tab1, tab2]) {
          expect(uow.tokensOfFamily(old.sessionId).every((t) => t.revokedReason === 'password_changed')).toBe(true);
          await expectAppError(service.authenticateAccessToken(old.accessToken), 'SESSION_REVOKED');
          await expectAppError(service.refresh(old.refreshToken, client), 'SESSION_REVOKED');
        }
        await expect(service.authenticateAccessToken(session.accessToken)).resolves.toMatchObject({ userId: USER });
        expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'user.password_reset', entityId: USER, after: { revokedSessions: 2 } });
        expect(JSON.stringify(uow.audit)).not.toContain(NEW_PASSWORD);

        await expectAppError(service.login(EMAIL, PASSWORD, client), 'UNAUTHENTICATED');
        await expect(service.login(EMAIL, NEW_PASSWORD, client)).resolves.toMatchObject({ user: { id: USER } });
      });

      it('a senha atual continua valendo até o link ser usado', async () => {
        await expect(service.login(EMAIL, PASSWORD, client)).resolves.toMatchObject({ user: { id: USER } });
      });

      it('usuário suspenso não usa o link → 400, nada muda', async () => {
        uow.state.users.get(USER)!.status = 'suspended';
        await expectAppError(service.acceptInvitation(RESET, NEW_PASSWORD, client), 'VALIDATION_ERROR', 400);
        expect(uow.state.users.get(USER)).toMatchObject({ status: 'suspended', passwordHash: `fake$${PASSWORD}` });
        expect(uow.state.invitations.get('inv-reset')?.acceptedAt).toBeNull();
      });

      it('aplica a mesma política de senha do primeiro acesso', async () => {
        const err = await expectAppError(service.acceptInvitation(RESET, 'minha ana@empresa.invalid', client), 'VALIDATION_ERROR');
        expect(err.message).toContain('e-mail');
        expect(uow.state.users.get(USER)?.passwordHash).toBe(`fake$${PASSWORD}`);
      });
    });

    it('senha fraca ou com o e-mail → 400 e nada é gravado', async () => {
      await expectAppError(service.acceptInvitation(TOKEN, 'curta', client), 'VALIDATION_ERROR');
      await expectAppError(service.acceptInvitation(TOKEN, '1234567890', client), 'VALIDATION_ERROR');
      const err = await expectAppError(service.acceptInvitation(TOKEN, 'novo.colaborador-2026', client), 'VALIDATION_ERROR');
      expect(err.message).toContain('e-mail');
      expect(uow.state.users.get(INVITED)?.status).toBe('invited');
      expect(uow.transactions).toBe(0);
    });
  });

  describe('authenticateServiceKey', () => {
    const SECRET = 'a'.repeat(43);
    const KEY = `zsk_abcdef123456_${SECRET}`;
    beforeEach(() => {
      uow.addServiceAccount({
        id: 'sa-1', prefix: 'abcdef123456', organizationId: ORG, name: 'Importador', keyHash: sha256(SECRET),
        scopes: ['recruitment:import', 'escopo:inexistente'], status: 'active', expiresAt: null, lastUsedAt: null,
      });
    });

    it('chave válida → principal de serviço só com escopos conhecidos; registra o uso', async () => {
      const principal = await service.authenticateServiceKey(KEY);
      expect(principal).toMatchObject({ kind: 'service', serviceAccountId: 'sa-1', organizationId: ORG });
      expect([...principal.scopes]).toEqual(['recruitment:import']);
      await Promise.resolve();
      expect(uow.state.serviceAccounts.get('sa-1')?.lastUsedAt).toEqual(clock());
    });

    it('formato inválido, segredo errado, revogada ou expirada → 401', async () => {
      await expectAppError(service.authenticateServiceKey('Bearer qualquer'), 'UNAUTHENTICATED');
      await expectAppError(service.authenticateServiceKey(`zsk_abcdef123456_${'b'.repeat(43)}`), 'UNAUTHENTICATED');
      uow.state.serviceAccounts.get('sa-1')!.expiresAt = clock();
      await expectAppError(service.authenticateServiceKey(KEY), 'UNAUTHENTICATED');
      uow.state.serviceAccounts.get('sa-1')!.expiresAt = null;
      uow.state.serviceAccounts.get('sa-1')!.status = 'revoked';
      await expectAppError(service.authenticateServiceKey(KEY), 'UNAUTHENTICATED');
    });
  });

  it('revokeAllSessions revoga todas as famílias do usuário e limpa o principal em cache', async () => {
    const a = await service.login(EMAIL, PASSWORD, client);
    const b = await service.login(EMAIL, PASSWORD, client);
    await service.revokeAllSessions(USER, 'user_suspended');
    for (const s of [a, b]) {
      expect(await cache.get(CacheKeys.revokedSession(s.sessionId))).toBe(true);
      await expectAppError(service.refresh(s.refreshToken, client), 'SESSION_REVOKED');
    }
  });
});
