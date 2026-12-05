import type { UserRole } from '../../infra/db/schema/identity.js';
import type { Scope } from './permissions.js';

export interface UserPrincipal {
  kind: 'user';
  userId: string;
  organizationId: string;
  name: string;
  email: string;
  role: UserRole;
  scopes: ReadonlySet<Scope>;
  /** família de refresh da sessão atual */
  sessionId: string;
}

export interface ServicePrincipal {
  kind: 'service';
  serviceAccountId: string;
  organizationId: string;
  name: string;
  scopes: ReadonlySet<Scope>;
}

export type Principal = UserPrincipal | ServicePrincipal;
export type PrincipalKind = Principal['kind'];
