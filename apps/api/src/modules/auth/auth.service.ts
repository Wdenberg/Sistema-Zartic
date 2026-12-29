import { randomUUID } from 'node:crypto';
import { CacheKeys, CacheTtl, getOrSet, type Cache } from '../../infra/cache/cache.js';
import { passwordContainsEmail, passwordSchema, type PasswordHasher } from '../../infra/crypto/password.js';
import { randomToken, safeEqual, sha256, type AccessTokenService } from '../../infra/crypto/tokens.js';
import { Errors } from '../../shared/errors.js';
import { fullPermissions, scopeSchema, scopesFromMatrix, type PermissionMatrix, type Scope } from '../access/permissions.js';
import type { ServicePrincipal, UserPrincipal } from '../access/principal.js';
import type { AuditActor } from '../audit/audit.service.js';
import type { AuthUnitOfWork, AuthUserRecord, RefreshTokenRecord } from './auth.repository.js';

export interface AuthPolicy {
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  sessionMaxTtlSeconds: number;
  maxFailedLogins: number;
  lockoutSeconds: number;
  /** Janela em que um refresh já rotacionado é tratado como corrida entre abas, não como roubo. */
  rotationGraceSeconds: number;
}

export const defaultAuthPolicy: Omit<AuthPolicy, 'accessTtlSeconds' | 'refreshTtlSeconds' | 'sessionMaxTtlSeconds'> = {
  maxFailedLogins: 5,
  lockoutSeconds: 15 * 60,
  rotationGraceSeconds: 10,
};

export interface ClientInfo {
  ip?: string | null;
  userAgent?: string | null;
}

export interface IssuedSession {
  user: PublicUser;
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  refreshExpiresAt: Date;
  sessionId: string;
}

export interface PublicUser {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  role: AuthUserRecord['role'];
  permissions: PermissionMatrix;
}

/** Snapshot cacheado do usuário — o mínimo para autorizar uma requisição. */
interface CachedPrincipal {
  userId: string;
  organizationId: string;
  name: string;
  email: string;
  role: AuthUserRecord['role'];
  status: AuthUserRecord['status'];
  permissionVersion: number;
  permissions: PermissionMatrix;
}

const INVALID_CREDENTIALS = 'E-mail ou senha inválidos.';
const INVALID_INVITATION = 'Convite inválido ou expirado. Peça um novo convite ao administrador.';
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const SERVICE_KEY_PATTERN = /^zsk_([A-Za-z0-9]{8,16})_([A-Za-z0-9_-]{32,64})$/;

