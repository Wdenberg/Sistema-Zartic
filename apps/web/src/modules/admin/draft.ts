import { isAbove, PERMISSION_MODULES, setLevel, type PermissionMatrix } from './permissions.ts';

/** O que o formulário de edição altera num usuário. */
export type UserDraft = { name: string; matrix: PermissionMatrix };

export type RebasedDraft = {
  draft: UserDraft;
  /** Campos (rótulos da tela) que a outra sessão mudou. */
  changedElsewhere: string[];
  /** Campos que as duas sessões mudaram para valores diferentes: fica o do rascunho. */
  keptMine: string[];
  /**
   * Módulos que a RN-06 deixou diferentes do esperado (o atual, onde a pessoa não mexeu; o do rascunho, onde mexeu),
   * para o aviso dizer. Só Processos e prazos e Processos de DP entram aqui.
   */
  adjusted: string[];
};

/**
 * Depois de um `409 REVISION_CONFLICT`, reaplica o rascunho sobre a versão atual (ADR-013 §2.5), campo a campo, e na
 * matriz, módulo a módulo:
 * - o que a pessoa não mexeu (igual à versão que ela abriu) passa a ser o valor atual. Assim, salvar não desfaz o que a
 *   outra sessão mudou, como uma permissão retirada;
 * - o que a pessoa mudou fica como ela deixou.
 * A RN-06 (Processos de DP não passa de Processos e prazos) é refeita a partir do que a pessoa escolheu: se ela subiu
 * o DP, Processos sobe junto; senão, o DP desce até Processos. O que a regra mudou vai em `adjusted`.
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
  const merged: PermissionMatrix = { ...current.matrix };
  for (const module of PERMISSION_MODULES) {
    merged[module.id] = pick(module.label, opened.matrix[module.id], draft.matrix[module.id], current.matrix[module.id]);
  }
  let matrix = merged;
  if (isAbove(matrix.peopleProcesses, matrix.processes)) {
    // Só subir o DP puxa Processos para cima. Baixar o DP, ou não mexer nele, nunca devolve um Processos retirado.
    matrix = isAbove(draft.matrix.peopleProcesses, opened.matrix.peopleProcesses)
      ? setLevel(matrix, 'peopleProcesses', matrix.peopleProcesses)
      : setLevel(matrix, 'processes', matrix.processes);
  }
  const adjusted = PERMISSION_MODULES.filter((module) => matrix[module.id] !== merged[module.id]).map((module) => module.label);
  return { draft: { name, matrix }, changedElsewhere, keptMine, adjusted };
}
