import { z } from 'zod';
import { markupSchema } from '../../shared/markup.js';
import { centsSchema, totalCentsSchema } from '../../shared/money.js';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';

/** Projetos (docs/spec/catalogo-projetos.md, §6.2). */

/** RN-133. */
export const MAX_ITEMS = 500;
export const MAX_QUANTITY = 100_000;
/** Produtos pedidos por id numa busca: cabem numa página e na URL. */
export const MAX_SEARCH_IDS = 100;
/** RN-140: por projeto, somando os arquivos gravados. */
export const MAX_PHOTOS = 200;
export const MAX_PHOTOS_BYTES = 1024 * 1024 * 1024;
/** P1: fotos marcadas que cabem no PDF. */
export const MAX_PROPOSAL_PHOTOS = 24;
/** Exportações que vêm junto com o projeto; o resto, no histórico. */
export const RECENT_EXPORTS = 20;

const tooLong = (max: number) => `Use no máximo ${max} caracteres.`;
const required = (max: number) => z.string().trim().min(1, 'Preencha este campo.').max(max, tooLong(max));
/** Texto opcional: ausente, `null` ou vazio = sem valor. */
const optional = (max: number) => z.string().trim().max(max, tooLong(max)).nullish().transform((v) => v || null);
const revisionSchema = z.number().int().min(1).max(2_147_483_647);
const statusSchema = z.enum(['draft', 'finalized']);

export const idParamsSchema = z.object({ id: z.uuid() });
export const photoParamsSchema = z.object({ id: z.uuid(), photoId: z.uuid() });

// ───────────────────────────── entrada ─────────────────────────────

export const exportBodySchema = z
  .discriminatedUnion('format', [
    z.strictObject({ format: z.literal('pdf'), tier: z.enum(['gold', 'premium']) }),
    z.strictObject({ format: z.literal('xlsx'), tier: z.literal('internal') }),
  ])
  .meta({ id: 'ProjectExportRequest' });
export type ExportInput = z.infer<typeof exportBodySchema>;

export const listExportsQuerySchema = z.object({ limit: limitSchema, cursor: cursorSchema.optional() });
export type ListExportsQuery = z.infer<typeof listExportsQuerySchema>;

export const updatePhotoBodySchema = z
  .strictObject({
    includeInProposal: z.boolean().optional(),
    /** Nova posição, a partir de 0; as outras fotos se ajustam. Além do fim = última. */
    sortOrder: z.number().int().min(0).max(MAX_PHOTOS - 1).optional(),
  })
  .refine((v) => v.includeInProposal !== undefined || v.sortOrder !== undefined, 'Informe o que mudar.')
  .meta({ id: 'UpdateProjectPhoto' });
export type UpdatePhotoInput = z.infer<typeof updatePhotoBodySchema>;

export const photoOrderBodySchema = z
  .strictObject({ photoIds: z.array(z.uuid()).max(MAX_PHOTOS).refine((ids) => new Set(ids).size === ids.length, 'Há foto repetida na lista.') })
  .meta({ id: 'ProjectPhotoOrder' });

/** RN-132: ficam no projeto, mesmo que o cadastro do cliente mude. */
const customerBodySchema = z
  .strictObject({
    /** Vínculo opcional com um cliente cadastrado. */
    customerId: z.uuid().nullish().transform((v) => v ?? null),
    name: required(180),
    address: optional(300),
    contact: optional(120),
    attention: optional(120),
    email: optional(254).refine((v) => v === null || z.email().safeParse(v).success, 'Informe um e-mail válido.'),
    apartmentsCount: z.number().int().min(0).max(100_000).nullish().transform((v) => v ?? null),
  })
  .meta({ id: 'ProjectCustomerRequest' });

const projectFields = { name: required(180), customer: customerBodySchema, notes: optional(2000) };

export const createProjectBodySchema = z.strictObject(projectFields).meta({ id: 'CreateProjectRequest' });
export type CreateProjectInput = z.output<typeof createProjectBodySchema>;

