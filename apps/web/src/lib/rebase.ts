/**
 * O `409 REVISION_CONFLICT` dos formulários longos (ADR-013 §2.5): "Recarregar" traz a versão atual e reaplica o
 * rascunho sobre ela, parte a parte, dizendo o que mudou em cada sessão. Usado por Relatórios e Processos.
 */

/** Valor com as chaves dos objetos em ordem, para comparar sem depender da ordem em que foram montados. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, inner]) => [key, stable(inner)]),
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

export type Rebased<T> = {
  draft: T;
  /** Partes (rótulos da tela) que a outra sessão mudou. */
  changedElsewhere: string[];
  /** Partes que as duas sessões mudaram para valores diferentes: fica a do rascunho. */
  keptMine: string[];
};

/**
 * Depois de um `409 REVISION_CONFLICT`, reaplica o rascunho sobre a versão atual (ADR-013 §2.5), parte a parte (cada
 * lista inteira é uma parte): o que a pessoa não mexeu desde que abriu passa a ser o atual, e salvar não desfaz a
 * outra sessão; o que ela mexeu fica como ela deixou. É o `rebaseDraft` da Administração, para formulários longos
 * (a ficha e as notas de Relatórios, a etapa de Processos).
 */
export function rebaseParts<T extends object>(opened: T, mine: T, current: T, parts: readonly (readonly [keyof T, string])[]): Rebased<T> {
  const draft = { ...current };
  const changedElsewhere: string[] = [];
  const keptMine: string[] = [];
  for (const [key, label] of parts) {
    const was = opened[key];
    const theirs = current[key];
    const ours = mine[key];
    if (!same(theirs, was)) {
      changedElsewhere.push(label);
      if (!same(ours, was) && !same(ours, theirs)) keptMine.push(label);
    }
    draft[key] = same(ours, was) ? theirs : ours;
  }
  return { draft, changedElsewhere, keptMine };
}

const listFormat = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' });

/** O aviso depois de "Recarregar": o que mudou na outra sessão e o que ficou como a pessoa deixou. */
export function reloadedMessage({ changedElsewhere, keptMine }: Omit<Rebased<unknown>, 'draft'>): string {
  const parts = ['Versão atual carregada.'];
  if (changedElsewhere.length) {
    parts.push(`Mudou na outra sessão: ${listFormat.format(changedElsewhere)}. O que você não alterou mostra a versão atual.`);
  } else {
    parts.push('Nada do que o formulário mostra mudou na outra sessão.');
  }
  if (keptMine.length) parts.push(`${listFormat.format(keptMine)}: ${keptMine.length > 1 ? 'mudaram' : 'mudou'} nas duas sessões; ficou o que você escreveu.`);
  parts.push('Revise e salve de novo.');
  return parts.join(' ');
}
