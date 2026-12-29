/** Público: o `bootstrap` grava estas linhas ao criar a organização. */
export interface InitialCategory {
  organizationId: string;
  name: string;
  slug: string;
  sortOrder: number;
  at: Date;
}

/** Categorias com que uma organização nova começa (RF-102). As existentes as receberam na migration 0011. */
export function initialCategories(organizationId: string, at: Date): InitialCategory[] {
  return [
    { organizationId, name: 'CFTV', slug: 'cftv', sortOrder: 1, at },
    { organizationId, name: 'INFRA', slug: 'infra', sortOrder: 2, at },
  ];
}
