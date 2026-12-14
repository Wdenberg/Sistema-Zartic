import { describe, expect, it } from 'vitest';
import { fakeMe } from '../test/api-stub.ts';
import { installLegacySessionBridge, setLegacySession } from './session-bridge.ts';

describe('ponte window.ZarticSession (ADR-013 §2.3)', () => {
  it('entrega ao legado a sessão do /me, congelada; o legado não troca a ponte nem os escopos', () => {
    const target = {} as Window;
    installLegacySessionBridge(target);
    const bridge = target.ZarticSession!;

    expect(bridge.current()).toBeNull();

    const me = fakeMe(['customers:view', 'home:view']);
    setLegacySession(me);
    const session = bridge.current()!;
    expect(session).toEqual({ user: me.user, scopes: me.scopes });
    expect(Object.isFrozen(session) && Object.isFrozen(session.user) && Object.isFrozen(session.scopes)).toBe(true);

    me.scopes.push('admin:edit');
    expect(bridge.current()!.scopes).toEqual(['customers:view', 'home:view']);
    expect(() => (session.scopes as string[]).push('admin:edit')).toThrow(TypeError);
    expect(() => Object.assign(target, { ZarticSession: { current: () => ({ scopes: ['admin:edit'] }) } })).toThrow(TypeError);
    expect(() => Object.assign(bridge, { current: () => null })).toThrow(TypeError);

    setLegacySession(null);
    expect(bridge.current()).toBeNull();
  });
});
