/**
 * Estrutura dos chamados do Auvo, sem os dados deles, para a decisão D3 (mapeamento do AuvoDesk, RN-27): quais campos
 * trazem a prioridade, o primeiro atendimento e o encerramento. Usado pelo comando `auvo:ticket-fields`.
 *
 * Para cada campo (inclusive os de listas e objetos internos, como `tasks[].taskID`), mostra os tipos, quantos itens o
 * preenchem, quantos valores parecem data, com o formato (dígitos trocados por 9), e a contagem de `true` e `false`.
 *
 * Valores de texto e número só aparecem em **campos de opção**, por lista de permissão, e só os que passam em todas
 * as condições:
 * - o nome do campo termina num termo de prioridade, situação, tipo, categoria, nível, urgência, criticidade ou SLA,
 *   no singular ou no plural, com ou sem `Id`, `Name`, `Description` ou `Code` (`priority`, `ticketStatusDescription`,
 *   `priorityId`); ou o campo é um rótulo genérico (`id`, `name`, `description`...) cujo pai direto é um desses
 *   (`priority.description`);
 * - nenhuma palavra do caminho indica pessoa ou dado pessoal, no singular ou no plural (`requester.*`, `customers[].*`,
 *   `statusChangedBy`). Exceção: no próprio nome do campo, antes de um termo de tipo (`userType`, `customerType`);
 * - o valor aparece em pelo menos `MIN_TICKETS_PER_VALUE` chamados, tem até 40 caracteres e não tem cara de e-mail,
 *   telefone ou documento.
 * Os outros valores de um campo de opção só entram na conta dos ocultos.
 *
 * Campos personalizados (lista com a palavra `custom` ou `personalizado` no nome, sem palavra de pessoa no caminho):
 * a primeira chave de rótulo de cada item (`description`, `name`, `customFieldDescription`...) conta como campo de
 * opção. O valor de um rótulo de opção ("Prioridade", "Tipo de chamado") vira um campo à parte,
 * `customFields[].value «Prioridade»`, se o rótulo estiver em `MIN_TICKETS_PER_VALUE` chamados, com as mesmas regras.
 *
 * Chaves que não parecem nome de campo (com espaço, `@`, começando por dígito) aparecem como `<chave>`, e também todas
 * as de um objeto com mais de 30 chaves diferentes na amostra (um mapa por nome ou login, não um cadastro de campos).
 */

const MAX_DEPTH = 5;
const MAX_FIELDS = 400;
const MAX_KEYS_PER_OBJECT = 30;
const MAX_DISTINCT_TRACKED = 500;
const MAX_SHOWN_VALUES = 20;
const MAX_VALUE_LENGTH = 40;
/** Chamados distintos em que um valor (ou o rótulo de um campo personalizado) precisa aparecer para ser mostrado. */
export const MIN_TICKETS_PER_VALUE = 3;
const HIDDEN_KEY = '<chave>';

