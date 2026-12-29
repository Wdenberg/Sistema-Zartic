import { z } from 'zod';
import { UPLOAD_MIMES } from '../../shared/files.js';

/** Artigos 360 (docs/spec/artigos-visao-geral.md, RF-70 a RF-74). */

/** Teto por organização: a lista vai inteira para a tela, que busca no navegador (RN-82). */
export const MAX_ARTICLES = 200;
/** RN-84. */
export const MAX_FILES_PER_ARTICLE = 10;

const text = (max: number) => z.string().trim().min(1).max(max);

/** Seção do artigo: um parágrafo (`text`) ou uma lista de passos (`items`). */
export const articleSectionSchema = z
  .union([
    z.strictObject({ title: text(200), text: text(2000) }),
    z.strictObject({ title: text(200), items: z.array(text(500)).min(1).max(20) }),
  ])
  .meta({ id: 'ArticleSection' });

/** Identificador público, usado em `/articles/<id>`. */
const articleIdSchema = z.string().regex(/^[a-z0-9-]{1,60}$/);

const contentFields = {
  title: text(200),
  category: text(80),
  /** Nome do ícone no conjunto do front (`components/Icon.tsx`); desconhecido, a tela usa o livro. */
  icon: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  /** Cor de destaque do cartão; `null` = padrão. */
  color: z.enum(['gold', 'mint']).nullable(),
  minutes: z.number().int().min(1).max(60),
  summary: text(300),
  intro: text(1000),
  sections: z.array(articleSectionSchema).min(1).max(20),
};

export const articleFileSchema = z
  .object({ id: z.uuid(), name: z.string(), mime: z.enum(UPLOAD_MIMES), sizeBytes: z.number().int(), createdAt: z.iso.datetime() })
  .meta({ id: 'ArticleFile' });
export type ArticleFileDto = z.infer<typeof articleFileSchema>;

export const articleSchema = z
  .strictObject({
    id: articleIdSchema,
    ...contentFields,
    /** Imagens e PDFs, na ordem de envio. */
    files: z.array(articleFileSchema),
    active: z.boolean(),
    revision: z.number().int(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Article' });
export type ArticleDto = z.infer<typeof articleSchema>;

export const articleListSchema = z.object({ items: z.array(articleSchema) }).meta({ id: 'ArticleList' });
export type ArticleList = z.infer<typeof articleListSchema>;

export const articleParamsSchema = z.object({ id: articleIdSchema });
export const articleFileParamsSchema = z.object({ id: articleIdSchema, fileId: z.uuid() });

export const listArticlesQuerySchema = z.object({
  status: z
    .enum(['active', 'inactive', 'all'])
    .default('active')
    .describe('`inactive` e `all` exigem `articles:edit` (403 sem ele).'),
});
export type ListArticlesQuery = z.infer<typeof listArticlesQuerySchema>;

export const createArticleBodySchema = z
  .strictObject({
    ...contentFields,
    icon: contentFields.icon.default('book'),
    color: contentFields.color.default(null),
    active: z.boolean().default(true),
  })
  .meta({ id: 'CreateArticleRequest' });
export type CreateArticleInput = z.infer<typeof createArticleBodySchema>;

const patchFields = z.strictObject({ ...contentFields, active: z.boolean() }).partial();
export const updateArticleBodySchema = z
  .strictObject({ revision: z.number().int().min(1).max(2_147_483_647), ...patchFields.shape })
  .refine(({ revision: _, ...patch }) => Object.values(patch).some((v) => v !== undefined), {
    message: 'Informe ao menos um campo para alterar.',
  })
  .meta({ id: 'UpdateArticleRequest' });
export type UpdateArticleInput = z.infer<typeof updateArticleBodySchema>;

/** `content/articles.json`: os artigos com que uma organização nova começa. Ids únicos. */
export const articleContentSchema = z
  .array(z.strictObject({ id: articleIdSchema, ...contentFields }))
  .max(MAX_ARTICLES)
  .superRefine((articles, ctx) => {
    const seen = new Set<string>();
    articles.forEach((a, index) => {
      if (seen.has(a.id)) ctx.addIssue({ code: 'custom', path: [index, 'id'], message: `Id de artigo repetido: ${a.id}` });
      seen.add(a.id);
    });
  });
export type ArticleContent = z.infer<typeof articleContentSchema>[number];
