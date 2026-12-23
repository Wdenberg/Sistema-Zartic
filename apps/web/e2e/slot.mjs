/**
 * Vaga do E2E (F07): `E2E_SLOT`, de 0 a 9 (padrão 0). Cada vaga tem as próprias portas, contêineres, banco, build e seed,
 * então projetos do Playwright podem rodar ao mesmo tempo, cada um na sua. Usado por `scripts/e2e.mjs` e `env.ts`.
 */
export function e2eSlot() {
  const raw = process.env.E2E_SLOT || '0';
  if (!/^\d$/.test(raw)) throw new Error('E2E_SLOT precisa ser um número de 0 a 9.');
  const slot = Number(raw);
  return {
    slot,
    ports: { web: 3100 + slot, api: 3333 + slot, postgres: 15432 + slot, redis: 16379 + slot, auvo: 18080 + slot },
  };
}
