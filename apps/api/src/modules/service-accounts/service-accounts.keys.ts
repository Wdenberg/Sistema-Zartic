import { randomBytes } from 'node:crypto';
import { randomToken, sha256 } from '../../infra/crypto/tokens.js';

export interface GeneratedServiceKey {
  /** `zsk_<prefixo>_<segredo>`: devolvida ao chamador uma única vez e nunca persistida. */
  key: string;
  /** 12 caracteres alfanuméricos (hex): parte pública que localiza o registro. */
  prefix: string;
  /** SHA-256 (hex) do segredo: o único valor guardado no banco (RN-10). */
  secretHash: string;
}

/**
 * Gera a chave no formato aceito por `AuthService.authenticateServiceKey` (`SERVICE_KEY_PATTERN`):
 * prefixo de 48 bits em hex e segredo de 256 bits em base64url (43 caracteres).
 * Único ponto de geração: a rota HTTP e o CLI `service-account:create` passam por aqui.
 */
export function generateServiceKey(): GeneratedServiceKey {
  const prefix = randomBytes(6).toString('hex');
  const secret = randomToken(32);
  return { key: `zsk_${prefix}_${secret}`, prefix, secretHash: sha256(secret) };
}
