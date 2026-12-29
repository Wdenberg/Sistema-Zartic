/**
 * Estrutura dos chamados do Auvo, sem os dados deles, para a decisão D3 (mapeamento do AuvoDesk, RN-27): quais campos
 * trazem a prioridade, o primeiro atendimento e o encerramento. Usado pelo comando `auvo:ticket-fields`.
 *
 * Para cada campo (inclusive os de listas e objetos internos, como `tasks[].taskID`), mostra os tipos, quantos itens o
 * preenchem, quantos valores parecem data, com o formato (dígitos trocados por 9), e a contagem de `true` e `false`.
 *
 * Valores de texto e número só aparecem em **campos de opção**, por lista de permissão, e só os que passam em todas
 * as condições:
 * - o nome do campo termina num termo de prioridade, importância, impacto, situação, tipo, categoria, nível, urgência,
 *   criticidade ou SLA, no singular ou no plural, com ou sem `Id`, `Name`, `Description` ou `Code` (`priority`,
 *   `ticketStatusDescription`, `priorityId`); ou o campo é um rótulo genérico (`id`, `name`, `description`...) cujo pai
 *   direto é um desses (`priority.description`);
 * - nenhuma palavra do caminho indica pessoa ou dado pessoal, no singular ou no plural (`requester.*`, `customers[].*`,
 *   `statusChangedBy`). Exceção, o tipo da pessoa: o termo de tipo como última palavra do nome, ou antes de um sufixo
 *   de rótulo (`userType`, `customerTypeDescription`), ou como pai direto de um rótulo de nome ou código
 *   (`authorType.description`; `value` e `title` não contam);
 * - o valor aparece em pelo menos `MIN_TICKETS_PER_VALUE` chamados, tem até 40 caracteres e não tem cara de e-mail,
 *   telefone ou documento.
 * Os outros valores de um campo de opção só entram na conta dos ocultos.
 *
 * Campos personalizados (lista com a palavra `custom` ou `personalizado` no nome, sem palavra de pessoa no caminho):
 * - a chave de rótulo do item (`description`, `name`, `customFieldDescription`...) é campo de opção quando o item tem
 *   uma só; com duas ou mais, não se sabe qual guarda a resposta, e nenhuma mostra valores;
 * - o valor de um rótulo de opção ("Prioridade", "Tipo de chamado") vira um campo à parte,
 *   `customFields[].value «Prioridade»`, com as mesmas regras, se o rótulo estiver em `MIN_TICKETS_PER_VALUE` chamados.
 *   Com mais de uma chave de rótulo, vale a primeira cujo texto tem termo de opção.
 *
 * Chaves que não parecem nome de campo (com espaço, `@`, começando por dígito, com 8 dígitos ou mais) aparecem como
 * `<chave>`. Um objeto interno com mais de 30 chaves diferentes na amostra e mais do dobro da média de chaves por
 * objeto (as chaves variam de um item para outro), ou com mais de 100 chaves, é um mapa por nome ou login: todas as
 * chaves dele viram `<chave>`, e os campos de dentro não mostram valores. O chamado em si nunca é mapa. Num objeto que
 * não chega a mapa, um nome ou login de uma palavra usado como chave aparece como campo.
 *
 * A tabela lista no máximo 400 campos, os mais rasos primeiro.
 */

const MAX_DEPTH = 5;
const MAX_FIELDS = 400;
/** Campos guardados no percurso; o limite de linhas vale depois de juntar as chaves dos mapas. */
const MAX_TRACKED_FIELDS = 2000;
/** Objeto interno com mais chaves diferentes que isto na amostra, e mais do dobro da média de chaves por objeto, é mapa por dado. */
const MAP_MIN_KEYS = 30;
/** Objeto interno com mais chaves diferentes que isto é mapa, mesmo com as mesmas chaves em todos os itens. */
const MAP_MAX_KEYS = 100;
const MAX_DISTINCT_TRACKED = 500;
const MAX_SHOWN_VALUES = 20;
const MAX_VALUE_LENGTH = 40;
/** Chamados distintos em que um valor (ou o rótulo de um campo personalizado) precisa aparecer para ser mostrado. */
export const MIN_TICKETS_PER_VALUE = 3;
const HIDDEN_KEY = '<chave>';

