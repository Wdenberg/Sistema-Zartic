/** Primeiro atendimento dos chamados (RN-27, decisão D3). Função pura: o repositório lê, compara e grava. */

export interface AttendanceTicket {
  id: string;
  sourceId: string;
  openedAt: Date | null;
  firstAt: Date | null;
  linkedTaskIds: readonly string[];
}

export interface AttendanceTask {
  sourceId: string;
  /** Chamado que a própria OS informa. */
  ticketId: string | null;
  checkInAt: Date | null;
}

/**
 * O check-in mais cedo entre as OS ligadas a cada chamado (pela lista do chamado ou pelo `ticketId` da OS), a partir da
 * abertura. Devolve só os chamados em que o valor mudou.
 */
export function changedFirstAttendances(tickets: readonly AttendanceTicket[], tasks: readonly AttendanceTask[]): { id: string; firstAt: Date | null }[] {
  const checkIns = new Map<string, Date>();
  const byTicket = new Map<string, Date[]>();
  for (const task of tasks) {
    if (!task.checkInAt) continue;
    checkIns.set(task.sourceId, task.checkInAt);
    if (task.ticketId === null) continue;
    const list = byTicket.get(task.ticketId);
    if (list) list.push(task.checkInAt);
    else byTicket.set(task.ticketId, [task.checkInAt]);
  }
  return tickets.flatMap(({ id, sourceId, openedAt, firstAt, linkedTaskIds }) => {
    let first: Date | null = null;
    for (const at of [...linkedTaskIds.map((taskId) => checkIns.get(taskId)), ...(byTicket.get(sourceId) ?? [])]) {
      if (at && openedAt && at >= openedAt && (first === null || at < first)) first = at;
    }
    return first?.getTime() === firstAt?.getTime() ? [] : [{ id, firstAt: first }];
  });
}
