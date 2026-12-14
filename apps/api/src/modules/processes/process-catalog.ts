import { z } from 'zod';
import catalogJson from './process-catalog.json' with { type: 'json' };

/**
 * Catálogo de processos (RF-50), portado da versão Sites (`lib/process-catalog.json`) sem mudanças de conteúdo.
 * Fica na memória do processo e muda só com deploy (SPEC §9). É validado no boot: catálogo inválido derruba a API.
 */

/** Mesmo alfabeto da chave de armazenamento: o id da etapa vai na URL e em `process_files.step_id`. */
export const STEP_ID_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

const text = (max: number) => z.string().trim().min(1).max(max);

export const catalogStepSchema = z
  .strictObject({
    id: z.string().regex(STEP_ID_PATTERN),
    title: text(200),
    suggestedRole: text(120),
    guidance: text(300),
    dependency: text(300),
    evidence: text(300),
  })
  .meta({ id: 'ProcessTemplateStep' });
export type CatalogStep = z.infer<typeof catalogStepSchema>;

export const processTemplateSchema = z
  .strictObject({
    id: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/),
    // `process_runs.sector` é varchar(60).
    sector: text(60),
    name: text(200),
    trigger: text(300),
    steps: z.array(catalogStepSchema).min(1).max(50),
  })
  .meta({ id: 'ProcessTemplate' });
export type ProcessTemplate = z.infer<typeof processTemplateSchema>;

export const processIndicatorSchema = z
  .strictObject({
    sector: text(60),
    name: text(200),
    definition: text(500),
    frequency: text(60),
    inputs: text(300),
    note: text(300),
  })
  .meta({ id: 'ProcessIndicator' });
export type ProcessIndicator = z.infer<typeof processIndicatorSchema>;

export const processCatalogSchema = z
  .strictObject({
    templates: z.array(processTemplateSchema).min(1),
    indicators: z.array(processIndicatorSchema),
  })
  .superRefine((catalog, ctx) => {
    const templateIds = new Set<string>();
    const stepIds = new Set<string>();
    catalog.templates.forEach((t, i) => {
      if (templateIds.has(t.id)) ctx.addIssue({ code: 'custom', path: ['templates', i, 'id'], message: `Modelo repetido: ${t.id}` });
      templateIds.add(t.id);
      t.steps.forEach((s, j) => {
        // Único no catálogo inteiro: o id da etapa identifica a etapa no processo e nos anexos.
        if (stepIds.has(s.id)) ctx.addIssue({ code: 'custom', path: ['templates', i, 'steps', j, 'id'], message: `Etapa repetida: ${s.id}` });
        stepIds.add(s.id);
      });
    });
  })
  .meta({ id: 'ProcessCatalog' });

export interface ProcessCatalog {
  templates: readonly ProcessTemplate[];
  indicators: readonly ProcessIndicator[];
  template(id: string): ProcessTemplate | undefined;
}

/** Lê e valida o catálogo. Chamado no `createApp`: um JSON inválido impede a API de subir. */
export function loadProcessCatalog(raw: unknown = catalogJson): ProcessCatalog {
  const parsed = processCatalogSchema.parse(raw);
  const byId = new Map(parsed.templates.map((t) => [t.id, t]));
  return {
    templates: parsed.templates,
    indicators: parsed.indicators,
    template: (id) => byId.get(id),
  };
}
