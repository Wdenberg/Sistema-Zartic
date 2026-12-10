import { createArgon2Hasher, type PasswordHasher } from '../../src/infra/crypto/password.js';

/**
 * argon2id real com o custo mínimo (1 MiB, t=1), para os testes de integração exercitarem o hash de verdade
 * sem os ~200 ms do custo de produção. Só existe em `test/`: a produção usa `createArgon2Hasher()` sem opções,
 * e nenhuma variável de ambiente muda o custo. Os parâmetros reais são verificados em `password.test.ts`.
 */
export function testPasswordHasher(): PasswordHasher {
  return createArgon2Hasher({ memoryCost: 1024, timeCost: 1 });
}

/** Hasher reversível e instantâneo para testes unitários (nunca usar fora de teste). */
export interface FakeHasher extends PasswordHasher {
  dummyCalls: number;
  rehashNeeded: boolean;
}

export function fakeHasher(): FakeHasher {
  const hasher: FakeHasher = {
    dummyCalls: 0,
    rehashNeeded: false,
    hash: async (plain) => `fake$${plain}`,
    verify: async (hash, plain) => hash === `fake$${plain}`,
    needsRehash: () => hasher.rehashNeeded,
    dummyVerify: async () => {
      hasher.dummyCalls += 1;
    },
  };
  return hasher;
}
