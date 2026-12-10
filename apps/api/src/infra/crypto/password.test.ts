import { describe, expect, it } from 'vitest';
import {
  ARGON2_OPTIONS,
  createArgon2Hasher,
  isPredictablePassword,
  isRepetitivePassword,
  passwordContainsEmail,
  passwordSchema,
} from './password.js';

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

  it.each([
    'AaAaBbBbCc', // menos de 4 caracteres distintos, sem diferenciar maiúsculas
    'abcabcabca',
    '1234512345',
    'x9!kx9!kx9',
    '2026202620',
  ])('repetitiva: %s', (value) => {
    expect(isRepetitivePassword(value)).toBe(true);
    expect(passwordSchema.safeParse(value).error?.issues[0]?.message).toBe('Escolha uma senha menos repetitiva.');
  });

  it.each([
    '12345678910',
    '0987654321',
    'abcdefghij',
    'ZYXWVUTSRQ',
    'qwertyuiop1',
    'asdfghjkl!',
    '1234abcd!!',
    'abc1234567',
    'Senha@2026',
    'senha#1978!',
    'Zartic360@',
    'Zartic2026!',
    'password123',
    'Mudar@2026',
    '1q2w3e4r5t',
    'senha senha senha',
  ])('previsível: %s', (value) => {
    expect(isPredictablePassword(value)).toBe(true);
    expect(passwordSchema.safeParse(value).success).toBe(false);
  });

  it.each([
    'frase longa e memorável',
    'correta-horse-battery',
    'uma-senha-bem-forte', // "senha" dentro de uma frase não torna a frase previsível
    'x7#9!2@4$8',
    'Tr0ub4dor&3xyz',
    'Ana@Bia2026',
    'abc-defesa-noturna', // sequência curta no meio de palavras comuns
  ])('aceita: %s', (value) => {
    expect(passwordSchema.safeParse(value).success).toBe(true);
  });

  it('remover uma palavra não junta os vizinhos numa sequência falsa', () => {
    // Sem a quebra, retirar "senha" juntaria "ab" + "cd" em "abcd", e sobraria só "k9".
    expect(isPredictablePassword('k9absenhacd')).toBe(false);
  });

  it('detecta a parte local do e-mail na senha (≥ 4 caracteres)', () => {
    expect(passwordContainsEmail('MinhaSenhaAna.Souza!', 'ana.souza@empresa.invalid')).toBe(true);
    expect(passwordContainsEmail('frase longa e memorável', 'ana.souza@empresa.invalid')).toBe(false);
    expect(passwordContainsEmail('abc-12345678', 'abc@empresa.invalid')).toBe(false);
  });

  it('ignora separadores e maiúsculas na parte local', () => {
    expect(passwordContainsEmail('AnaSouza2026!', 'ana.souza@empresa.invalid')).toBe(true);
    expect(passwordContainsEmail('ana_souza-forte', 'Ana.Souza@Empresa.invalid')).toBe(true);
  });

  it('barra o e-mail inteiro mesmo quando a parte local é curta', () => {
    expect(passwordContainsEmail('ana@empresa.invalid', 'ana@empresa.invalid')).toBe(true);
    expect(passwordContainsEmail('minha:ANA@EMPRESA.INVALID', 'ana@empresa.invalid')).toBe(true);
    expect(passwordContainsEmail('ana-e-bia-viajando', 'ana@empresa.invalid')).toBe(false);
  });
});
