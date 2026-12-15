/**
 * Estrutura dos chamados do Auvo, sem os dados deles, para a decisão D3 (mapeamento do AuvoDesk, RN-27): quais campos
 * trazem a prioridade, o primeiro atendimento e o encerramento. Usado pelo comando `auvo:ticket-fields`.
 *
 * Para cada campo (inclusive os de listas e objetos internos, como `tasks[].taskID`), mostra os tipos, quantos itens o
 * preenchem e quantos valores parecem data, com o formato (dígitos trocados por 9).
 *
 * Valores só aparecem em **campos de opção**, por lista de permissão, e só os que passam em todas as condições:
 * - o nome do campo termina num termo de prioridade, situação, tipo, categoria, nível, urgência, criticidade ou SLA,
 *   com ou sem `Id`, `Name`, `Description` ou `Code` (`priority`, `ticketStatusDescription`, `priorityId`); ou o campo é
 *   um rótulo genérico (`id`, `name`, `description`...) cujo pai direto é um desses (`priority.description`);
 * - nenhuma palavra do caminho indica pessoa ou dado pessoal (`requester.*`, `customerType`, `statusChangedBy`);
 * - o valor aparece em pelo menos `MIN_TICKETS_PER_VALUE` chamados, tem até 40 caracteres e não tem cara de e-mail,
 *   telefone ou documento.
 * Os outros valores de um campo de opção só entram na conta dos ocultos.
 *
 * Campos personalizados (pai com `custom` ou `personaliz`): o rótulo de cada um (`name`, `description`...) conta
 * como campo de opção. O valor de um rótulo de opção ("Prioridade", "Tipo de chamado") vira um campo à parte,
 * `customFields[].value «Prioridade»`, com as mesmas regras.
 * Chaves que não parecem nome de campo (com espaço, `@`, começando por dígito) aparecem como `<chave>`.
 */

const MAX_DEPTH = 5;
const MAX_FIELDS = 400;
const MAX_DISTINCT_TRACKED = 500;
const MAX_SHOWN_VALUES = 20;
const MAX_VALUE_LENGTH = 40;
/** Chamados distintos em que um valor precisa aparecer para ser mostrado. */
export const MIN_TICKETS_PER_VALUE = 3;

const CHOICE_TERMS =
  'priority|prioridade|status|situacao|situation|state|estado|fase|phase|stage|etapa|type|tipo|category|categoria|level|nivel|urgency|urgencia|severity|severidade|criticality|criticidade|gravidade|sla|kind';
/** Campo de opção pelo próprio nome (palavras sem acento, minúsculas e juntas: `ticketstatusdescription`). */
const CHOICE_FIELD = new RegExp(`(${CHOICE_TERMS})(id|name|nome|description|descricao|desc|code|codigo|label)?$`);
/** Termo de opção como palavra inteira, para os rótulos de campos personalizados ("Tipo de chamado"). */
const CHOICE_WORD = new RegExp(`^(${CHOICE_TERMS})$`);
/** Rótulo genérico: é campo de opção quando o pai direto é. */
const GENERIC_LABEL = /^(id|code|codigo|name|nome|description|descricao|desc|title|titulo|label|rotulo|value|valor)$/;
const CUSTOM_PARENT = /(custom|personaliz)/;
const CUSTOM_LABEL = /^(name|nome|description|descricao|label|rotulo|title|titulo|question|pergunta|fieldname|campo)$/;
const CUSTOM_VALUE = /^(value|valor|answer|resposta|response)$/;
/** Palavras de pessoa ou dado pessoal, inteiras e sem acento (`responsableUserName` → `responsable`, `user`, `name`). */
const PERSONAL_WORDS = new Set(
  (
    'mail email phone telephone telefone fone celular cell mobile whatsapp whats cpf cnpj rg document documento address ' +
    'endereco street rua cep zip zipcode city cidade neighborhood bairro complement complemento user usuario username login ' +
    'token key chave password senha secret signature assinatura photo foto image imagem url link latitude longitude lat lng ' +
    'lon geo geolocation contact contato manager gestor responsible responsable responsavel requester requestor solicitante ' +
    'owner dono attendant atendente technician tecnico agent agente assignee operator operador author autor person pessoa ' +
    'people employee funcionario collaborator colaborador sindico morador resident client cliente customer by member membro ' +
    'leader lider'
  ).split(' '),
);
const SAFE_KEY = /^[\p{L}_][\p{L}\p{N}_-]{0,39}$/u;
const DATE = /^(\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?|\d{2}\/\d{2}\/\d{4}( \d{2}:\d{2}(:\d{2})?)?)$/;
const looksPersonal = (text: string) => text.includes('@') || text.replace(/\D/g, '').length >= 8;

