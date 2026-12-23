import { describe, expect, it } from 'vitest';
import { rawAuvoCustomer } from '../../../../test/fakes/auvo.js';
import { CUSTOMER_LIMITS, importCustomerItemSchema } from '../../customers/customers.schemas.js';
import { AuvoError } from './auvo.client.js';
import { normalizeAuvoCustomer } from './auvo.customers.js';

describe('normalizeAuvoCustomer', () => {
  it('mapeia o cadastro do Auvo para o item de importação do B03', () => {
    const item = normalizeAuvoCustomer(rawAuvoCustomer(42, { email: ['a@cliente.invalid', 'b@cliente.invalid'], phoneNumber: ['(00) 1111-1111', '(00) 2222-2222'] }));
    expect(item).toEqual({
      sourceId: '42',
      name: 'Cliente Fictício 42',
      active: true,
      document: '00.000.000/0001-00',
      address: 'Rua Exemplo, 100',
      city: 'Cidade Teste',
      contact: 'Pessoa Contato',
      email: 'a@cliente.invalid, b@cliente.invalid',
      phone: '(00) 1111-1111, (00) 2222-2222',
      attributes: { externalId: 'EXT-42' },
    });
    expect(importCustomerItemSchema.parse(item)).toEqual(item);
  });

  it('usa `name` quando existe; campos vazios ficam de fora; `active: false` é preservado; sem `externalId`, `attributes` vai vazio (D9)', () => {
    const item = normalizeAuvoCustomer({ id: '7', name: '  Nome Principal ', description: 'Descrição', active: false, cpfCnpj: '', email: [], city: null, externalId: '' });
    expect(item).toEqual({ sourceId: '7', name: 'Nome Principal', active: false, attributes: {} });
  });

  it('corta no limite do cadastro para que a importação aceite o item', () => {
    const long = 'x'.repeat(400);
    const item = normalizeAuvoCustomer({ id: '9'.repeat(100), description: long, cpfCnpj: '1'.repeat(40), address: long, externalId: long });
    expect(item.sourceId).toHaveLength(CUSTOMER_LIMITS.sourceId);
    expect(item.name).toHaveLength(CUSTOMER_LIMITS.name);
    expect(item.document).toHaveLength(CUSTOMER_LIMITS.document);
    expect(item.address).toHaveLength(CUSTOMER_LIMITS.text);
    expect(importCustomerItemSchema.safeParse(item).success).toBe(true);
  });

  it.each([
    ['sem ID', { description: 'Sem id' }],
    ['sem nome', { id: 3 }],
    ['nome só com espaços', { id: 3, name: '   ' }],
    ['não é objeto', 'texto'],
  ])('%s → erro do Auvo, sem importar nada', (_, raw) => {
    expect(() => normalizeAuvoCustomer(raw)).toThrow(AuvoError);
    expect(() => normalizeAuvoCustomer(raw)).toThrow('Um cadastro retornou sem ID ou nome.');
  });
});