const itemBodySchema = z
  .strictObject({
    productId: z.uuid(),
    /** Ausente: mantém a do item, ou, em item novo, usa a ativa mais barata. */
    supplierOfferId: z.uuid().optional(),
    quantity: z.number().int('Use uma quantidade inteira.').min(1, 'A quantidade mínima é 1.').max(MAX_QUANTITY, 'A quantidade máxima é 100.000.'),
    /** Milésimos (`1600` = 1,6). Ausente: mantém o do item, ou, em item novo, o do catálogo. */
    markupMillis: markupSchema.optional(),
    /** Ausente: custo × markup. */
    unitPriceCents: centsSchema.optional(),
    includedGold: z.boolean(),
    includedPremium: z.boolean(),
  })
  .refine((item) => item.includedGold || item.includedPremium, { path: ['includedGold'], message: 'Escolha Gold, Premium ou os dois.' })
  .meta({ id: 'ProjectItemRequest' });

export const updateProjectBodySchema = z
  .strictObject({ revision: revisionSchema, ...projectFields, items: z.array(itemBodySchema).max(MAX_ITEMS, `Use no máximo ${MAX_ITEMS} itens por projeto.`) })
  .superRefine((body, ctx) => {
    const seen = new Set<string>();
    body.items.forEach((item, index) => {
      if (seen.has(item.productId)) ctx.addIssue({ code: 'custom', path: ['items', index, 'productId'], message: 'Um produto aparece no máximo uma vez no projeto.' });
      seen.add(item.productId);
    });
  })
  .meta({ id: 'UpdateProjectRequest' });
export type UpdateProjectInput = z.output<typeof updateProjectBodySchema>;

export const revisionBodySchema = z.strictObject({ revision: revisionSchema }).meta({ id: 'ProjectRevisionRequest' });
export const reopenBodySchema = z
  .strictObject({ revision: revisionSchema, reason: z.string().trim().min(10, 'Explique o motivo em ao menos 10 caracteres.').max(500, tooLong(500)) })
  .meta({ id: 'ReopenProjectRequest' });

const searchQuery = z.string().trim().max(120, tooLong(120)).optional();

