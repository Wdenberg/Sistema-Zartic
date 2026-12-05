import { describe, expect, it } from 'vitest';
import { createCsrfService, isAllowedOrigin } from './csrf.js';

describe('CSRF double-submit assinado', () => {
  const csrf = createCsrfService('s'.repeat(48));

  it('aceita header igual ao cookie com HMAC da sessão', () => {
    const token = csrf.issue('sessao-1');
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(csrf.verify({ header: token, cookie: token, sessionId: 'sessao-1' })).toBe(true);
  });

  it('recusa header ausente, cookie ausente ou valores diferentes', () => {
    const token = csrf.issue('sessao-1');
    expect(csrf.verify({ header: undefined, cookie: token, sessionId: 'sessao-1' })).toBe(false);
    expect(csrf.verify({ header: token, cookie: undefined, sessionId: 'sessao-1' })).toBe(false);
    expect(csrf.verify({ header: csrf.issue('sessao-1'), cookie: token, sessionId: 'sessao-1' })).toBe(false);
  });

  it('recusa token emitido para outra sessão', () => {
    const other = csrf.issue('sessao-2');
    expect(csrf.verify({ header: other, cookie: other, sessionId: 'sessao-1' })).toBe(false);
  });

  it('recusa token sem assinatura ou de outro segredo', () => {
    const foreign = createCsrfService('o'.repeat(48)).issue('sessao-1');
    expect(csrf.verify({ header: foreign, cookie: foreign, sessionId: 'sessao-1' })).toBe(false);
    expect(csrf.verify({ header: 'semponto', cookie: 'semponto', sessionId: 'sessao-1' })).toBe(false);
  });

  it('sem sessão (rotas públicas) exige só header === cookie', () => {
    const token = csrf.issue('qualquer');
    expect(csrf.verify({ header: token, cookie: token })).toBe(true);
    expect(csrf.verify({ header: token, cookie: `${token}x` })).toBe(false);
  });
});

describe('isAllowedOrigin', () => {
  const allowed = new Set(['https://zartic360.empresa.invalid']);

  it('usa Origin e, na falta dele, a origem do Referer', () => {
    expect(isAllowedOrigin('https://zartic360.empresa.invalid', undefined, allowed)).toBe(true);
    expect(isAllowedOrigin(undefined, 'https://zartic360.empresa.invalid/clientes?x=1', allowed)).toBe(true);
  });

  it('recusa origem diferente, ausente ou Referer inválido', () => {
    expect(isAllowedOrigin('https://evil.invalid', undefined, allowed)).toBe(false);
    expect(isAllowedOrigin('https://zartic360.empresa.invalid.evil.invalid', undefined, allowed)).toBe(false);
    expect(isAllowedOrigin(undefined, undefined, allowed)).toBe(false);
    expect(isAllowedOrigin(undefined, 'não é url', allowed)).toBe(false);
    expect(isAllowedOrigin('null', undefined, allowed)).toBe(false);
  });
});