export interface FieldSummary {
  /** Caminho do campo: `priority`, `tasks[].taskID`, `customer.id`, `customFields[].value «Prioridade»`. */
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
  /** Campo de opção sem palavra de pessoa no caminho: só nele algum valor pode aparecer. */
  choice: boolean;
  /** Valores mostrados e quantas vezes aparecem, do mais comum ao menos comum. */
  values: { value: string; count: number }[];
  /** Ocorrências preenchidas de um campo de opção, fora as datas, que não aparecem. */
  hiddenValues: number;
}

export interface FieldReport {
  fields: FieldSummary[];
  /** Campos além do limite de linhas, não listados. */
  omittedFields: number;
}

interface ValueCount {
  count: number;
  tickets: number;
  lastTicket: number;
}

interface Acc {
  /** Prefixo do objeto que contém o campo (`''`, `tasks[].`); `null` = o total é o número de vezes que apareceu. */
  parent: string | null;
  choice: boolean;
  seen: number;
  types: Set<string>;
  present: number;
  primitive: boolean;
  dates: number;
  dateFormats: Map<string, number>;
  values: Map<string, ValueCount>;
  /** Ocorrências de valores além do limite de valores distintos acompanhados. */
  untracked: number;
}

const normalizeName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
/** Palavras de um nome de campo ou rótulo: separa camelCase, siglas, `_`, `-` e espaços. */
const wordsOf = (name: string) =>
  name
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(normalizeName);
const joined = (name: string | undefined) => (name === undefined ? '' : wordsOf(name).join(''));
const typeOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const safeKey = (key: string) => (SAFE_KEY.test(key) && !looksPersonal(key) ? key : '<chave>');
const segmentsOf = (path: string) => path.split(/\.|\[\]/).filter(Boolean);
const hasPersonalWord = (name: string) => wordsOf(name).some((word) => PERSONAL_WORDS.has(word));

/** Campo de opção pelo nome (lista de permissão), sem palavra de pessoa no caminho. */
function isChoiceField(path: string): boolean {
  const segments = segmentsOf(path);
  if (segments.some(hasPersonalWord)) return false;
  const key = joined(segments.at(-1));
  const parent = joined(segments.at(-2));
  return CHOICE_FIELD.test(key) || (GENERIC_LABEL.test(key) && CHOICE_FIELD.test(parent)) || (CUSTOM_LABEL.test(key) && CUSTOM_PARENT.test(parent));
}

