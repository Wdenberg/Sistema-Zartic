import { randomToken, sha256 } from '../../infra/crypto/tokens.js';

/** Monta o link de convite com o token no fragmento (docs/spec/identidade.md): o `#...` não chega a servidores nem a logs. */
export function invitationUrl(publicAppUrl: string, token: string): string {
  return `${publicAppUrl.replace(/\/+$/, '')}/convite#token=${token}`;
}

export interface NewInvitation {
  /** Token em claro: só vai para o link. Nunca é persistido nem logado. */
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

/** Token de 256 bits (ADR-003); persiste-se apenas o SHA-256. */
export function newInvitation(now: Date, ttlSeconds: number): NewInvitation {
  const token = randomToken(32);
  return { token, tokenHash: sha256(token), expiresAt: new Date(now.getTime() + ttlSeconds * 1000) };
}
