import { describe, expect, it } from 'vitest';
import type { AuvoService } from './integrations/auvo/auvo.service.js';
import { registerModules, type AppModule, type ModuleApp, type ModuleBase } from './module.js';

// Os módulos de teste não usam o Fastify nem as dependências: só conferem a ordem e o contexto.
const app = {} as ModuleApp;
const base = {} as ModuleBase;
const fakeAuvo = {} as AuvoService;

function mod(name: string, register: AppModule['register'] = async () => {}): AppModule {
  return { name, register };
}

describe('registerModules (ADR-017)', () => {
  it('registra na ordem da lista, com o mesmo app e as dependências do núcleo', async () => {
    const calls: string[] = [];
    const clock = () => new Date(0);
    await registerModules(app, { ...base, clock }, [
      mod('alpha', async (received, ctx) => {
        expect(received).toBe(app);
        expect(ctx.clock).toBe(clock);
        calls.push('alpha');
      }),
      mod('beta', async () => {
        calls.push('beta');
      }),
    ]);
    expect(calls).toEqual(['alpha', 'beta']);
  });

  it('entrega a um módulo o serviço publicado por um módulo anterior', async () => {
    let received: AuvoService | undefined;
    await registerModules(app, base, [
      mod('auvo', async (_app, ctx) => ctx.provide('auvo', fakeAuvo)),
      mod('operations', async (_app, ctx) => {
        received = ctx.service('auvo');
      }),
    ]);
    expect(received).toBe(fakeAuvo);
  });

  it('falha no boot se o módulo pede um serviço que nenhum módulo anterior publicou', async () => {
    const run = registerModules(app, base, [
      mod('operations', async (_app, ctx) => {
        ctx.service('auvo');
      }),
      mod('auvo', async (_app, ctx) => ctx.provide('auvo', fakeAuvo)),
    ]);
    await expect(run).rejects.toThrow('O módulo operations usa o serviço "auvo", que ainda não foi publicado.');
  });

  it('falha no boot se o mesmo serviço é publicado duas vezes', async () => {
    const run = registerModules(app, base, [
      mod('auvo', async (_app, ctx) => ctx.provide('auvo', fakeAuvo)),
      mod('outro', async (_app, ctx) => ctx.provide('auvo', fakeAuvo)),
    ]);
    await expect(run).rejects.toThrow('O serviço "auvo" já foi publicado; o módulo outro não pode publicá-lo de novo.');
  });

  it('falha no boot se o nome do módulo se repete, sem registrar a segunda cópia', async () => {
    const calls: string[] = [];
    const run = registerModules(app, base, [
      mod('customers', async () => {
        calls.push('primeiro');
      }),
      mod('customers', async () => {
        calls.push('segundo');
      }),
    ]);
    await expect(run).rejects.toThrow('O módulo customers aparece duas vezes em src/modules/index.ts.');
    expect(calls).toEqual(['primeiro']);
  });
});
