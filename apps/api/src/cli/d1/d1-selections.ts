/**
 * Ids das seleções antigas do recrutamento (D6, regra provisória do B10; docs/spec/recrutamento.md, "Migração (B10)").
 * A versão Sites aceitava qualquer texto no id da seleção; a API aceita só `SELECTION_ID_PATTERN`.
 * - Seleção encerrada (fora da lista de ativas): mantém o id, mesmo fora do padrão.
 * - Seleção ativa fora do padrão: recebe um id novo dentro do padrão, para o robô continuar importando nela.
 * - Seleção ativa já no padrão: não muda.
 */
import { SELECTION_ID_PATTERN } from '../../modules/recruitment/recruitment.schemas.js';

const MAX_SELECTION_ID = 100;

export interface SelectionIdPlan {
  /** Id antigo → id novo, só das seleções renomeadas (as gravadas antes e as desta execução). */
  renamed: Map<string, string>;
  /** Renomeações calculadas agora (ainda não estão no `legacy_id_map`). */
  newRenames: Set<string>;
  /** Fora do padrão, sem a lista de ativas: o modo real para e pede a lista; o `--dry-run` só as lista. */
  undecided: string[];
  /** Fora do padrão e encerradas: mantêm o id. */
  keptOutOfPattern: string[];
  /** Ids da lista de ativas que não existem no D1 (provável erro de digitação na lista). */
  unknownActive: string[];
}

export const isSelectionIdValid = (id: string) => SELECTION_ID_PATTERN.test(id);

/**
 * Id dentro do padrão: sem acento, cada trecho de caracteres inválidos vira um `-` (sem `-` nas pontas, para o id
 * não começar como fórmula no CSV), até 100 caracteres. `Seleção Técnico / Olinda` → `Selecao-Tecnico-Olinda`.
 */
export function slugSelectionId(id: string): string {
  const slug = id
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9._:-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SELECTION_ID);
  return slug || 'selecao';
}

/** Primeiro id livre: o próprio, ou com sufixo `-2`, `-3`… cortando a base para caber em 100 caracteres. */
function freeId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, MAX_SELECTION_ID - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * @param legacyIds ids das seleções do D1 (itens `selection` e o `selection` dos candidatos)
 * @param active lista das seleções ativas no corte, ou `null` se não foi informada
 * @param previous renomeações já gravadas no `legacy_id_map` (execução anterior): são reaproveitadas
 * @param existingIds ids de seleção que já existem no destino: não colidem, e um id fora do padrão que já está lá
 *   foi mantido numa execução anterior (seleção encerrada)
 */
export function planSelectionIds(input: {
  legacyIds: Iterable<string>;
  active: ReadonlySet<string> | null;
  previous: ReadonlyMap<string, string>;
  existingIds: Iterable<string>;
}): SelectionIdPlan {
  const legacy = [...new Set(input.legacyIds)].sort();
  const legacySet = new Set(legacy);
  const existing = new Set(input.existingIds);
  const renamed = new Map<string, string>();
  const newRenames = new Set<string>();
  const undecided: string[] = [];
  const keptOutOfPattern: string[] = [];

  const toRename: string[] = [];
  for (const id of legacy) {
    const previous = input.previous.get(id);
    if (previous) {
      renamed.set(id, previous);
      continue;
    }
    if (isSelectionIdValid(id)) continue;
    // Já gravada com o id antigo numa execução anterior (encerrada): a decisão vale, com ou sem a lista.
    if (existing.has(id)) keptOutOfPattern.push(id);
    else if (!input.active) undecided.push(id);
    else if (input.active.has(id)) toRename.push(id);
    else keptOutOfPattern.push(id);
  }

  // Ocupados: ids que ficam como estão, os já renomeados e os que já existem no destino.
  const taken = new Set<string>([...existing, ...renamed.values()]);
  for (const id of legacy) if (!renamed.has(id) && !toRename.includes(id)) taken.add(id);
  for (const id of toRename) {
    const next = freeId(slugSelectionId(id), taken);
    taken.add(next);
    renamed.set(id, next);
    newRenames.add(id);
  }

  const unknownActive = input.active ? [...input.active].filter((id) => !legacySet.has(id)).sort() : [];
  return { renamed, newRenames, undecided, keptOutOfPattern, unknownActive };
}

/** Lista de seleções ativas: um id antigo por linha (linhas vazias ignoradas; espaços nas pontas removidos). */
export function parseActiveSelections(content: string): Set<string> {
  return new Set(
    content
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
}