export class AuthService {
  constructor(
    private readonly uow: AuthUnitOfWork,
    private readonly hasher: PasswordHasher,
    private readonly tokens: AccessTokenService,
    private readonly cache: Cache,
    private readonly policy: AuthPolicy,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  // ───────────────────────────── login ─────────────────────────────

  async login(emailInput: string, password: string, client: ClientInfo): Promise<IssuedSession> {
    const email = normalizeEmail(emailInput);
    const now = this.clock();
    const user = await this.uow.repo.findUserByEmail(email);

    if (!user || !user.passwordHash) {
      await this.hasher.dummyVerify(password);
      await this.uow.run((s) => s.audit({ kind: 'anonymous', name: email }, { action: 'auth.login_failed', entityType: 'user', after: { reason: 'unknown_email' } }));
      throw Errors.unauthenticated(INVALID_CREDENTIALS);
    }

    // RNF-04: a tentativa é reservada ANTES de conferir a senha, numa instrução atômica. Assim, N requisições
    // simultâneas não conseguem testar mais que `maxFailedLogins` senhas antes do bloqueio valer.
    const lockUntil = new Date(now.getTime() + this.policy.lockoutSeconds * 1000);
    const attempt = await this.uow.repo.reserveLoginAttempt(user.id, now, this.policy.maxFailedLogins, lockUntil);
    if (attempt === null) {
      throw Errors.rateLimited('Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.');
    }

    const valid = await this.hasher.verify(user.passwordHash, password);
    if (!valid) {
      const locked = attempt >= this.policy.maxFailedLogins;
      await this.uow.run((s) =>
        s.audit(
          { kind: 'anonymous', userId: user.id, organizationId: user.organizationId, name: user.email },
          { action: locked ? 'auth.account_locked' : 'auth.login_failed', entityType: 'user', entityId: user.id, after: { failedLoginCount: attempt } },
        ),
      );
      throw Errors.unauthenticated(INVALID_CREDENTIALS);
    }

    if (user.status !== 'active') {
      // Senha certa: a tentativa reservada não conta como falha.
      await this.uow.repo.clearLoginFailures(user.id);
      throw Errors.forbidden('Seu acesso não está ativo. Fale com o administrador Zartic.');
    }

    const rehash = this.hasher.needsRehash(user.passwordHash) ? await this.hasher.hash(password) : undefined;
    return this.uow.run(async (s) => {
      await s.repo.registerLoginSuccess(user.id, now, rehash);
      const session = await this.startSession(s.repo, user, client, now);
      await s.audit(this.userActor(user, session.sessionId), { action: 'auth.login', entityType: 'user', entityId: user.id });
      return session;
    });
  }

  // ──────────────────────────── refresh ────────────────────────────

  async refresh(rawToken: string | undefined, client: ClientInfo): Promise<IssuedSession> {
    if (!rawToken) throw Errors.unauthenticated();
    const now = this.clock();
    const current = await this.uow.repo.findRefreshTokenByHash(sha256(rawToken));
    if (!current) throw Errors.unauthenticated();

    if (current.revokedAt) {
      // RN-08 trata só de token ROTACIONADO reapresentado. Sessão encerrada por logout/suspensão não é roubo.
      if (current.revokedReason !== 'rotated') throw Errors.sessionRevoked();
      if (this.isRotationRace(current, now)) throw this.raceError();
      await this.handleReuse(current, now);
      throw Errors.sessionRevoked('Detectamos o uso de uma sessão antiga. Por segurança, entre novamente.');
    }
    if (current.expiresAt <= now || current.sessionExpiresAt <= now) throw Errors.sessionRevoked('Sua sessão expirou. Entre novamente.');

    const user = await this.uow.repo.findUserById(current.userId);
    if (!user || user.status !== 'active') {
      await this.uow.run((s) => s.repo.revokeFamily(current.familyId, 'user_suspended', now));
      await this.markSessionRevoked(current.familyId);
      throw Errors.sessionRevoked();
    }

    return this.uow.run(async (s) => {
      const nextId = randomUUID();
      const rotated = await s.repo.markRotated(current.id, nextId, now);
      if (!rotated) throw this.raceError();
      const refreshToken = randomToken();
      const refreshExpiresAt = this.refreshExpiry(now, current.sessionExpiresAt);
      await s.repo.insertRefreshToken({
        id: nextId,
        userId: user.id,
        familyId: current.familyId,
        tokenHash: sha256(refreshToken),
        expiresAt: refreshExpiresAt,
        sessionExpiresAt: current.sessionExpiresAt,
        ip: client.ip,
        userAgent: client.userAgent,
      });
      const access = await this.tokens.sign({ sub: user.id, org: user.organizationId, pv: user.permissionVersion, sid: current.familyId });
      return {
        user: this.publicUser(user),
        accessToken: access.token,
        accessExpiresAt: access.expiresAt,
        refreshToken,
        refreshExpiresAt,
        sessionId: current.familyId,
      };
    });
  }

  // ──────────────────────────── logout ─────────────────────────────

  async logout(rawToken: string | undefined, principal?: UserPrincipal): Promise<void> {
    const now = this.clock();
    const token = rawToken ? await this.uow.repo.findRefreshTokenByHash(sha256(rawToken)) : null;
    const familyId = token?.familyId ?? principal?.sessionId;
    if (!familyId) return;
    const actor = principal ?? (await this.sessionOwnerActor(token?.userId));
    await this.uow.run(async (s) => {
      await s.repo.revokeFamily(familyId, 'logout', now);
      await s.audit(actor, { action: 'auth.logout', entityType: 'session', entityId: familyId });
    });
    await this.markSessionRevoked(familyId);
  }

  // ─────────────────────── aceitar convite ─────────────────────────

  /**
   * RF-06: o convidado define a senha, a conta fica `active` e a sessão começa.
   * RF-15: o mesmo link, emitido pelo CLI `user:reinvite` para um usuário `active`, redefine a senha e
   * encerra todas as sessões abertas antes de abrir a nova. Usuário suspenso nunca usa o link.
   */
  async acceptInvitation(rawToken: string, password: string, client: ClientInfo): Promise<IssuedSession> {
    const now = this.clock();
    const invitation = await this.uow.repo.findInvitationByHash(sha256(rawToken));
    if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= now) {
      throw Errors.validation(INVALID_INVITATION);
    }
    const user = await this.uow.repo.findUserById(invitation.userId);
    if (!user || (user.status !== 'invited' && user.status !== 'active')) throw Errors.validation(INVALID_INVITATION);
    const reset = user.status === 'active';

    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) throw Errors.validation(parsed.error.issues[0]?.message ?? 'Senha inválida.');
    if (passwordContainsEmail(password, user.email)) throw Errors.validation('A senha não pode conter o seu e-mail.');

