import { describe, expect, it } from 'vitest';
import { ARGON2_OPTIONS, createArgon2Hasher, passwordContainsEmail, passwordSchema } from './password.js';

// Parâmetros baixos só para velocidade do teste; a configuração de produção é verificada abaixo.
const fast = { memoryCost: 1024, timeCost: 1 };

describe('argon2id hasher', () => {
  it('usa argon2id com m=64 MiB, t=3, p=1 por padrão (RNF-02)', async () => {
    expect(ARGON2_OPTIONS).toMatchObject({ memoryCost: 65_536, timeCost: 3, parallelism: 1 });
    const hash = await createArgon2Hasher().hash('uma-senha-bem-forte');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  });

  it('verifica a senha certa e recusa a errada ou um hash corrompido', async () => {
    const hasher = createArgon2Hasher(fast);
    const hash = await hasher.hash('uma-senha-bem-forte');
    expect(await hasher.verify(hash, 'uma-senha-bem-forte')).toBe(true);
    expect(await hasher.verify(hash, 'outra-senha-forte')).toBe(false);
    expect(await hasher.verify('não-é-um-hash', 'uma-senha-bem-forte')).toBe(false);
  });

  it('sinaliza rehash quando os parâmetros mudam', async () => {
    const old = await createArgon2Hasher(fast).hash('uma-senha-bem-forte');
    expect(createArgon2Hasher(fast).needsRehash(old)).toBe(false);
    expect(createArgon2Hasher({ memoryCost: 2048, timeCost: 1 }).needsRehash(old)).toBe(true);
  });

  it('dummyVerify nunca lança', async () => {
    await expect(createArgon2Hasher(fast).dummyVerify('qualquer')).resolves.toBeUndefined();
  });
});

describe('política de senha', () => {
  it.each([
    ['curta', false],
    ['x'.repeat(129), false],
    ['1234567890', false],
    ['Senha12345', false],
    ['aaaaaaaaaaaa', false],
    ['frase longa e memorável', true],
    ['x'.repeat(5) + 'yzw1', false],
  ])('%s → %s', (value, ok) => {
    expect(passwordSchema.safeParse(value).success).toBe(ok);
  });

  it('detecta a parte local do e-mail na senha (≥ 4 caracteres)', () => {
    expect(passwordContainsEmail('MinhaSenhaAna.Souza!', 'ana.souza@empresa.invalid')).toBe(true);
    expect(passwordContainsEmail('frase longa e memorável', 'ana.souza@empresa.invalid')).toBe(false);
    expect(passwordContainsEmail('abc-12345678', 'abc@empresa.invalid')).toBe(false);
  });
});
