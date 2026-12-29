import type { Article, ArticleSection, NewArticle } from './api.ts';

/** O formulário do artigo: tudo texto, como nos campos. Numa seção em lista, cada linha de `body` é um passo. */
export type SectionDraft = { title: string; kind: 'text' | 'items'; body: string };
export type ArticleDraft = {
  title: string;
  category: string;
  icon: string;
  color: '' | 'gold' | 'mint';
  minutes: string;
  summary: string;
  intro: string;
  sections: SectionDraft[];
};

/** Limites da API (`docs/spec/artigos-visao-geral.md`, "Limites"). */
export const LIMITS = { title: 200, category: 80, summary: 300, intro: 1000, minutes: 60, sections: 20, sectionTitle: 200, text: 2000, items: 20, item: 500 } as const;

export const EMPTY_SECTION: SectionDraft = { title: '', kind: 'text', body: '' };
export const EMPTY_DRAFT: ArticleDraft = { title: '', category: '', icon: 'book', color: '', minutes: '3', summary: '', intro: '', sections: [EMPTY_SECTION] };

/** Partes do formulário para reaplicar o rascunho depois de um `409`, com os rótulos da tela. */
export const PARTS: readonly (readonly [keyof ArticleDraft, string])[] = [
  ['title', 'Título'],
  ['category', 'Categoria'],
  ['icon', 'Ícone'],
  ['color', 'Cor'],
  ['minutes', 'Minutos de leitura'],
  ['summary', 'Resumo'],
  ['intro', 'Introdução'],
  ['sections', 'Seções'],
];

export const draftOf = (a: Article): ArticleDraft => ({
  title: a.title,
  category: a.category,
  icon: a.icon,
  color: a.color ?? '',
  minutes: String(a.minutes),
  summary: a.summary,
  intro: a.intro,
  sections: a.sections.map((s) => ('items' in s ? { title: s.title, kind: 'items', body: s.items.join('\n') } : { title: s.title, kind: 'text', body: s.text })),
});

const steps = (body: string) =>
  body
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const toSection = ({ title, kind, body }: SectionDraft): ArticleSection => (kind === 'items' ? { title, items: steps(body) } : { title, text: body });

export const toInput = (d: ArticleDraft) =>
  ({ ...d, color: d.color || null, minutes: Number(d.minutes), sections: d.sections.map(toSection) }) satisfies Omit<NewArticle, 'active'>;

const REQUIRED = 'Preencha este campo.';

/**
 * O que falta, por campo (`title`, `sections.0.body`). Conferido aqui porque a API, numa seção recusada, só diz que a
 * seção é inválida, sem o campo. O resto da validação continua com ela.
 */
export function draftErrors(d: ArticleDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const key of ['title', 'category', 'summary', 'intro'] as const) if (!d[key].trim()) errors[key] = REQUIRED;
  const minutes = Number(d.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > LIMITS.minutes) errors.minutes = `Informe de 1 a ${LIMITS.minutes} minutos.`;
  d.sections.forEach((section, i) => {
    if (!section.title.trim()) errors[`sections.${i}.title`] = REQUIRED;
    const lines = steps(section.body);
    const body = `sections.${i}.body`;
    if (!lines.length) errors[body] = REQUIRED;
    else if (section.kind === 'text' && section.body.trim().length > LIMITS.text) errors[body] = `Use até ${LIMITS.text} caracteres.`;
    else if (section.kind === 'items' && lines.length > LIMITS.items) errors[body] = `Use até ${LIMITS.items} passos.`;
    else if (section.kind === 'items' && lines.some((line) => line.length > LIMITS.item)) errors[body] = `Cada passo pode ter até ${LIMITS.item} caracteres.`;
  });
  return errors;
}
