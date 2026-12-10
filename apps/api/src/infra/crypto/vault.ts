/**
 * Cofre de credenciais de integração — portado sem mudança de formato de `lib/secret-vault.ts`.
 * AES-256-GCM, IV aleatório de 96 bits e AAD `<ownerId>:<provider>:v1`.
 *
 * ATENÇÃO na migração do D1: o AAD da versão Sites usa o `owner_id` antigo. Ou o id da
 * organização é preservado, ou os registros são recriptografados com o novo id (script de migração).
 */
import { type webcrypto } from 'node:crypto';

const toB64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const fromB64 = (value: string) => new Uint8Array(Buffer.from(value, 'base64'));

async function importKey(secretB64: string): Promise<webcrypto.CryptoKey> {
  const bytes = fromB64(secretB64);
  if (bytes.length !== 32) throw new Error('Invalid secret-store key');
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

const aad = (owner: string, provider: string) => new TextEncoder().encode(`${owner}:${provider}:v1`);

export async function seal<T>(secretB64: string, owner: string, provider: string, value: T): Promise<string> {
  const key = await importKey(secretB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(owner, provider) },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return JSON.stringify({ version: 1, iv: toB64(iv), ciphertext: toB64(new Uint8Array(ciphertext)) });
}

export async function unseal<T>(secretB64: string, owner: string, provider: string, sealed: string): Promise<T> {
  const parsed = JSON.parse(sealed) as { version: number; iv: string; ciphertext: string };
  if (parsed.version !== 1) throw new Error('Unsupported secret version');
  const key = await importKey(secretB64);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(parsed.iv), additionalData: aad(owner, provider) },
    key,
    fromB64(parsed.ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

/** Porta do cofre com a chave já fixada (`INTEGRATION_VAULT_KEY`): é o que os serviços recebem por injeção. */
export interface SecretVault {
  seal(owner: string, provider: string, value: unknown): Promise<string>;
  unseal(owner: string, provider: string, sealed: string): Promise<unknown>;
}

export const createSecretVault = (secretB64: string): SecretVault => ({
  seal: (owner, provider, value) => seal(secretB64, owner, provider, value),
  unseal: (owner, provider, sealed) => unseal<unknown>(secretB64, owner, provider, sealed),
});
