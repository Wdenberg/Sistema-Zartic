/**
 * Estrutura dos chamados do Auvo, sem os dados deles, para a decisão D3 (mapeamento do AuvoDesk, RN-27): quais campos
 * trazem a prioridade, o primeiro atendimento e o encerramento. Usado pelo comando `auvo:ticket-fields`.
 *
 * Para cada campo (inclusive os de listas, como `tasks[].taskID`), mostra os tipos, quantos itens o preenchem e
 * quantos valores parecem data, com o formato (dígitos trocados por 9). Valores só aparecem quando o campo é uma lista
 * curta de opções, como prioridade e situação. As condições são todas estas:
 * - nenhuma parte do caminho indica dado pessoal (`requester.email`, `customerName`, `userToName`);
 * - o nome do campo não indica texto livre (`title`, `description`, `value`) nem identificador (`id`, `taskID`), a menos
 *   que ele ou o pai indiquem uma lista de opções (`priority.description`, `ticketStatusDescription`, `priorityId`);
 * - os valores não parecem data nem dado pessoal (e-mail, telefone, documento; nome próprio, fora das listas de opções);
 * - há até 20 valores diferentes, de até 40 caracteres;
 * - os valores se repetem: no máximo um valor diferente para cada dois itens.
 */

const MAX_DEPTH = 4;
const MAX_DISTINCT_TRACKED = 200;
const MAX_SHOWN_VALUES = 20;
const MAX_VALUE_LENGTH = 40;

// Nomes sem acento e minúsculos (`normalizeName`); os trechos casam em qualquer posição (`customerName`).
/** Dado pessoal ou segredo, em qualquer parte do caminho: os valores nunca aparecem. */
const PERSONAL_NAME =
  /(mail|phone|fone|celular|whats|cpf|cnpj|rg$|document|address|endereco|street|rua|cep|zip|city|cidade|user|usuario|login|token|key|chave|password|senha|secret|signature|assinatura|photo|foto|image|imagem|url|link|latitude|longitude|geo|contact|contato|manager|gestor|respons|requester|solicitante|owner|attendant|atendente|technician|tecnico|agent|assignee|operator|operador|author|autor|createdby|person|pessoa|employee|funcionario|colaborador|sindico|morador|resident|client|customer|cliente)/;
/** Texto livre ou valor genérico: oculto, a menos que o campo ou o pai indique uma lista de opções. */
const FREE_TEXT_NAME =
  /(name|nome|description|descri|title|titulo|message|mensagem|note|nota|comment|coment|obs|report|relato|text|answer|resposta|question|pergunta|value|valor|content|conteudo|label)/;
/** Lista de opções: prioridade, situação, tipo... */
const CHOICE_NAME =
  /(priorit|prioridade|status|situation|situac|stage|etapa|type|tipo|categor|origin|origem|channel|canal|department|departamento|team|equipe|queue|fila|urgen|severit|gravidade|level|nivel|sla|kind)/;
/** Identificadores (`id`, `customerId`, `taskID`, `ticket_id`), no nome original. */
const ID_NAME = /(^id$|Id$|ID$|_id$)/;
/** Duas ou mais palavras com inicial maiúscula, como um nome próprio. */
const PROPER_NAME = /^\p{Lu}\p{Ll}+( (d[aeo]s?|\p{Lu}\p{Ll}+))+$/u;
const DATE = /^(\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?|\d{2}\/\d{2}\/\d{4}( \d{2}:\d{2}(:\d{2})?)?)$/;
const PERSONAL_VALUE = (value: string) => value.includes('@') || value.replace(/\D/g, '').length >= 8;

export interface FieldSummary {
  /** Caminho do campo: `priority`, `tasks[].taskID`, `customer.id`. */
  path: string;
  /** Tipos vistos, em ordem alfabética: `array`, `boolean`, `null`, `number`, `object`, `string`. */
  types: string[];
  /** Itens com o campo preenchido (não nulo, texto não vazio, lista não vazia). */
  present: number;
  /** Itens em que o campo podia estar: os chamados ou os elementos da lista que o contém. */
  total: number;
  /** Valores preenchidos que parecem data. */
  dates: number;
  /** Formatos das datas, com os dígitos trocados por 9, e quantas vezes aparecem. */
  dateFormats: { format: string; count: number }[];
  /** Valores e contagem, só de campos que são lista curta de opções; senão `null` e o motivo em `hiddenReason`. */
  values: { value: string; count: number }[] | null;
  hiddenReason: string | null;
}

interface Acc {
  /** Vezes que o campo apareceu, preenchido ou não. */
  seen: number;
  types: Set<string>;
  present: number;
  dates: number;
  dateFormats: Map<string, number>;
  values: Map<string, number>;
  overflow: boolean;
  longValue: boolean;
  personalValue: boolean;
  properName: boolean;
  primitive: boolean;
}

