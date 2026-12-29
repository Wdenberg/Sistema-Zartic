import { toCsv } from '../../shared/csv.js';
import { zonedWallTime } from '../../shared/time-zone.js';
import { SUGGESTED_PLAN_PREFIX } from './report.calculator.js';
import type { ReportDto } from './reports.schemas.js';

/**
 * CSV de conferência (RF-43) — porte de `Zartic360UI.csv` (versão Sites). Formato em `shared/csv.ts`.
 * Mesmas seções e colunas. RNF-11: sem identificadores internos (OS pelo número do Auvo, nada de UUID, usuário
 * ou organização), sem contato/documento do cliente e sem o relato e o questionário completos da ficha Auvo
 * (só os campos conferidos ou extraídos). RN-70: texto copiado da ficha sem conferência sai como "A conferir na ficha".
 * Diferenças: datas na hora local do fuso (`AAAA-MM-DD HH:mm`) e horas com vírgula decimal.
 */

const TYPE_LABELS: Record<string, string> = { preventive: 'Preventiva', corrective: 'Corretiva', other: 'Outro serviço', unknown: 'Tipo a confirmar' };
const RESULT_LABELS: Record<string, string> = { normalized: 'Normalizado', partial: 'Parcialmente normalizado', pending: 'Pendente', unknown: 'Não documentado' };

/** RN-70: no lugar do texto da ficha que ninguém conferiu. O front usa o mesmo texto na impressão. */
export const UNCHECKED = 'A conferir na ficha';

const pad = (n: number) => String(n).padStart(2, '0');

export function reportCsv(report: ReportDto, timeZone: string): string {
  const a = report.analysis;
  const ops = new Map(report.operations.map((o) => [o.id, o]));
  const taskOf = new Map(a.tasks.map((t) => [t.operationId, t]));
  const os = (id: string) => ops.get(id)?.sourceId ?? '';
  const when = (iso: string | null | undefined) => {
    if (!iso) return '';
    const p = zonedWallTime(Date.parse(iso), timeZone);
    return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
  };
  const hours = (h: number | null) => (h === null ? 'Não calculável' : String(Number(h.toFixed(2))).replace('.', ','));
  const notes = report.notes?.notes;
  const cutoff = Date.parse(a.cutoff);
  const situation = (id: string) => {
    const op = ops.get(id);
    if (op?.finished === true) return 'Finalizada no Auvo';
    if (op?.finished === false) return op.scheduledAt && Date.parse(op.scheduledAt) > cutoff ? 'Programada' : 'Aberta no Auvo';
    return 'Situação a conferir';
  };
  const checked = (o: ReportDto['analysis']['occurrences'][number], value: string) => (o.method === 'extracted' && value ? UNCHECKED : value);
  const reasonOf = (action: ReportDto['analysis']['actions'][number]) => {
    if (!action.suggested) return action.reason;
    const quoted = `${SUGGESTED_PLAN_PREFIX}${taskOf.get(action.operationId)?.pendingEvidence ?? ''}`;
    return action.reason.startsWith(quoted) ? `${SUGGESTED_PLAN_PREFIX}${UNCHECKED}${action.reason.slice(quoted.length)}` : UNCHECKED;
  };
  const reviewOf = (id: string) => ops.get(id)?.review?.review;

  return toCsv([
    ['ZARTIC 360 - RELATORIO TECNICO / PREVIA'],
    ['Cliente', report.customer.name],
    ['Periodo', report.from, report.to],
    ['Responsavel tecnico', notes?.responsible || 'Não informado'],
    ['OS unicas', a.totals.count],
    ['Preventivas', a.typeCounts.preventive],
    ['Corretivas', a.typeCounts.corrective],
    ['Tempo medio ate 1 atendimento (horas)', hours(a.timing.averageFirstHours), 'Amostra', a.timing.firstResponse.length],
    ['Duracao media (horas)', hours(a.timing.averageDurationHours), 'Amostra', a.timing.duration.length],
    [
      'OS',
      'Data programada',
      'Tecnico',
      'Situacao Auvo',
      'Tipo',
      'Sistema',
      'Local',
      'Equipamento',
      'Problema',
      'Diagnostico',
      'Servico executado',
      'Testes',
      'Resultado tecnico',
      'Classificacao',
      'Demanda recebida',
      'Primeiro atendimento',
      'Inicio',
      'Termino',
      'Horarios conferidos',
      'Providencia',
      'Motivo',
      'Responsavel',
      'Prazo',
      'Situacao da acao',
    ],
    ...a.occurrences.map((o) => {
      const op = ops.get(o.operationId);
      const t = taskOf.get(o.operationId);
      const action = reviewOf(o.operationId)?.action;
      return [
        os(o.operationId),
        when(op?.scheduledAt),
        op?.owner,
        situation(o.operationId),
        TYPE_LABELS[o.type],
        o.system,
        checked(o, o.location),
        checked(o, o.equipment),
        o.problem,
        checked(o, o.diagnosis),
        checked(o, o.service),
        checked(o, o.tests),
        RESULT_LABELS[o.result],
        o.method === 'reviewed' ? 'Conferida' : 'Sugerida',
        when(t?.demandAt),
        when(t?.firstServiceAt),
        when(t?.startedAt),
        when(t?.endedAt),
        t?.timingVerified ? 'Sim' : 'Não',
        action?.description,
        action?.reason,
        action?.owner,
        when(action?.dueAt),
        action?.description ? action.status : '',
      ];
    }),
    [],
    ['CASOS E RETORNOS'],
    ['OS vinculadas', 'Vinculo confirmado', 'Resolucao documentada', 'Horas totais', 'Horas em aberto no corte'],
    ...a.cases.map((c) => [c.operationIds.map(os).join(' -> '), c.confirmed ? 'Sim' : 'Provável', c.resolved ? 'Sim' : 'Não', hours(c.totalHours), hours(c.openHours)]),
    [],
    ['INSPECOES PREVENTIVAS'],
    ['OS', 'Item', 'Condicao', 'Acao', 'Resultado'],
    ...a.tasks.flatMap((t) => (reviewOf(t.operationId)?.checklist ?? []).map((x) => [os(t.operationId), x.item, x.condition, x.action, x.result])),
    [],
    ['MATERIAIS'],
    ['OS', 'Descricao', 'Quantidade', 'Unidade', 'Equipamento', 'Observacao'],
    ...a.tasks.flatMap((t) => (reviewOf(t.operationId)?.materials ?? []).map((x) => [os(t.operationId), x.description, x.quantity, x.unit, x.equipment, x.note])),
    [],
    ['EVIDENCIAS'],
    ['OS', 'Legenda', 'Momento', 'Link'],
    ...a.tasks.flatMap((t) => (reviewOf(t.operationId)?.evidence ?? []).map((x) => [os(t.operationId), x.label, x.stage, x.url])),
    [],
    ['PLANO ATUAL DE ACOES'],
    ['OS', 'Providencia', 'Motivo', 'Responsavel', 'Prazo', 'Situacao', 'Vencida'],
    ...a.actions.map((x) => [os(x.operationId), x.description, reasonOf(x), x.owner, when(x.dueAt), x.status, x.overdue ? 'Sim' : 'Não']),
    [],
    ['CONCLUSAO TECNICA', notes?.conclusion || 'Pendente de revisão'],
    ['Escopo informado', notes?.scope || 'Não informado'],
  ]);
}
