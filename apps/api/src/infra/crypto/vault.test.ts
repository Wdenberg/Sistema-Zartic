import { describe, expect, it } from 'vitest';
import { createSecretVault, seal, unseal } from './vault.js';

const KEY = Buffer.alloc(32, 7).toString('base64');
const OTHER_KEY = Buffer.alloc(32, 8).toString('base64');
const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';
const secret = { apiKey: 'chave-ficticia', apiToken: 'token-ficticio' };

describe('vault (RN-28)', () => {
  it('seal/unseal com o mesmo AAD (organização + provedor) devolve o valor', async () => {
    const sealed = await seal(KEY, ORG_A, 'auvo', secret);
    expect(await unseal(KEY, ORG_A, 'auvo', sealed)).toEqual(secret);
  });

  it('envelope v1 sem o texto em claro; IV novo a cada selagem', async () => {
    const a = await seal(KEY, ORG_A, 'auvo', secret);
    const b = await seal(KEY, ORG_A, 'auvo', secret);
    const envelope = JSON.parse(a) as Record<string, unknown>;
    expect(Object.keys(envelope).sort()).toEqual(['ciphertext', 'iv', 'version']);
    expect(envelope.version).toBe(1);
    expect(a).not.toContain(secret.apiKey);
    expect(a).not.toContain(secret.apiToken);
    expect(a).not.toBe(b);
  });

  it('falha com o AAD de outra organização', async () => {
    const sealed = await seal(KEY, ORG_A, 'auvo', secret);
    await expect(unseal(KEY, ORG_B, 'auvo', sealed)).rejects.toThrow();
  });

  it('falha com outro provedor, outra chave ou conteúdo adulterado', async () => {
    const sealed = await seal(KEY, ORG_A, 'auvo', secret);
    await expect(unseal(KEY, ORG_A, 'outro', sealed)).rejects.toThrow();
    await expect(unseal(OTHER_KEY, ORG_A, 'auvo', sealed)).rejects.toThrow();

    const envelope = JSON.parse(sealed) as { ciphertext: string };
    const bytes = Buffer.from(envelope.ciphertext, 'base64');
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    await expect(unseal(KEY, ORG_A, 'auvo', JSON.stringify({ ...envelope, ciphertext: bytes.toString('base64') }))).rejects.toThrow();
    await expect(unseal(KEY, ORG_A, 'auvo', JSON.stringify({ ...envelope, version: 2 }))).rejects.toThrow('Unsupported secret version');
  });

  it('recusa chave que não tem 32 bytes', async () => {
    await expect(seal(Buffer.alloc(16).toString('base64'), ORG_A, 'auvo', secret)).rejects.toThrow('Invalid secret-store key');
  });

  it('createSecretVault fixa a chave e mantém o AAD por organização', async () => {
    const vault = createSecretVault(KEY);
    const sealed = await vault.seal(ORG_A, 'auvo', secret);
    expect(await vault.unseal(ORG_A, 'auvo', sealed)).toEqual(secret);
    expect(await unseal(KEY, ORG_A, 'auvo', sealed)).toEqual(secret);
    await expect(vault.unseal(ORG_B, 'auvo', sealed)).rejects.toThrow();
  });
});
