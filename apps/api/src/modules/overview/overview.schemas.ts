import { z } from 'zod';

const count = z.number().int().nonnegative();

/** `GET /api/overview` (docs/spec/artigos-visao-geral.md): só agregados, nunca registros. */
export const overviewSchema = z
  .object({
    generatedAt: z.iso.datetime().describe('Momento do cálculo. Os números ficam em cache por até 60 s.'),
    customers: z.object({ active: count.describe('Clientes ativos.') }),
    operations: z.object({
      period: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .describe('Competência atual (`AAAA-MM`) no fuso `AUVO_TIMEZONE`.'),
      tasks: count.describe('Tarefas (OS) sincronizadas na competência.'),
      tickets: count.describe('Chamados sincronizados na competência.'),
    }),
    sync: z.object({ failed: count.describe('Recursos e competências cuja última sincronização falhou.') }),
    processes: z
      .object({ late: count.describe('Processos com ao menos uma etapa não concluída e com prazo vencido.') })
      .nullable()
      .describe('`null` sem `processes:view`. Processos de DP só entram com `peopleProcesses:view` (RN-47).'),
  })
  .meta({ id: 'Overview' });
export type OverviewDto = z.infer<typeof overviewSchema>;
