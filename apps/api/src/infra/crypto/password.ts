import argon2 from 'argon2';
import { z } from 'zod';

/** Parâmetros OWASP para argon2id (≥19 MiB, t≥2). Usamos 64 MiB, t=3, p=1. */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(hash: string, plain: string): Promise<boolean>;
  needsRehash(hash: string): boolean;
  /** Executa uma verificação "falsa" para igualar o tempo de resposta quando o usuário não existe. */
  dummyVerify(plain: string): Promise<void>;
}

export function createArgon2Hasher(options: Partial<Record<'memoryCost' | 'timeCost' | 'parallelism', number>> = {}): PasswordHasher {
  const opts = { ...ARGON2_OPTIONS, ...options };
  let dummy: Promise<string> | null = null;
  return {
    hash: (plain) => argon2.hash(plain, opts),
    async verify(hash, plain) {
      try {
        return await argon2.verify(hash, plain);
      } catch {
        return false;
      }
    },
    needsRehash: (hash) => argon2.needsRehash(hash, opts),
    async dummyVerify(plain) {
      dummy ??= argon2.hash('zartic360-timing-equalizer', opts);
      await argon2.verify(await dummy, plain).catch(() => false);
    },
  };
}

/**
 * Política de senha (NIST 800-63B, RNF-02): 10 a 128 caracteres, sem regras de composição arbitrárias.
 * Bloqueia senhas repetitivas, previsíveis (lista curta, sequências, teclado, palavras do contexto + datas)
 * e as que contêm o e-mail (`passwordContainsEmail`, conferido no caso de uso, que conhece o e-mail).
 */

/** Senhas comuns que as regras abaixo não pegam sozinhas (comparadas em minúsculas). */
const COMMON_PASSWORDS = new Set(['12345678910', '1234567890a', 'a1234567890', '1qaz2wsx3edc', 'q1w2e3r4t5', 'a1b2c3d4e5']);

/**
 * Palavras previsíveis no contexto (serviço, "senha", padrões de teclado conhecidos). Uma senha que, sem elas,
 * sem anos e sem sequências, fica com menos de 4 caracteres distintos é previsível ("Senha@2026", "Zartic360!").
 * Ordenadas da maior para a menor para remover "zartic360" antes de "zartic".
 */
const PREDICTABLE_WORDS = [
  'zartic360', 'zartic', 'senha', 'password', 'passw0rd', 'admin', 'qwerty', 'mudar', 'trocar', 'acesso',
  'teste', 'bemvindo', 'welcome', 'iloveyou', 'letmein', '1q2w3e4r', '1qaz2wsx', 'qazwsx',
].sort((a, b) => b.length - a.length);

/** Sequências cujos trechos de 3+ caracteres seguidos (em qualquer sentido) são previsíveis. */
const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '0123456789', '1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '!@#$%^&*()'];
const SEQUENCES_BOTH_WAYS = [...SEQUENCES, ...SEQUENCES.map((s) => [...s].reverse().join(''))];
const MIN_RUN = 3;
const BREAK = '\u0000';

const distinct = (value: string) => new Set(value).size;

/** "abcabcabca", "1234512345": a senha inteira repete um bloco de até metade do tamanho. */
function isPeriodic(value: string): boolean {
  for (let period = 1; period <= value.length / 2; period++) {
    let periodic = true;
    for (let i = period; i < value.length && periodic; i++) periodic = value[i] === value[i - period];
    if (periodic) return true;
  }
  return false;
}

/** Remove trechos de 3+ caracteres que seguem uma das sequências (alfabeto, dígitos, fileiras do teclado). */
function removeSequences(value: string): string {
  let rest = '';
  let i = 0;
  while (i < value.length) {
    let end = i + 1;
    while (end < value.length && SEQUENCES_BOTH_WAYS.some((s) => s.includes(value.slice(i, end + 1)))) end++;
    if (end - i >= MIN_RUN) i = end;
    else rest += value[i++];
  }
  return rest;
}

/** Senha repetitiva: menos de 4 caracteres distintos ou um bloco repetido ("ababab…", "x9!kx9!kx9"). */
export function isRepetitivePassword(password: string): boolean {
  const value = password.toLowerCase();
  return distinct(value) < 4 || isPeriodic(value);
}

/**
 * Senha previsível: está na lista de comuns ou, retiradas as palavras previsíveis, os anos (19xx/20xx),
 * as sequências e as repetições de 3+ caracteres iguais, sobram menos de 4 caracteres distintos.
 */
export function isPredictablePassword(password: string): boolean {
  const value = password.toLowerCase();
  if (COMMON_PASSWORDS.has(value)) return true;
  // Cada trecho removido vira uma quebra: não junta os vizinhos numa sequência que não existia.
  let rest = value;
  for (const word of PREDICTABLE_WORDS) rest = rest.replaceAll(word, BREAK);
  rest = rest.replace(/(?:19|20)\d{2}/gu, BREAK).replace(/(.)\1{2,}/gu, BREAK);
  const leftover = rest.split(BREAK).map(removeSequences).join('');
  return distinct(leftover) < 4;
}

export const passwordSchema = z
  .string()
  .min(10, 'A senha precisa ter pelo menos 10 caracteres.')
  .max(128, 'A senha pode ter no máximo 128 caracteres.')
  .refine((v) => !isRepetitivePassword(v), 'Escolha uma senha menos repetitiva.')
  .refine((v) => !isPredictablePassword(v), 'Escolha uma senha menos previsível: evite sequências, datas e palavras óbvias.');

const alphanumeric = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * A senha contém o e-mail inteiro ou a parte local (com 4+ letras/dígitos), ignorando maiúsculas e
 * separadores: "AnaSouza2026" contém "ana.souza@…". Parte local curta ("ana@…") só barra o e-mail inteiro.
 */
export function passwordContainsEmail(password: string, email: string): boolean {
  const mail = email.trim().toLowerCase();
  if (mail && password.toLowerCase().includes(mail)) return true;
  const local = alphanumeric(mail.split('@')[0] ?? '');
  return local.length >= 4 && alphanumeric(password).includes(local);
}