export function describeFields(items: readonly unknown[]): FieldReport {
  const fields = new Map<string, Acc>();
  /** Quantas vezes cada objeto pai foi visto (`''` = os chamados; `tasks[].` = os elementos de `tasks`). */
  const parents = new Map<string, number>();
  const omitted = new Set<string>();

  const accOf = (path: string, parent: string | null, choice: boolean): Acc | null => {
    let acc = fields.get(path);
    if (!acc) {
      if (fields.size >= MAX_FIELDS) {
        omitted.add(path);
        return null;
      }
      acc = { parent, choice, seen: 0, types: new Set(), present: 0, primitive: false, dates: 0, dateFormats: new Map(), values: new Map(), untracked: 0 };
      fields.set(path, acc);
    }
    return acc;
  };

  const visitObject = (object: Record<string, unknown>, prefix: string, depth: number, ticket: number) => {
    parents.set(prefix, (parents.get(prefix) ?? 0) + 1);
    for (const [key, value] of Object.entries(object)) {
      const safe = safeKey(key);
      const path = `${prefix}${safe}`;
      // Várias chaves viram a mesma `<chave>`: o total passa a ser o número de ocorrências.
      record(path, value, depth, ticket, safe === key ? prefix : null, isChoiceField(path));
    }
    if (prefix.endsWith('[].') && CUSTOM_PARENT.test(joined(segmentsOf(prefix).at(-1)))) customField(object, prefix, depth, ticket);
  };

  /** Campo personalizado com rótulo de opção: o valor vira o campo `<lista>[].value «Rótulo»`. */
  const customField = (object: Record<string, unknown>, prefix: string, depth: number, ticket: number) => {
    const entries = Object.entries(object);
    const label = entries.find(([key, value]) => CUSTOM_LABEL.test(joined(key)) && typeof value === 'string')?.[1];
    const answer = entries.find(([key]) => CUSTOM_VALUE.test(joined(key)));
    if (typeof label !== 'string' || !answer) return;
    const text = label.trim();
    if (text.length > MAX_VALUE_LENGTH || looksPersonal(text) || hasPersonalWord(text)) return;
    if (!wordsOf(text).some((word) => CHOICE_WORD.test(word))) return;
    record(`${prefix}${safeKey(answer[0])} «${text}»`, answer[1], depth, ticket, null, true);
  };

  const record = (path: string, value: unknown, depth: number, ticket: number, parent: string | null, choice: boolean) => {
    const acc = accOf(path, parent, choice);
    if (!acc) return;
    acc.seen++;
    acc.types.add(typeOf(value));
    const filled = value !== null && value !== undefined && !(typeof value === 'string' && value.trim() === '') && !(Array.isArray(value) && value.length === 0);
    if (!filled) return;
    acc.present++;
    if (Array.isArray(value)) {
      if (depth >= MAX_DEPTH) return;
      for (const element of value) {
        if (isRecord(element)) visitObject(element, `${path}[].`, depth + 1, ticket);
        else record(`${path}[]`, element, depth + 1, ticket, null, isChoiceField(`${path}[]`));
      }
      return;
    }
    if (isRecord(value)) {
      if (depth < MAX_DEPTH) visitObject(value, `${path}.`, depth + 1, ticket);
      return;
    }
    acc.primitive = true;
    const text = String(value).trim();
    if (typeof value === 'string' && DATE.test(text)) {
      acc.dates++;
      const format = text.replace(/\d/g, '9');
      acc.dateFormats.set(format, (acc.dateFormats.get(format) ?? 0) + 1);
      return;
    }
    // Fora dos campos de opção, o valor nem é guardado.
    if (!acc.choice) return;
    const known = acc.values.get(text);
    if (known) {
      known.count++;
      if (known.lastTicket !== ticket) {
        known.tickets++;
        known.lastTicket = ticket;
      }
    } else if (acc.values.size < MAX_DISTINCT_TRACKED) {
      acc.values.set(text, { count: 1, tickets: 1, lastTicket: ticket });
    } else {
      acc.untracked++;
    }
  };

  items.forEach((item, ticket) => {
    if (isRecord(item)) visitObject(item, '', 0, ticket);
  });

  const summaries = [...fields.entries()].map(([path, acc]): FieldSummary => {
    const choice = acc.choice && acc.primitive;
    const shown = choice
      ? [...acc.values.entries()]
          .filter(([value, c]) => c.tickets >= MIN_TICKETS_PER_VALUE && value.length <= MAX_VALUE_LENGTH && !looksPersonal(value))
          .map(([value, c]) => ({ value, count: c.count }))
          .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'pt-BR'))
          .slice(0, MAX_SHOWN_VALUES)
      : [];
    const occurrences = [...acc.values.values()].reduce((sum, c) => sum + c.count, 0) + acc.untracked;
    return {
      path,
      types: [...acc.types].sort(),
      present: acc.present,
      total: acc.parent === null ? acc.seen : (parents.get(acc.parent) ?? 0),
      dates: acc.dates,
      dateFormats: [...acc.dateFormats.entries()].map(([format, count]) => ({ format, count })).sort((a, b) => b.count - a.count || a.format.localeCompare(b.format)),
      choice,
      values: shown,
      hiddenValues: choice ? occurrences - shown.reduce((sum, v) => sum + v.count, 0) : 0,
    };
  });
  return { fields: summaries.sort((a, b) => a.path.localeCompare(b.path)), omittedFields: omitted.size };
}

/** Linhas para o operador: um cabeçalho e uma tabela Markdown, pronta para colar. */
export function formatFieldReport(report: FieldReport, meta: { period: string; count: number; maxPages: number }): string[] {
  const cell = (text: string) => text.replace(/\|/g, '\\|');
  const lines = [
    `Chamados do Auvo · competência ${meta.period} · ${meta.count} lido(s), até ${meta.maxPages} página(s)`,
    `Só a estrutura dos campos. Valores aparecem apenas em campos de prioridade, situação, tipo, categoria, nível e SLA, e só os que se repetem em ${MIN_TICKETS_PER_VALUE} chamados ou mais; os outros contam como ocultos.`,
    'Confira cada valor antes de compartilhar: um texto digitado num campo de opção aparece se estiver repetido.',
    '',
    '| Campo | Tipos | Preenchido | Datas (formato) | Valores |',
    '|---|---|---|---|---|',
  ];
  for (const f of report.fields) {
    const dates = f.dates ? `${f.dates} (${f.dateFormats.map((d) => `${d.format} ×${d.count}`).join(', ')})` : '-';
    const parts = f.values.map((v) => `"${v.value}" ×${v.count}`);
    if (f.hiddenValues > 0) parts.push(`+${f.hiddenValues} oculto(s)`);
    const scalar = f.types.some((t) => t === 'string' || t === 'number' || t === 'boolean');
    const values = f.choice ? parts.join(' · ') || '-' : scalar ? 'não mostrados' : '-';
    lines.push(`| ${cell(f.path)} | ${f.types.join(', ')} | ${f.present}/${f.total} | ${cell(dates)} | ${cell(values)} |`);
  }
  if (report.omittedFields > 0) lines.push('', `+${report.omittedFields} campo(s) além do limite de ${MAX_FIELDS} linhas, não listados.`);
  return lines;
}
