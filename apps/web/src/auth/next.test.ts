import { describe, expect, it } from 'vitest';
import { MODULE_IDS } from '../app/routes.ts';
import { safeNext } from './next.ts';

describe('safeNext (ADR-013 §2.6)', () => {
  it.each([
    ['/', '/'],
    ['/#/customers', '/#/customers'],
    ['/#/reports', '/#/reports'],
    ['/customers', '/customers'],
    ['/customers/abc?aba=historico', '/customers/abc?aba=historico'],
    ['/questionarios/responder?vaga=00000000-0000-4000-8000-000000000001', '/questionarios/responder?vaga=00000000-0000-4000-8000-000000000001'],
  ])('rota do app: %s → %s', (raw, expected) => {
    expect(safeNext(raw)).toBe(expected);
  });

  it('todas as rotas de módulo valem', () => {
    for (const id of MODULE_IDS) expect(safeNext(`/${id}`)).toBe(`/${id}`);
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['https://outro.invalid/'],
    ['//outro.invalid'],
    ['///outro.invalid'],
    ['/\\outro.invalid'],
    ['\\\\outro.invalid'],
    ['/\t/outro.invalid'],
    ['/\n/outro.invalid'],
    ['/ /outro.invalid'],
    ['/\u0000customers'],
    ['javascript:alert(1)'],
    ['customers'],
    ['/login'],
    ['/convite'],
    ['/api/auth/me'],
    ['/health/live'],
    ['/qualquer'],
    ['/customers/../../outro'],
    ['/questionarios/../api/auth/me'],
    ['/%2F%2Foutro.invalid'],
    [`/${'a'.repeat(2048)}`],
  ])('fora das rotas do app vira /: %j', (raw) => {
    expect(safeNext(raw)).toBe('/');
  });

  it('o fragmento só vale como rota legada em /: nos outros caminhos ele sai', () => {
    expect(safeNext('/#token=abc')).toBe('/');
    expect(safeNext('/#/customers/1')).toBe('/');
    expect(safeNext('/customers#/admin')).toBe('/customers');
    expect(safeNext('/questionarios/responder#x')).toBe('/questionarios/responder');
  });
});
