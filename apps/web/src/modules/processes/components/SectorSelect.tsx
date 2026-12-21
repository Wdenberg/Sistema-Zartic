import type { ProcessCatalog } from '../api.ts';

/** Setores do catálogo, na ordem em que aparecem. */
export const sectorsOf = (catalog: ProcessCatalog | undefined) => [...new Set(catalog?.templates.map((t) => t.sector) ?? [])];

/** Filtro de setor: nos modelos, sobre o catálogo; nos processos, enviado à API (`?sector`). */
export function SectorSelect({ catalog, value, onChange }: { catalog: ProcessCatalog | undefined; value: string; onChange: (sector: string) => void }) {
  const sectors = sectorsOf(catalog);
  // Setor da URL fora do catálogo (link antigo): continua escolhido, para a pessoa ver o filtro e poder limpar.
  if (value && !sectors.includes(value)) sectors.push(value);
  return (
    <select aria-label="Filtrar setor" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">Todos os setores</option>
      {sectors.map((sector) => (
        <option key={sector} value={sector}>
          {sector}
        </option>
      ))}
    </select>
  );
}