    const passwordHash = await this.hasher.hash(password);
    const { session, revokedFamilies } = await this.uow.run(async (s) => {
      const accepted = await s.repo.acceptInvitation(invitation, passwordHash, now, reset ? 'active' : 'invited');
      if (!accepted) throw Errors.validation('Este convite já foi utilizado.');
      // Antes de abrir a sessão nova, para não revogá-la junto.
      const revokedFamilies = reset ? await s.repo.revokeAllForUser(user.id, 'password_changed', now) : [];
      const activeUser = await s.repo.findUserById(user.id);
      if (!activeUser) throw Errors.notFound();
      await s.repo.registerLoginSuccess(user.id, now);
      const session = await this.startSession(s.repo, activeUser, client, now);
      await s.audit(
        this.userActor(activeUser, session.sessionId),
        reset
          ? { action: 'user.password_reset', entityType: 'user', entityId: user.id, after: { revokedSessions: revokedFamilies.length } }
          : { action: 'user.invitation_accepted', entityType: 'user', entityId: user.id, before: { status: 'invited' }, after: { status: 'active' } },
      );
      return { session, revokedFamilies };
    });
    // Invalidação só depois do commit (AGENTS §4.6).
    await Promise.all(revokedFamilies.map((f) => this.markSessionRevoked(f)));
    await this.cache.del(CacheKeys.principal(user.id));
    return session;
  }

  // ───────────────────────── trocar senha ──────────────────────────

  /**
   * RF-08: o usuário troca a própria senha informando a atual. A sessão atual continua; todas as outras são
   * revogadas (`password_changed`) na mesma transação, e as marcas `session-revoked` vão ao cache depois do
   * commit. A senha nova é validada antes de conferir a atual, para que um erro de política não conte como
   * falha. A senha atual errada conta no mesmo contador do login (RNF-04): 5 falhas bloqueiam a conta.
   */
  async changePassword(principal: UserPrincipal, input: { currentPassword: string; newPassword: string }): Promise<void> {
    const now = this.clock();
    const user = await this.uow.repo.findUserById(principal.userId);
    if (!user || user.status !== 'active' || !user.passwordHash) throw Errors.sessionRevoked();

    const newPasswordError = (message: string) => Errors.validation(message, { fields: [{ field: 'body.newPassword', message }] });
    const parsed = passwordSchema.safeParse(input.newPassword);
    if (!parsed.success) throw newPasswordError(parsed.error.issues[0]?.message ?? 'Senha inválida.');
    if (passwordContainsEmail(input.newPassword, user.email)) throw newPasswordError('A senha não pode conter o seu e-mail.');
    if (input.newPassword === input.currentPassword) throw newPasswordError('A senha nova precisa ser diferente da atual.');

    const lockUntil = new Date(now.getTime() + this.policy.lockoutSeconds * 1000);
    const attempt = await this.uow.repo.reserveLoginAttempt(user.id, now, this.policy.maxFailedLogins, lockUntil);
    if (attempt === null) throw Errors.rateLimited('Muitas tentativas com a senha errada. Aguarde alguns minutos e tente novamente.');

    if (!(await this.hasher.verify(user.passwordHash, input.currentPassword))) {
      const locked = attempt >= this.policy.maxFailedLogins;
      await this.uow.run((s) =>
        s.audit(principal, {
          action: locked ? 'auth.account_locked' : 'auth.password_change_failed',
          entityType: 'user',
          entityId: user.id,
          after: { failedLoginCount: attempt },
        }),
      );
      const message = 'A senha atual não confere.';
      throw Errors.validation(message, { fields: [{ field: 'body.currentPassword', message }] });
    }

    const passwordHash = await this.hasher.hash(input.newPassword);
    const revokedFamilies = await this.uow.run(async (s) => {
      if (!(await s.repo.updatePassword(user.id, passwordHash, now))) throw Errors.sessionRevoked();
      const families = await s.repo.revokeAllForUser(user.id, 'password_changed', now, principal.sessionId);
      await s.audit(principal, { action: 'auth.password_changed', entityType: 'user', entityId: user.id, after: { revokedSessions: families.length } });
      return families;
    });
    await Promise.all(revokedFamilies.map((f) => this.markSessionRevoked(f)));
  }

  // ─────────────────── autenticação por requisição ─────────────────

  /** Valida o access token do cookie e devolve o principal com escopos atuais. */
  async authenticateAccessToken(token: string): Promise<UserPrincipal> {
    const claims = await this.tokens.verify(token);
    if (await this.cache.get<boolean>(CacheKeys.revokedSession(claims.sid))) throw Errors.sessionRevoked();

    const snapshot = await getOrSet<CachedPrincipal | null>(this.cache, CacheKeys.principal(claims.sub), CacheTtl.principal, async () => {
      const user = await this.uow.repo.findUserById(claims.sub);
      return user
        ? {
            userId: user.id,
            organizationId: user.organizationId,
            name: user.name,
            email: user.email,
            role: user.role,
            status: user.status,
            permissionVersion: user.permissionVersion,
            permissions: user.permissions,
          }
        : null;
    });
    if (!snapshot || snapshot.status !== 'active' || snapshot.organizationId !== claims.org) throw Errors.sessionRevoked();
    // Permissões mudaram depois da emissão: força refresh, que emite um token com a versão atual.
    if (snapshot.permissionVersion !== claims.pv) throw Errors.tokenExpired();

    return {
      kind: 'user',
      userId: snapshot.userId,
      organizationId: snapshot.organizationId,
      name: snapshot.name,
      email: snapshot.email,
      role: snapshot.role,
      scopes: scopesFromMatrix(snapshot.role === 'owner' ? fullPermissions : snapshot.permissions),
      sessionId: claims.sid,
    };
  }

  /** Valida `Authorization: Bearer zsk_<prefix>_<secret>` de contas de serviço. */
  async authenticateServiceKey(rawKey: string): Promise<ServicePrincipal> {
    const match = SERVICE_KEY_PATTERN.exec(rawKey);
    if (!match) throw Errors.unauthenticated('Chave de serviço inválida.');
    const [, prefix, secret] = match as unknown as [string, string, string];
    const account = await this.uow.repo.findServiceAccountByPrefix(prefix);
    const now = this.clock();
    if (!account || !safeEqual(account.keyHash, sha256(secret))) throw Errors.unauthenticated('Chave de serviço inválida.');
    if (account.status !== 'active' || (account.expiresAt && account.expiresAt <= now)) throw Errors.unauthenticated('Chave de serviço revogada ou expirada.');

    // Atualiza "último uso" no máximo uma vez por minuto para não gerar escrita a cada chamada.
    if (!account.lastUsedAt || now.getTime() - account.lastUsedAt.getTime() > 60_000) {
      void this.uow.repo.touchServiceAccount(account.id, now).catch(() => undefined);
    }
    const scopes = new Set<Scope>();
    for (const s of account.scopes) {
      const parsed = scopeSchema.safeParse(s);
      if (parsed.success) scopes.add(parsed.data);
    }
    return { kind: 'service', serviceAccountId: account.id, organizationId: account.organizationId, name: account.name, scopes };
  }

  /** Revoga todas as sessões de um usuário (suspensão, troca de senha). Chamado pelo módulo de usuários. */
  async revokeAllSessions(userId: string, reason: 'user_suspended' | 'password_changed' | 'admin'): Promise<void> {
    const families = await this.uow.repo.revokeAllForUser(userId, reason, this.clock());
    await Promise.all(families.map((f) => this.markSessionRevoked(f)));
    await this.cache.del(CacheKeys.principal(userId));
  }

  // ─────────────────────────── internos ────────────────────────────

  private async startSession(repo: AuthUnitOfWork['repo'], user: AuthUserRecord, client: ClientInfo, now: Date): Promise<IssuedSession> {
    const familyId = randomUUID();
    const refreshToken = randomToken();
    const sessionExpiresAt = new Date(now.getTime() + this.policy.sessionMaxTtlSeconds * 1000);
    const refreshExpiresAt = this.refreshExpiry(now, sessionExpiresAt);
    await repo.insertRefreshToken({
      id: randomUUID(),
      userId: user.id,
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: refreshExpiresAt,
      sessionExpiresAt,
      ip: client.ip,
      userAgent: client.userAgent,
    });
    const access = await this.tokens.sign({ sub: user.id, org: user.organizationId, pv: user.permissionVersion, sid: familyId });
    return {
      user: this.publicUser(user),
      accessToken: access.token,
      accessExpiresAt: access.expiresAt,
      refreshToken,
      refreshExpiresAt,
      sessionId: familyId,
    };
  }

  private refreshExpiry(now: Date, sessionExpiresAt: Date): Date {
    const sliding = now.getTime() + this.policy.refreshTtlSeconds * 1000;
    return new Date(Math.min(sliding, sessionExpiresAt.getTime()));
  }

  private isRotationRace(token: RefreshTokenRecord, now: Date): boolean {
    return (
      token.revokedReason === 'rotated' &&
      token.revokedAt !== null &&
      now.getTime() - token.revokedAt.getTime() <= this.policy.rotationGraceSeconds * 1000
    );
  }

  private raceError() {
    return Errors.conflict('A sessão acabou de ser renovada em outra aba. Repita a operação.', { reason: 'refresh_race' });
  }

  private async handleReuse(token: RefreshTokenRecord, now: Date) {
    const actor = await this.sessionOwnerActor(token.userId);
    await this.uow.run(async (s) => {
      const revoked = await s.repo.revokeFamily(token.familyId, 'reuse_detected', now);
      await s.audit(actor, {
        action: 'auth.refresh_reuse_detected',
        entityType: 'session',
        entityId: token.familyId,
        after: { revokedTokens: revoked },
      });
    });
    await this.markSessionRevoked(token.familyId);
  }

  /**
   * Ator de eventos de sessão sem access token válido (logout, reuso): identificado pelo dono do refresh.
   * Inclui a organização para o evento aparecer na trilha da organização.
   */
  private async sessionOwnerActor(userId: string | undefined): Promise<AuditActor> {
    if (!userId) return { kind: 'anonymous' };
    const owner = await this.uow.repo.findUserById(userId);
    return { kind: 'anonymous', userId, organizationId: owner?.organizationId ?? null, name: owner?.email ?? null };
  }

  private async markSessionRevoked(familyId: string) {
    // Access tokens já emitidos da família morrem imediatamente (até expirarem naturalmente).
    await this.cache.set(CacheKeys.revokedSession(familyId), true, this.policy.accessTtlSeconds, { retry: true });
  }

  private publicUser(user: AuthUserRecord): PublicUser {
    return {
      id: user.id,
      organizationId: user.organizationId,
      name: user.name,
      email: user.email,
      role: user.role,
      permissions: user.role === 'owner' ? fullPermissions : user.permissions,
    };
  }

  private userActor(user: AuthUserRecord, sessionId: string): UserPrincipal {
    return {
      kind: 'user',
      userId: user.id,
      organizationId: user.organizationId,
      name: user.name,
      email: user.email,
      role: user.role,
      scopes: new Set(),
      sessionId,
    };
  }
}