const CHOICE_TERMS = [
  'priority|priorities|prioridade|prioridades',
  'status|statuses|situacao|situacoes|situation|situations|state|states|estado|estados',
  'fase|fases|phase|phases|stage|stages|etapa|etapas',
  'type|types|tipo|tipos|kind|kinds|category|categories|categoria|categorias',
  'level|levels|nivel|niveis|urgency|urgencia|severity|severidade|criticality|criticidade|gravidade|sla',
].join('|');
const LABEL_SUFFIX = '(id|name|nome|description|descricao|desc|code|codigo|label)?';
/** Campo de opção pelo próprio nome (palavras sem acento, minúsculas e juntas: `ticketstatusdescription`). */
const CHOICE_FIELD = new RegExp(`(${CHOICE_TERMS})${LABEL_SUFFIX}$`);
/** Termo de tipo no fim do nome: aceita palavra de pessoa antes, no próprio nome (`usertype`, `authortype`). */
const KIND_FIELD = new RegExp(`(type|types|tipo|tipos|kind|kinds)${LABEL_SUFFIX}$`);
/** Termo de opção como palavra inteira, para os rótulos de campos personalizados ("Tipo de chamado"). */
const CHOICE_WORD = new RegExp(`^(${CHOICE_TERMS})$`);
/** Rótulo genérico: é campo de opção quando o pai direto é. */
const GENERIC_LABEL = /^(id|code|codigo|name|nome|description|descricao|desc|title|titulo|label|rotulo|value|valor)$/;
/** Chave de rótulo e de valor num item de campo personalizado, pelo fim do nome (`customfielddescription`). */
const CUSTOM_LABEL = /(name|nome|description|descricao|label|rotulo|title|titulo|question|pergunta|campo)$/;
const CUSTOM_VALUE = /(value|valor|answer|resposta|response)$/;
/** Palavras de pessoa ou dado pessoal, inteiras e sem acento (`responsableUserName` → `responsable`, `user`, `name`). */
const PERSONAL_WORDS = new Set(
  (
    'mail email phone telephone telefone fone celular cell mobile whatsapp whats cpf cnpj rg document documento address ' +
    'endereco street rua cep zip zipcode city cidade neighborhood bairro complement complemento user usuario username login ' +
    'token key chave password senha secret signature assinatura photo foto image imagem url link latitude longitude lat lng ' +
    'lon geo geolocation contact contato manager gestor responsible responsable responsavel responsaveis requester ' +
    'requestor solicitante owner dono attendant atendente technician tecnico agent agente assignee operator operador ' +
    'author autor person pessoa people employee funcionario collaborator colaborador sindico morador resident client ' +
    'cliente customer by member membro leader lider'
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
  /** Contagem de `true` e `false`, quando o campo tem booleanos. */
  booleans: { true: number; false: number } | null;
  /** Ocorrências de texto ou número que não parecem data. */
  otherValues: number;
  /** Campo de opção sem palavra de pessoa no caminho: só nele algum texto ou número pode aparecer. */
  choice: boolean;
  /** Valores mostrados e quantas vezes aparecem, do mais comum ao menos comum. */
  values: { value: string; count: number }[];
  /** Ocorrências de texto ou número de um campo de opção que não aparecem. */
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
  dates: number;
  dateFormats: Map<string, number>;
  trues: number;
  falses: number;
  others: number;
  values: Map<string, ValueCount>;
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
/** Palavra de pessoa, também no plural (`customers`, `clientes`, `atendentes`). */
const isPersonalWord = (word: string) => PERSONAL_WORDS.has(word) || PERSONAL_WORDS.has(word.replace(/s$/, '')) || PERSONAL_WORDS.has(word.replace(/es$/, ''));
const hasPersonalWord = (name: string) => wordsOf(name).some(isPersonalWord);
const isCustomList = (name: string) => wordsOf(name).some((word) => word === 'custom' || /^personalizad[ao]s?$/.test(word));
const typeOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const safeKey = (key: string) => (SAFE_KEY.test(key) && !looksPersonal(key) ? key : HIDDEN_KEY);
const segmentsOf = (path: string) => path.split(/\.|\[\]/).filter(Boolean);

/** Campo de opção pelo nome (lista de permissão), sem palavra de pessoa no caminho. */
function isChoiceField(path: string): boolean {
  const segments = segmentsOf(path);
  const key = segments.at(-1) ?? '';
  if (segments.slice(0, -1).some(hasPersonalWord)) return false;
  const name = joined(key);
  if (hasPersonalWord(key) && !KIND_FIELD.test(name)) return false;
  return CHOICE_FIELD.test(name) || (GENERIC_LABEL.test(name) && CHOICE_FIELD.test(joined(segments.at(-2))));
}

/** A primeira chave de rótulo de um item de campo personalizado, com texto. */
const customLabelKey = (object: Record<string, unknown>) =>
  Object.entries(object).find(([key, value]) => typeof value === 'string' && CUSTOM_LABEL.test(joined(key)) && !hasPersonalWord(key))?.[0];

const newAcc = (parent: string | null, choice: boolean): Acc => ({
  parent,
  choice,
  seen: 0,
  types: new Set(),
  present: 0,
  dates: 0,
  dateFormats: new Map(),
  trues: 0,
  falses: 0,
  others: 0,
  values: new Map(),
});

function mergeAcc(into: Acc, from: Acc): void {
  into.choice = false;
  into.seen += from.seen;
  into.present += from.present;
  into.dates += from.dates;
  into.trues += from.trues;
  into.falses += from.falses;
  into.others += from.others;
  for (const type of from.types) into.types.add(type);
  for (const [format, count] of from.dateFormats) into.dateFormats.set(format, (into.dateFormats.get(format) ?? 0) + count);
}

export function describeFields(items: readonly unknown[]): FieldReport {
  let fields = new Map<string, Acc>();
  /** Quantas vezes cada objeto pai foi visto (`''` = os chamados; `tasks[].` = os elementos de `tasks`). */
  let parents = new Map<string, number>();
  /** Chaves diferentes de cada objeto pai, até `MAX_KEYS_PER_OBJECT + 1`. */
  const childKeys = new Map<string, Set<string>>();
  /** Chamados em que aparece o rótulo de cada campo personalizado à parte. */
  const customLabels = new Map<string, { tickets: number; lastTicket: number }>();
  const omitted = new Set<string>();

  const accOf = (path: string, parent: string | null, choice: boolean): Acc | null => {
    let acc = fields.get(path);
    if (!acc) {
      if (fields.size >= MAX_FIELDS) {
        omitted.add(path);
        return null;
      }
      acc = newAcc(parent, choice);
      fields.set(path, acc);
    }
    // Um campo que uma vez não foi de opção (a chave de rótulo que noutro item guarda a resposta) não volta a ser.
    if (!choice) acc.choice = false;
    return acc;
  };

  const visitObject = (object: Record<string, unknown>, prefix: string, depth: number, ticket: number) => {
    parents.set(prefix, (parents.get(prefix) ?? 0) + 1);
    const segments = segmentsOf(prefix);
    const custom = prefix.endsWith('[].') && isCustomList(segments.at(-1) ?? '') && !segments.some(hasPersonalWord);
    const labelKey = custom ? customLabelKey(object) : undefined;
    let keys = childKeys.get(prefix);
    if (!keys) {
      keys = new Set();
      childKeys.set(prefix, keys);
    }
    for (const [key, value] of Object.entries(object)) {
      let safe = safeKey(key);
      if (keys.size <= MAX_KEYS_PER_OBJECT) keys.add(safe);
      else if (!keys.has(safe)) safe = HIDDEN_KEY; // mapa por dado: o resto das chaves já entra oculto
      const path = `${prefix}${safe}`;
      // Várias chaves viram a mesma `<chave>`: o total passa a ser o número de ocorrências.
      record(path, value, depth, ticket, safe === key ? prefix : null, (labelKey !== undefined && key === labelKey) || isChoiceField(path));
    }
    if (labelKey !== undefined) customField(object, prefix, labelKey, depth, ticket);
  };

  /** Campo personalizado com rótulo de opção: o valor vira o campo `<lista>[].value «Rótulo»`. */
  const customField = (object: Record<string, unknown>, prefix: string, labelKey: string, depth: number, ticket: number) => {
    const label = object[labelKey];
    const answer = Object.entries(object).find(([key]) => key !== labelKey && CUSTOM_VALUE.test(joined(key)));
    if (typeof label !== 'string' || !answer) return;
    const text = label.trim().replace(/\s+/g, ' ');
    if (text.length > MAX_VALUE_LENGTH || looksPersonal(text) || hasPersonalWord(text)) return;
    if (!wordsOf(text).some((word) => CHOICE_WORD.test(word))) return;
    const path = `${prefix}${safeKey(answer[0])} «${text}»`;
    const seen = customLabels.get(path) ?? { tickets: 0, lastTicket: -1 };
    if (seen.lastTicket !== ticket) customLabels.set(path, { tickets: seen.tickets + 1, lastTicket: ticket });
    record(path, answer[1], depth, ticket, null, true);
  };

  const record = (path: string, value: unknown, depth: number, ticket: number, parent: string | null, choice: boolean) => {
    // Além do limite, o campo não é guardado, mas o percurso segue para contar os campos internos não listados.
    const acc = accOf(path, parent, choice) ?? newAcc(parent, false);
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
    if (typeof value === 'boolean') {
      if (value) acc.trues++;
      else acc.falses++;
      return;
    }
    const text = String(value).trim();
    if (typeof value === 'string' && DATE.test(text)) {
      acc.dates++;
      const format = text.replace(/\d/g, '9');
      acc.dateFormats.set(format, (acc.dateFormats.get(format) ?? 0) + 1);
      return;
    }
    acc.others++;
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
    }
  };

  items.forEach((item, ticket) => {
    if (isRecord(item)) visitObject(item, '', 0, ticket);
  });

  // Objetos com mais de `MAX_KEYS_PER_OBJECT` chaves diferentes são mapas por dado: as primeiras chaves, que entraram
  // com o próprio nome, também viram `<chave>`, e os campos que coincidem se juntam, sem valores.
  const mapPrefixes: string[] = [];
  const collapse = (path: string) =>
    mapPrefixes.reduce((out, prefix) => {
      if (!out.startsWith(prefix)) return out;
      const rest = out.slice(prefix.length);
      const head = /^[^.[]+/.exec(rest)?.[0];
      return head === undefined || head === HIDDEN_KEY ? out : `${prefix}${HIDDEN_KEY}${rest.slice(head.length)}`;
    }, path);
  for (const [prefix, keys] of [...childKeys].sort(([a], [b]) => a.length - b.length)) {
    if (keys.size > MAX_KEYS_PER_OBJECT) mapPrefixes.push(collapse(prefix));
  }
  if (mapPrefixes.length > 0) {
    const merged = new Map<string, Acc>();
    for (const [path, acc] of fields) {
      const target = collapse(path);
      if (target !== path) {
        acc.choice = false;
        acc.parent = acc.parent === null || mapPrefixes.includes(collapse(acc.parent)) ? null : collapse(acc.parent);
      }
      const existing = merged.get(target);
      if (existing) mergeAcc(existing, acc);
      else merged.set(target, acc);
    }
    fields = merged;
    const mergedParents = new Map<string, number>();
    for (const [prefix, count] of parents) mergedParents.set(collapse(prefix), (mergedParents.get(collapse(prefix)) ?? 0) + count);
    parents = mergedParents;
  }

  const summaries: FieldSummary[] = [];
  for (const [path, acc] of fields) {
    // Campo personalizado à parte cujo rótulo não chegou a `MIN_TICKETS_PER_VALUE` chamados: fica de fora.
    const label = customLabels.get(path);
    if (label && label.tickets < MIN_TICKETS_PER_VALUE) continue;
    const choice = acc.choice && acc.others > 0;
    const shown = choice
      ? [...acc.values.entries()]
          .filter(([value, c]) => c.tickets >= MIN_TICKETS_PER_VALUE && value.length <= MAX_VALUE_LENGTH && !looksPersonal(value))
          .map(([value, c]) => ({ value, count: c.count }))
          .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'pt-BR'))
          .slice(0, MAX_SHOWN_VALUES)
      : [];
    summaries.push({
      path,
      types: [...acc.types].sort(),
      present: acc.present,
      total: acc.parent === null ? acc.seen : (parents.get(acc.parent) ?? 0),
      dates: acc.dates,
      dateFormats: [...acc.dateFormats.entries()].map(([format, count]) => ({ format, count })).sort((a, b) => b.count - a.count || a.format.localeCompare(b.format)),
      booleans: acc.trues + acc.falses > 0 ? { true: acc.trues, false: acc.falses } : null,
      otherValues: acc.others,
      choice,
      values: shown,
      hiddenValues: choice ? acc.others - shown.reduce((sum, v) => sum + v.count, 0) : 0,
    });
  }
  return { fields: summaries.sort((a, b) => a.path.localeCompare(b.path)), omittedFields: omitted.size };
}