const normalizeName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const typeOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Por que os valores do campo não aparecem; `null` quando ele é uma lista curta de opções. */
function hiddenReasonOf(path: string, acc: Acc): string | null {
  const segments = path.split(/\.|\[\]/).filter(Boolean);
  const key = segments.at(-1) ?? path;
  if (segments.some((segment) => PERSONAL_NAME.test(normalizeName(segment)))) return 'o nome indica dado pessoal';
  const choice = segments.slice(-2).some((segment) => CHOICE_NAME.test(normalizeName(segment)));
  if (!choice && FREE_TEXT_NAME.test(normalizeName(key))) return 'o nome indica texto livre';
  if (!choice && ID_NAME.test(key)) return 'identificador';
  if (acc.dates > 0) return 'datas';
  if (acc.personalValue || (!choice && acc.properName)) return 'valores com cara de dado pessoal';
  if (acc.longValue) return 'valores longos';
  if (acc.overflow || acc.values.size > MAX_SHOWN_VALUES || acc.values.size > Math.max(1, Math.floor(acc.present / 2))) return 'muitos valores diferentes';
  return null;
}

export function describeFields(items: readonly unknown[]): FieldSummary[] {
  const fields = new Map<string, Acc>();
  /** Quantas vezes cada objeto pai foi visto (`''` = os chamados; `tasks[].` = os elementos de `tasks`). */
  const parents = new Map<string, number>();

  const accOf = (path: string): Acc => {
    let acc = fields.get(path);
    if (!acc) {
      acc = { seen: 0, types: new Set(), present: 0, dates: 0, dateFormats: new Map(), values: new Map(), overflow: false, longValue: false, personalValue: false, properName: false, primitive: false };
      fields.set(path, acc);
    }
    return acc;
  };

  const visitObject = (object: Record<string, unknown>, prefix: string, depth: number) => {
    parents.set(prefix, (parents.get(prefix) ?? 0) + 1);
    for (const [key, value] of Object.entries(object)) record(`${prefix}${key}`, value, depth);
  };

  const record = (path: string, value: unknown, depth: number) => {
    const acc = accOf(path);
    acc.seen++;
    acc.types.add(typeOf(value));
    const filled = value !== null && value !== undefined && !(typeof value === 'string' && value.trim() === '') && !(Array.isArray(value) && value.length === 0);
    if (!filled) return;
    acc.present++;
    if (Array.isArray(value)) {
      if (depth >= MAX_DEPTH) return;
      for (const element of value) {
        if (isRecord(element)) visitObject(element, `${path}[].`, depth + 1);
        else record(`${path}[]`, element, depth + 1);
      }
      return;
    }
    if (isRecord(value)) {
      if (depth < MAX_DEPTH) visitObject(value, `${path}.`, depth + 1);
      return;
    }
    acc.primitive = true;
    const text = String(value);
    if (typeof value === 'string' && DATE.test(text.trim())) {
      acc.dates++;
      const format = text.trim().replace(/\d/g, '9');
      acc.dateFormats.set(format, (acc.dateFormats.get(format) ?? 0) + 1);
      return;
    }
    if (text.length > MAX_VALUE_LENGTH) acc.longValue = true;
    if (PERSONAL_VALUE(text)) acc.personalValue = true;
    if (PROPER_NAME.test(text.trim())) acc.properName = true;
    if (acc.values.has(text) || acc.values.size < MAX_DISTINCT_TRACKED) acc.values.set(text, (acc.values.get(text) ?? 0) + 1);
    else acc.overflow = true;
  };

  for (const item of items) if (isRecord(item)) visitObject(item, '', 0);

  return [...fields.entries()]
    .map(([path, acc]) => {
      // Elemento de lista simples (`tags[]`): conta os elementos. Campo de objeto: conta os objetos que podiam tê-lo.
      const total = path.endsWith('[]') ? acc.seen : (parents.get(path.slice(0, path.lastIndexOf('.') + 1)) ?? 0);
      const hiddenReason = acc.primitive ? hiddenReasonOf(path, acc) : null;
      const values =
        acc.primitive && hiddenReason === null
          ? [...acc.values.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'pt-BR'))
          : null;
      return {
        path,
        types: [...acc.types].sort(),
        present: acc.present,
        total,
        dates: acc.dates,
        dateFormats: [...acc.dateFormats.entries()].map(([format, count]) => ({ format, count })).sort((a, b) => b.count - a.count || a.format.localeCompare(b.format)),
        values,
        hiddenReason,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** Linhas para o operador: um cabeçalho e uma tabela Markdown, pronta para colar. */
export function formatFieldReport(fields: readonly FieldSummary[], meta: { period: string; count: number; maxPages: number }): string[] {
  const cell = (text: string) => text.replace(/\|/g, '\\|');
  const lines = [
    `Chamados do Auvo · competência ${meta.period} · ${meta.count} lido(s), até ${meta.maxPages} página(s)`,
    'Só a estrutura: nenhum texto livre, nome, e-mail, telefone ou documento é impresso. Confira antes de compartilhar.',
    '',
    '| Campo | Tipos | Preenchido | Datas (formato) | Valores |',
    '|---|---|---|---|---|',
  ];
  for (const f of fields) {
    const dates = f.dates ? `${f.dates} (${f.dateFormats.map((d) => `${d.format} ×${d.count}`).join(', ')})` : '-';
    const values = f.values ? f.values.map((v) => `"${v.value}" ×${v.count}`).join(' · ') : f.hiddenReason ? `(oculto: ${f.hiddenReason})` : '-';
    lines.push(`| ${cell(f.path)} | ${f.types.join(', ')} | ${f.present}/${f.total} | ${cell(dates)} | ${cell(values)} |`);
  }
  return lines;
}
