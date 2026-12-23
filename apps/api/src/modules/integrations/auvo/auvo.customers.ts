import { CUSTOMER_LIMITS, type ImportCustomerItem } from '../../customers/customers.schemas.js';
import { AuvoError } from './auvo.client.js';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Texto do Auvo cortado no limite do cadastro, como na versão Sites. Aqui o corte é proposital: a
 * pré-visualização devolve itens que a importação do B03 aceita sem `400` por um campo longo do Auvo.
 */
const clean = (value: unknown, max: number = CUSTOMER_LIMITS.text) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, max).trim() : '';

/** O Auvo devolve e-mails e telefones como lista: juntados com ", ", como na versão Sites. */
const joined = (value: unknown) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string' || typeof v === 'number').join(', ') : value);

/**
 * Converte um cliente do Auvo no item de importação do B03 (`POST /api/customers/import` com `source: auvo`).
 * Campos sem valor ficam de fora; `externalId` vai para `attributes`, sempre presente: vazio, limpa o valor gravado (D9). Sem ID ou nome → `AuvoError`.
 */
export function normalizeAuvoCustomer(raw: unknown): ImportCustomerItem {
  const r = isRecord(raw) ? raw : {};
  const sourceId = clean(r.id, CUSTOMER_LIMITS.sourceId);
  const name = clean(r.name || r.description, CUSTOMER_LIMITS.name);
  if (!sourceId || !name) {
    throw new AuvoError('Um cadastro retornou sem ID ou nome. O mapeamento precisa ser conferido antes da importação.', {
      resource: 'customers',
      upstreamStatus: null,
    });
  }
  const fields = {
    document: clean(r.cpfCnpj, CUSTOMER_LIMITS.document),
    address: clean(r.address),
    city: clean(r.city),
    contact: clean(r.manager),
    email: clean(joined(r.email)),
    phone: clean(joined(r.phoneNumber)),
  };
  const externalId = clean(r.externalId, CUSTOMER_LIMITS.attributeValue);
  return {
    sourceId,
    name,
    active: r.active !== false,
    ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== '')),
    attributes: externalId ? { externalId } : {},
  };
}