export const listProjectsQuerySchema = z.object({
  /** Parte do nome, do cliente (sem diferenciar maiúsculas nem acentos) ou do número (`2026-001`). */
  q: searchQuery,
  status: statusSchema.optional(),
  /** `true`: só os arquivados. Padrão: só os não arquivados. */
  archived: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ListProjectsQuery = z.output<typeof listProjectsQuerySchema>;

export const productSearchQuerySchema = z.object({
  /** Parte do nome, da marca, do código do fabricante, do EAN ou do código no fornecedor. */
  q: searchQuery,
  /** Qualquer categoria do produto, não só a principal. */
  categoryId: z.uuid().optional(),
  /** Só estes produtos (até 100, separados por vírgula): as ofertas de hoje dos itens que já estão no projeto. */
  productIds: z
    .string()
    .max(MAX_SEARCH_IDS * 37)
    .transform((v) => v.split(','))
    .pipe(z.array(z.uuid()).max(MAX_SEARCH_IDS))
    .optional(),
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ProductSearchQuery = z.output<typeof productSearchQuerySchema>;

// ───────────────────────────── saída ─────────────────────────────

const summaryFields = {
  id: z.uuid(),
  /** `2026-001` (RN-120). */
  number: z.string(),
  name: z.string(),
  status: statusSchema,
  archivedAt: z.iso.datetime().nullable(),
  subtotalGoldCents: totalCentsSchema,
  subtotalPremiumCents: totalCentsSchema,
  revision: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};

export const projectSummarySchema = z.object({ ...summaryFields, customerName: z.string() }).meta({ id: 'ProjectSummary' });
export type ProjectSummaryDto = z.infer<typeof projectSummarySchema>;
export const projectListSchema = z.object({ items: z.array(projectSummarySchema), nextCursor: z.string().nullable() }).meta({ id: 'ProjectList' });

export const projectItemSchema = z
  .object({
    id: z.uuid(),
    productId: z.uuid(),
    productName: z.string(),
    productCode: z.string().nullable(),
    brand: z.string().nullable(),
    supplierOfferId: z.uuid().nullable(),
    supplierId: z.uuid(),
    supplierName: z.string(),
    supplierCode: z.string().nullable(),
    quantity: z.number().int(),
    /** Preço da oferta quando o item foi incluído ou os preços foram atualizados (RN-125). */
    unitCostCents: centsSchema,
    /** Milésimos: `1600` = 1,6. */
    markupMillis: z.number().int(),
    /** Grupo de markup do produto quando o item entrou. */
    markupGroupName: z.string().nullable(),
    /** Custo × markup (RN-134). */
    catalogUnitPriceCents: centsSchema,
    unitPriceCents: centsSchema,
    priceOverridden: z.boolean(),
    includedGold: z.boolean(),
    includedPremium: z.boolean(),
    totalGoldCents: totalCentsSchema,
    totalPremiumCents: totalCentsSchema,
    sortOrder: z.number().int(),
  })
  .meta({ id: 'ProjectItem' });
export type ProjectItemDto = z.infer<typeof projectItemSchema>;

export const projectPhotoSchema = z
  .object({
    id: z.uuid(),
    fileName: z.string(),
    mime: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    /** Do arquivo gravado, depois do tratamento. */
    sizeBytes: z.number().int(),
    width: z.number().int(),
    height: z.number().int(),
    includeInProposal: z.boolean(),
    /** Posição na lista, a partir de 0. */
    sortOrder: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ProjectPhoto' });
export type ProjectPhotoDto = z.infer<typeof projectPhotoSchema>;
export const projectPhotosSchema = z.object({ items: z.array(projectPhotoSchema) }).meta({ id: 'ProjectPhotos' });
export type ProjectPhotosDto = z.infer<typeof projectPhotosSchema>;

export const projectExportSchema = z
  .object({
    id: z.uuid(),
    tier: z.enum(['gold', 'premium', 'internal']),
    format: z.enum(['pdf', 'xlsx']),
    documentNumber: z.string(),
    /** A `revision` do projeto que foi exportada: menor que a atual = o projeto mudou depois. */
    projectRevision: z.number().int(),
    /** Nulo se o usuário foi apagado. */
    createdByName: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ProjectExport' });
export type ProjectExportDto = z.infer<typeof projectExportSchema>;
export const projectExportListSchema = z.object({ items: z.array(projectExportSchema), nextCursor: z.string().nullable() }).meta({ id: 'ProjectExportList' });

export const projectSchema = z
  .object({
    ...summaryFields,
    customer: z.object({
      customerId: z.uuid().nullable(),
      name: z.string(),
      address: z.string().nullable(),
      contact: z.string().nullable(),
      attention: z.string().nullable(),
      email: z.string().nullable(),
      apartmentsCount: z.number().int().nullable(),
    }),
    notes: z.string().nullable(),
    /** Itens pela categoria principal, na ordem das categorias. */
    groups: z.array(z.object({ categoryId: z.uuid(), categoryName: z.string(), items: z.array(projectItemSchema) })),
    /** Na ordem definida (RF-141). */
    photos: z.array(projectPhotoSchema),
    /** As 20 últimas, da mais recente para a mais antiga. */
    exports: z.array(projectExportSchema),
  })
  .meta({ id: 'Project' });
export type ProjectDto = z.infer<typeof projectSchema>;

export const refreshResultSchema = z
  .object({
    project: projectSchema,
    changed: z.array(
      z.object({
        productId: z.uuid(),
        productName: z.string(),
        oldCatalogUnitPriceCents: centsSchema,
        catalogUnitPriceCents: centsSchema,
        oldUnitPriceCents: centsSchema,
        unitPriceCents: centsSchema,
      }),
    ),
    /** Sem oferta ativa: o preço ficou como estava. */
    unavailable: z.array(z.object({ productId: z.uuid(), productName: z.string(), supplierName: z.string() })),
  })
  .meta({ id: 'ProjectPricesRefresh' });
export type RefreshResultDto = z.infer<typeof refreshResultSchema>;

export const productSearchSchema = z
  .object({
    items: z.array(
      z.object({
        productId: z.uuid(),
        name: z.string(),
        brand: z.string().nullable(),
        manufacturerCode: z.string().nullable(),
        categoryId: z.uuid(),
        categoryName: z.string(),
        cheapestOfferId: z.uuid(),
        /** O markup com que o produto entra no projeto, em milésimos (RN-138). */
        markupMillis: z.number().int(),
        markupGroupName: z.string().nullable(),
        /** Só as ativas, da mais barata para a mais cara. */
        offers: z.array(z.object({ offerId: z.uuid(), supplierId: z.uuid(), supplierName: z.string(), supplierCode: z.string().nullable(), priceCents: centsSchema })),
      }),
    ),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'ProjectProductSearch' });
export type ProductSearchDto = z.infer<typeof productSearchSchema>;
