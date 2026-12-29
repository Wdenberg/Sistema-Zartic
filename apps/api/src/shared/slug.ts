/** Identificador para URL a partir de um texto ("Câmeras IP" → `cameras-ip`). Sem letra nem número → `''`. */
export function slugify(text: string, max: number): string {
  const dashed = text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return dashed.replace(/^-/, '').slice(0, max).replace(/-$/, '');
}
