import { describe, expect, it } from 'vitest';
import { loggerOptions, serializeRequest } from './logger.js';

describe('serializeRequest (log das requisições)', () => {
  const base = { method: 'GET', host: 'zartic.invalid', ip: '10.0.0.7', headers: {}, socket: { remotePort: 51234 } };

  it('guarda o caminho sem a query string, que pode trazer busca com dado pessoal (D10)', () => {
    expect(serializeRequest({ ...base, url: '/api/operations?q=Fulana%20de%20Tal&limit=50' })).toEqual({
      method: 'GET',
      url: '/api/operations',
      version: undefined,
      host: 'zartic.invalid',
      remoteAddress: '10.0.0.7',
      remotePort: 51234,
    });
  });

  it('sem query, a URL fica igual; sem socket, a porta fica de fora', () => {
    expect(serializeRequest({ ...base, url: '/api/customers', socket: null })).toMatchObject({ url: '/api/customers', remotePort: undefined });
    expect(serializeRequest({ ...base, url: '/api/x?', headers: { 'accept-version': '1' } })).toMatchObject({ url: '/api/x', version: '1' });
  });

  it('as opções do pino usam o serializador', () => {
    expect(loggerOptions({ LOG_LEVEL: 'info', NODE_ENV: 'test' }, { pretty: false }).serializers?.req).toBe(serializeRequest);
  });
});
