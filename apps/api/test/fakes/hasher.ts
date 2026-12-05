import type { PasswordHasher } from '../../src/infra/crypto/password.js';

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