/** Linhas para o operador: um cabeçalho e uma tabela Markdown, pronta para colar. */
export function formatFieldReport(report: FieldReport, meta: { period: string; count: number; maxPages: number }): string[] {
  const cell = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|');
  const lines = [
    `Chamados do Auvo · competência ${meta.period} · ${meta.count} lido(s), até ${meta.maxPages} página(s)`,
    `Só a estrutura dos campos. Textos e números aparecem apenas em campos de prioridade, situação, tipo, categoria, nível e SLA e nos rótulos dos campos personalizados, e só os que se repetem em ${MIN_TICKETS_PER_VALUE} chamados ou mais; os outros contam como ocultos.`,
    'Confira cada valor antes de compartilhar: um texto digitado num campo de opção aparece se estiver repetido.',
    '',
    '| Campo | Tipos | Preenchido | Datas (formato) | Valores |',
    '|---|---|---|---|---|',
  ];
  for (const f of report.fields) {
    const dates = f.dates ? `${f.dates} (${f.dateFormats.map((d) => `${d.format} ×${d.count}`).join(', ')})` : '-';
    const parts = f.booleans ? [`true ×${f.booleans.true}`, `false ×${f.booleans.false}`] : [];
    if (f.choice) {
      parts.push(...f.values.map((v) => `"${v.value}" ×${v.count}`));
      if (f.hiddenValues > 0) parts.push(`+${f.hiddenValues} oculto(s)`);
    } else if (f.otherValues > 0) {
      parts.push(f.booleans ? 'demais não mostrados' : 'não mostrados');
    }
    const values = parts.join(' · ') || (f.dates > 0 ? 'só datas' : '-');
    lines.push(`| ${cell(f.path)} | ${f.types.join(', ')} | ${f.present}/${f.total} | ${cell(dates)} | ${cell(values)} |`);
  }
  if (report.omittedFields > 0) lines.push('', `+${report.omittedFields} campo(s) além do limite de ${MAX_FIELDS} linhas, não listados.`);
  return lines;
}
