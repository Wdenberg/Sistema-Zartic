import { z } from 'zod';

/**
 * Artigos 360 (RF-70): conteúdo estático versionado em `content/articles.json`, porte de `lib/articles.ts`
 * da versão Sites. O mesmo schema valida o arquivo no boot e documenta a resposta.
 */

const text = (max: number) => z.string().trim().min(1).max(max);

/** Seção do artigo: um parágrafo (`text`) ou uma lista de passos (`items`), como na versão Sites. */
export const articleSectionSchema = z
  .union([
    z.strictObject({ title: text(200), text: text(2000) }),
    z.strictObject({ title: text(200), items: z.array(text(500)).min(1).max(20) }),
  ])
  .meta({ id: 'ArticleSection' });

export const articleSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9-]{1,60}$/),
    title: text(200),
    category: text(80),
    /** Nome do ícone no conjunto do front (`icons.js`). */
    icon: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
    /** Cor de destaque do cartão; `null` = padrão. */
    color: z.enum(['gold', 'mint']).nullable(),
    minutes: z.number().int().min(1).max(60),
    summary: text(300),
    intro: text(1000),
    sections: z.array(articleSectionSchema).min(1).max(20),
  })
  .meta({ id: 'Article' });
export type Article = z.infer<typeof articleSchema>;

export const articleListSchema = z.object({ items: z.array(articleSchema) }).meta({ id: 'ArticleList' });
export type ArticleList = z.infer<typeof articleListSchema>;

/** O arquivo inteiro: até 200 artigos, ids únicos. */
export const articleContentSchema = z
  .array(articleSchema)
  .max(200)
  .superRefine((articles, ctx) => {
    const seen = new Set<string>();
    articles.forEach((a, index) => {
      if (seen.has(a.id)) ctx.addIssue({ code: 'custom', path: [index, 'id'], message: `Id de artigo repetido: ${a.id}` });
      seen.add(a.id);
    });
  });
