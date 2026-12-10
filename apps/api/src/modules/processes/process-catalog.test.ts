import { describe, expect, it } from 'vitest';
import { loadProcessCatalog } from './process-catalog.js';
import { PEOPLE_SECTOR } from './step.rules.js';

const template = (id: string, stepIds: string[]) => ({
  id,
  sector: 'Compras',
  name: `Modelo ${id}`,
  trigger: 'Pedido',
  steps: stepIds.map((s) => ({ id: s, title: 'Etapa', suggestedRole: 'Compras', guidance: '1 dia', dependency: 'Etapa anterior', evidence: 'Pedido' })),
});

describe('catálogo de processos', () => {
  it('o catálogo portado da versão Sites é válido: 25 modelos, 32 indicadores, etapas com id único', () => {
    const catalog = loadProcessCatalog();
    expect(catalog.templates).toHaveLength(25);
    expect(catalog.indicators).toHaveLength(32);
    expect(catalog.template('P01')?.sector).toBe(PEOPLE_SECTOR);
    expect(catalog.template('P10')?.steps).toHaveLength(14);
    expect(catalog.template('nao-existe')).toBeUndefined();
    const stepIds = catalog.templates.flatMap((t) => t.steps.map((s) => s.id));
    expect(new Set(stepIds).size).toBe(stepIds.length);
  });

  it('catálogo inválido derruba o boot (modelo ou etapa repetidos, campo faltando, id fora do formato)', () => {
    const invalid = [
      { templates: [template('A', ['A-1']), template('A', ['A-2'])], indicators: [] },
      { templates: [template('A', ['X-1']), template('B', ['X-1'])], indicators: [] },
      { templates: [{ ...template('A', ['A-1']), name: '' }], indicators: [] },
      { templates: [template('A', ['A/1'])], indicators: [] },
      { templates: [template('A', [])], indicators: [] },
      { templates: [], indicators: [] },
      { templates: [template('A', ['A-1'])] },
    ];
    for (const raw of invalid) expect(() => loadProcessCatalog(raw), JSON.stringify(raw).slice(0, 80)).toThrow();
    expect(loadProcessCatalog({ templates: [template('A', ['A-1'])], indicators: [] }).template('A')?.steps[0]?.id).toBe('A-1');
  });
});
