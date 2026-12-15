import { z } from 'zod';
import { describeFields, formatFieldReport } from '../../modules/integrations/auvo/auvo.fields.js';
import type { AuvoService } from '../../modules/integrations/auvo/auvo.service.js';
import { Errors } from '../../shared/errors.js';
import { parseCliArgs } from '../_shared.js';

export const TICKET_FIELDS_USAGE = 'Uso: auvo:ticket-fields -- --period <AAAA-MM> [--pages <1 a 40>] [--org <uuid da organização>]';
const DEFAULT_PAGES = 3;

export interface TicketFieldsDeps {
  auvo: Pick<AuvoService, 'sampleTickets' | 'configuredOrganizations'>;
  log: { info(obj: object, msg: string): void };
  out: (line: string) => void;
}

/**
 * Corpo do comando `auvo:ticket-fields` (D3): valida os argumentos, escolhe a organização com o Auvo configurado,
 * lê a amostra de chamados e imprime a estrutura deles, com as regras de `auvo.fields.ts`. O log leva só contagens.
 */
export async function runTicketFields(argv: string[], deps: TicketFieldsDeps): Promise<void> {
  const values = parseCliArgs({ period: { type: 'string' }, pages: { type: 'string' }, org: { type: 'string' } }, TICKET_FIELDS_USAGE, argv);
  if (!values.period || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(values.period)) {
    throw Errors.validation(`Informe a competência no formato AAAA-MM. ${TICKET_FIELDS_USAGE}`);
  }
  const pages = values.pages === undefined ? DEFAULT_PAGES : /^\d{1,2}$/.test(values.pages) ? Number(values.pages) : Number.NaN;
  if (!(pages >= 1 && pages <= 40)) throw Errors.validation(`--pages vai de 1 a 40. ${TICKET_FIELDS_USAGE}`);
  if (values.org !== undefined && !z.uuid().safeParse(values.org).success) {
    throw Errors.validation(`--org precisa ser o UUID da organização. ${TICKET_FIELDS_USAGE}`);
  }

  let organizationId = values.org;
  if (organizationId === undefined) {
    const configured = await deps.auvo.configuredOrganizations();
    if (configured.length > 1) throw Errors.validation(`Há ${configured.length} organizações com o Auvo configurado: informe --org. ${TICKET_FIELDS_USAGE}`);
    organizationId = configured[0];
    if (organizationId === undefined) throw Errors.unprocessable('Nenhuma organização tem o Auvo configurado. Configure a conexão em Integrações.');
  }

  const tickets = await deps.auvo.sampleTickets(organizationId, values.period, pages);
  deps.log.info({ organizationId, period: values.period, pages, count: tickets.length }, 'auvo_ticket_fields_read');
  const report = formatFieldReport(describeFields(tickets), { period: values.period, count: tickets.length, maxPages: pages });
  for (const line of report) deps.out(line);
  if (tickets.length === 0) deps.out('Nenhum chamado nesta competência. Tente outra, com chamados abertos ou encerrados.');
}