const CHOICE_TERMS = [
  'priority|priorities|prioridade|prioridades|importance|importancia|impact|impacto',
  'status|statuses|situacao|situacoes|situation|situations|state|states|estado|estados',
  'fase|fases|phase|phases|stage|stages|etapa|etapas',
  'type|types|tipo|tipos|kind|kinds|category|categories|categoria|categorias',
  'level|levels|nivel|niveis|urgency|urgencia|severity|severidade|criticality|criticidade|gravidade|sla',
].join('|');
const LABEL_TERMS = 'id|name|nome|description|descricao|desc|code|codigo|label';
/** Campo de opção pelo próprio nome (palavras sem acento, minúsculas e juntas: `ticketstatusdescription`). */
const CHOICE_FIELD = new RegExp(`(${CHOICE_TERMS})(${LABEL_TERMS})?$`);
/** Termo de opção como palavra inteira, para os rótulos de campos personalizados ("Tipo de chamado"). */
const CHOICE_WORD = new RegExp(`^(${CHOICE_TERMS})$`);
/** Termo de tipo e sufixo de rótulo como palavras inteiras, para a exceção do tipo de pessoa. */
const KIND_WORD = /^(type|types|tipo|tipos|kind|kinds)$/;
const LABEL_WORD = new RegExp(`^(${LABEL_TERMS})$`);
/** Rótulo genérico: é campo de opção quando o pai direto é. */
const GENERIC_LABEL = /^(id|code|codigo|name|nome|description|descricao|desc|title|titulo|label|rotulo|value|valor)$/;
/** Rótulo de um tipo de pessoa (`authorType.description`): `value` e `title` podem guardar o dado da pessoa, e ficam de fora. */
const KIND_LABEL = /^(id|code|codigo|name|nome|description|descricao|desc|label|rotulo)$/;
/** Chaves de rótulo e de valor num item de campo personalizado: o nome exato, ou com `custom`/`field` antes (`customFieldDescription`). */
const CUSTOM_LABEL = /^(custom)?(field|campo)?(name|nome|description|descricao|label|rotulo|title|titulo|question|pergunta)$|^campo$/;
const CUSTOM_VALUE = /^(custom)?(field|campo)?(value|valor|answer|resposta|response)$/;
/** Palavras de pessoa ou dado pessoal, inteiras e sem acento (`responsableUserName` → `responsable`, `user`, `name`). */
const PERSONAL_WORDS = new Set(
  (
    'mail email phone telephone telefone fone celular cell mobile whatsapp whats cpf cnpj rg document documento address ' +
    'endereco street rua cep zip zipcode city cidade neighborhood bairro complement complemento user usuario username login ' +
    'token key chave password senha secret signature assinatura photo foto image imagem url link latitude longitude lat lng ' +
    'lon geo geolocation contact contato manager gestor responsible responsable responsavel requester requestor solicitante ' +
    'owner dono attendant atendente technician tecnico agent agente assignee operator operador author autor person pessoa ' +
    'people employee funcionario collaborator colaborador sindico morador resident client cliente customer by member membro ' +
    'leader lider recipient destinatario approver aprovador tenant inquilino visitor visitante guest hospede creator criador ' +
    'sender remetente receiver recebedor reporter relator signer signatario'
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

const normalizeName = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Palavras de um nome de campo ou rótulo: separa camelCase, siglas, `_`, `-` e espaços. */
const wordsOf = (name: string) =>
  name
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(normalizeName);
const joined = (name: string | undefined) => (name === undefined ? '' : wordsOf(name).join(''));
/** Palavra de pessoa, também no plural (`customers`, `clientes`, `atendentes`, `responsaveis`). */
const isPersonalWord = (word: string) =>
  [word, word.replace(/s$/, ''), word.replace(/es$/, ''), word.replace(/eis$/, 'el')].some((form) => PERSONAL_WORDS.has(form));
const hasPersonalWord = (name: string) => wordsOf(name).some(isPersonalWord);
/** Tipo de pessoa: o termo de tipo é a última palavra do nome, ou a penúltima antes de um sufixo de rótulo (`authorTypeId`). */
const isKindName = (name: string) => {
  const words = wordsOf(name);
  const last = words.at(-1) ?? '';
  return KIND_WORD.test(last) || (LABEL_WORD.test(last) && KIND_WORD.test(words.at(-2) ?? ''));
};
const isCustomList = (name: string) => wordsOf(name).some((word) => word === 'custom' || /^personalizad[ao]s?$/.test(word));
const typeOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const safeKey = (key: string) => (SAFE_KEY.test(key) && !looksPersonal(key) ? key : HIDDEN_KEY);
const segmentsOf = (path: string) => path.split(/\.|\[\]/).filter(Boolean);

/** Campo de opção pelo nome (lista de permissão), sem palavra de pessoa no caminho, salvo o tipo da pessoa. */
function isChoiceField(path: string): boolean {
  const segments = segmentsOf(path);
  const key = segments.at(-1) ?? '';
  const parent = segments.at(-2);
  const name = joined(key);
  // Rótulo genérico de um tipo de pessoa (`authorType.description`): o pai direto pode ter a palavra de pessoa.
  const kindLabel = parent !== undefined && KIND_LABEL.test(name) && isKindName(parent);
  if (segments.slice(0, kindLabel ? -2 : -1).some(hasPersonalWord)) return false;
  if (hasPersonalWord(key) && !isKindName(key)) return false;
  return CHOICE_FIELD.test(name) || (GENERIC_LABEL.test(name) && CHOICE_FIELD.test(joined(parent)));
}

/** Chaves de rótulo com texto de um item de campo personalizado, na ordem do item. */
const customLabelKeys = (object: Record<string, unknown>) =>
  Object.entries(object)
    .filter(([key, value]) => typeof value === 'string' && safeKey(key) === key && CUSTOM_LABEL.test(joined(key)))
    .map(([key]) => key);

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

interface Scan {
  fields: Map<string, Acc>;
  /** Quantas vezes cada objeto pai foi visto (`''` = os chamados; `tasks[].` = os elementos de `tasks`). */
  parents: Map<string, number>;
  /** Chaves diferentes de cada objeto interno, até `MAP_MAX_KEYS + 1`, e a soma das chaves de todos os objetos. */
  objectKeys: Map<string, { keys: Set<string>; total: number }>;
  /** Chamados em que aparece o rótulo de cada campo personalizado à parte (contados na primeira passada). */
  labelTickets: Map<string, { tickets: number; lastTicket: number }>;
  /** Campos além de `MAX_TRACKED_FIELDS`, não guardados. */
  omitted: Set<string>;
}

/**
 * Percorre a amostra. `labels`: os campos personalizados à parte que podem nascer; `null` na primeira passada, que só
 * conta em quantos chamados aparece cada rótulo.
 */
function scan(items: readonly unknown[], labels: ReadonlySet<string> | null): Scan {
  const fields = new Map<string, Acc>();
  const parents = new Map<string, number>();
  const objectKeys = new Map<string, { keys: Set<string>; total: number }>();
  const labelTickets = new Map<string, { tickets: number; lastTicket: number }>();
  const omitted = new Set<string>();

  const accOf = (path: string, parent: string | null, choice: boolean): Acc | null => {
    let acc = fields.get(path);
    if (!acc) {
      if (fields.size >= MAX_TRACKED_FIELDS) {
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
    const labelKeys = custom ? customLabelKeys(object) : [];
    // Com duas ou mais chaves de rótulo, não se sabe qual guarda a resposta: nenhuma mostra valores na própria linha.
    const ownLabel = labelKeys.length === 1 ? labelKeys[0] : undefined;
    // O chamado em si nunca é mapa: só os objetos internos têm as chaves contadas.
    let known: { keys: Set<string>; total: number } | undefined;
    if (prefix !== '') {
      known = objectKeys.get(prefix) ?? { keys: new Set(), total: 0 };
      known.total += Object.keys(object).length;
      objectKeys.set(prefix, known);
    }
    for (const [key, value] of Object.entries(object)) {
      let safe = safeKey(key);
      if (known) {
        if (known.keys.size <= MAP_MAX_KEYS) known.keys.add(safe);
        else if (!known.keys.has(safe)) safe = HIDDEN_KEY; // já é mapa: o resto das chaves entra oculto
      }
      const path = `${prefix}${safe}`;
      // Várias chaves viram a mesma `<chave>`: o total passa a ser o número de ocorrências.
      record(path, value, depth, ticket, safe === key ? prefix : null, (ownLabel !== undefined && key === ownLabel) || isChoiceField(path));
    }
    // O campo à parte usa a primeira chave de rótulo cujo texto tem termo de opção (`{ name: 'campo_12', description: 'Prioridade' }`).
    const labelKey = labelKeys.find((key) => wordsOf(String(object[key])).some((word) => CHOICE_WORD.test(word)));
    if (labelKey !== undefined) customField(object, prefix, labelKey, depth, ticket);
  };

  /** Campo personalizado com rótulo de opção: o valor vira o campo `<lista>[].value «Rótulo»`. */
  const customField = (object: Record<string, unknown>, prefix: string, labelKey: string, depth: number, ticket: number) => {
    const label = object[labelKey];
    const answer = Object.entries(object).find(([key]) => key !== labelKey && CUSTOM_VALUE.test(joined(key)));
    if (typeof label !== 'string' || !answer) return;
    // `.`, `[`, `]`, `«` e `»` marcam partes do caminho: no rótulo, viram espaço.
    const text = label.replace(/[.[\]«»]/g, ' ').trim().replace(/\s+/g, ' ');
    if (text.length > MAX_VALUE_LENGTH || looksPersonal(text) || hasPersonalWord(text)) return;
    if (!wordsOf(text).some((word) => CHOICE_WORD.test(word))) return;
    const path = `${prefix}${safeKey(answer[0])} «${text}»`;
    if (labels === null) {
      const seen = labelTickets.get(path) ?? { tickets: 0, lastTicket: -1 };
      if (seen.lastTicket !== ticket) labelTickets.set(path, { tickets: seen.tickets + 1, lastTicket: ticket });
    } else if (labels.has(path)) {
      record(path, answer[1], depth, ticket, null, true);
    }
  };

  const record = (path: string, value: unknown, depth: number, ticket: number, parent: string | null, choice: boolean) => {
    // Além do limite, o campo não é guardado, mas o percurso segue para contar os campos internos não guardados.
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
  return { fields, parents, objectKeys, labelTickets, omitted };
}

export function describeFields(items: readonly unknown[]): FieldReport {
  // Primeira passada: em quantos chamados aparece cada rótulo de campo personalizado. Na segunda, o campo à parte (e os
  // campos de dentro dele) só nasce para os rótulos que chegam a `MIN_TICKETS_PER_VALUE` chamados.
  const counted = scan(items, null).labelTickets;
  const labels = new Set([...counted].filter(([, seen]) => seen.tickets >= MIN_TICKETS_PER_VALUE).map(([path]) => path));
  const result = scan(items, labels);
  let fields = result.fields;
  let parents = result.parents;

  // Mapas por dado: as chaves que entraram com o próprio nome também viram `<chave>`, e os campos que coincidem se
  // juntam, sem valores.
  const mapPrefixes: string[] = [];
  const collapse = (path: string) =>
    mapPrefixes.reduce((out, prefix) => {
      if (!out.startsWith(prefix)) return out;
      const rest = out.slice(prefix.length);
      const head = /^[^.[]+/.exec(rest)?.[0];
      return head === undefined || head === HIDDEN_KEY ? out : `${prefix}${HIDDEN_KEY}${rest.slice(head.length)}`;
    }, path);
  // A média, e não o maior objeto: um só item grande não desliga a detecção de um mapa por login.
  for (const [prefix, { keys, total }] of [...result.objectKeys].sort(([a], [b]) => a.length - b.length)) {
    const average = total / (result.parents.get(prefix) ?? 1);
    if (keys.size > MAP_MAX_KEYS || (keys.size > MAP_MIN_KEYS && keys.size > 2 * average)) mapPrefixes.push(collapse(prefix));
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

  // O limite de linhas vale depois da junção, com os campos mais rasos primeiro (a ordem de aparição desempata): um campo
  // do chamado que só aparece nos últimos (`closeDate`) não cai antes dos internos.
  const entries = [...fields].sort(([a], [b]) => segmentsOf(a).length - segmentsOf(b).length);
  const notTracked = new Set([...result.omitted].map(collapse).filter((path) => !fields.has(path)));
  const summaries: FieldSummary[] = entries.slice(0, MAX_FIELDS).map(([path, acc]) => {
    const choice = acc.choice && acc.others > 0;
    const shown = choice
      ? [...acc.values.entries()]
          .filter(([value, c]) => c.tickets >= MIN_TICKETS_PER_VALUE && value.length <= MAX_VALUE_LENGTH && !looksPersonal(value))
          .map(([value, c]) => ({ value, count: c.count }))
          .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'pt-BR'))
          .slice(0, MAX_SHOWN_VALUES)
      : [];
    return {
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
    };
  });
  return {
    fields: summaries.sort((a, b) => a.path.localeCompare(b.path)),
    omittedFields: entries.length - summaries.length + notTracked.size,
  };
}

/** Linhas para o operador: um cabeçalho e uma tabela Markdown, pronta para colar. */
export function formatFieldReport(report: FieldReport, meta: { period: string; count: number; maxPages: number }): string[] {
  const cell = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|');
  const lines = [
    `Chamados do Auvo · competência ${meta.period} · ${meta.count} lido(s), até ${meta.maxPages} página(s)`,
    `Só a estrutura dos campos. Textos e números aparecem apenas em campos de opção (prioridade, situação, tipo, categoria, nível, SLA e afins) e nos rótulos dos campos personalizados, e só os que se repetem em ${MIN_TICKETS_PER_VALUE} chamados ou mais; os outros contam como ocultos.`,
    'Confira cada valor e cada nome de campo antes de compartilhar: um texto digitado num campo de opção aparece se estiver repetido, em especial nas descrições de situação e de tipo de pessoa, e um nome ou login usado como chave num objeto pequeno aparece como campo.',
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
