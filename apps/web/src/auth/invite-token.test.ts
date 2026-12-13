import { describe, expect, it, vi } from 'vitest';

const TOKEN = 'token-ficticio-de-convite-0123456789';

async function capture(pathname: string, hash: string, search = '') {
  vi.resetModules();
  const module = await import('./invite-token.ts');
  const history = { state: { from: 'teste' }, replaceState: vi.fn<History['replaceState']>() };
  module.captureInviteToken({ pathname, search, hash }, history);
  return { token: module.inviteToken(), replaceState: history.replaceState };
}

describe('token do convite no fragmento', () => {
  it('lê o token e tira o fragmento da barra, mantendo o caminho, a query e o estado', async () => {
    const { token, replaceState } = await capture('/convite', `#token=${TOKEN}`, '?origem=email');

    expect(token).toBe(TOKEN);
    expect(replaceState).toHaveBeenCalledWith({ from: 'teste' }, '', '/convite?origem=email');
  });

  it.each([
    ['#token=curto'],
    [`#token=${'a'.repeat(201)}`],
    ['#outro=valor'],
  ])('token ausente ou fora do tamanho vira null, e o fragmento sai do mesmo jeito: %s', async (hash) => {
    const { token, replaceState } = await capture('/convite', hash);

    expect(token).toBeNull();
    expect(replaceState).toHaveBeenCalledTimes(1);
  });

  it('sem fragmento, nada a tirar', async () => {
    const { token, replaceState } = await capture('/convite', '');

    expect(token).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('fora de /convite o fragmento é rota do legado: não lê nem mexe', async () => {
    const { token, replaceState } = await capture('/', `#token=${TOKEN}`);

    expect(token).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
});
