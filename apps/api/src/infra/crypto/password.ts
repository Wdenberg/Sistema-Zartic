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
 * Política de senha (NIST 800-63B): comprimento mínimo 10, máximo 128,
 * sem regras de composição arbitrárias; bloqueia senhas triviais e iguais ao e-mail.
 */
const trivial = new Set(['1234567890', '0123456789', 'senha12345', 'password12', 'qwertyuiop', 'zartic360!', 'zartic3600']);
export const passwordSchema = z
  .string()
  .min(10, 'A senha precisa ter pelo menos 10 caracteres.')
  .max(128, 'A senha pode ter no máximo 128 caracteres.')
  .refine((v) => !trivial.has(v.toLowerCase()), 'Escolha uma senha menos previsível.')
  .refine((v) => new Set(v).size >= 4, 'Escolha uma senha menos repetitiva.');

export function passwordContainsEmail(password: string, email: string): boolean {
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  return local.length >= 4 && password.toLowerCase().includes(local);
}
