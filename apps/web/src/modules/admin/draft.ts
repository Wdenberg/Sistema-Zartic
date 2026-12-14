import { isAbove, PERMISSION_MODULES, setLevel, type PermissionMatrix } from './permissions.ts';

/** O que o formulário de edição altera num usuário. */
export type UserDraft = { name: string; matrix: PermissionMatrix };

export type RebasedDraft = {
  draft: UserDraft;
  /** Campos (rótulos da tela) que a outra sessão mudou. */
  changedElsewhere: string[];
  /** Campos que as duas sessões mudaram para valores diferentes: fica o do rascunho. */
  keptMine: string[];
};

/**
 * Depois de um `409 REVISION_CONFLICT`, reaplica o rascunho sobre a versão atual (ADR-013 §2.5), campo a campo, e na
 * matriz, módulo a módulo:
 * - o que a pessoa não mexeu (igual à versão que ela abriu) passa a ser o valor atual. Assim, salvar não desfaz o que a
 *   outra sessão mudou, como uma permissão retirada;
 * - o que a pessoa mudou fica como ela deixou.
 * A RN-06 (Processos de DP não passa de Processos e prazos) é refeita a partir do que a pessoa escolheu.
 */
export function rebaseDraft(opened: UserDraft, draft: UserDraft, current: UserDraft): RebasedDraft {
  const changedElsewhere: string[] = [];
  const keptMine: string[] = [];
  function pick<T>(label: string, was: T, mine: T, theirs: T): T {
    if (theirs !== was) {
      changedElsewhere.push(label);
      if (mine !== was && mine !== theirs) keptMine.push(label);
    }
    return mine === was ? theirs : mine;
  }

  const name = pick('Nome', opened.name, draft.name, current.name);
  let matrix: PermissionMatrix = { ...current.matrix };
  for (const module of PERMISSION_MODULES) {
    matrix[module.id] = pick(module.label, opened.matrix[module.id], draft.matrix[module.id], current.matrix[module.id]);
  }
  if (isAbove(matrix.peopleProcesses, matrix.processes)) {
    // Quem a pessoa mexeu manda: subir o DP sobe Processos; senão, Processos (dela ou da outra sessão) baixa o DP.
    matrix =
      draft.matrix.peopleProcesses !== opened.matrix.peopleProcesses
        ? setLevel(matrix, 'peopleProcesses', matrix.peopleProcesses)
        : setLevel(matrix, 'processes', matrix.processes);
  }
  return { draft: { name, matrix }, changedElsewhere, keptMine };
}
