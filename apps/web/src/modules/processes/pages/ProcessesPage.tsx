import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { KeyboardEvent } from 'react';
import type { Me } from '../../../auth/session.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useSearchParam } from '../../../lib/use-search-param.ts';
import { catalogQuery, parseSituation, processesKeys, summaryQuery } from '../api.ts';
import { CatalogTab } from '../components/CatalogTab.tsx';
import { MetricsTab } from '../components/MetricsTab.tsx';
import { RunsTab } from '../components/RunsTab.tsx';

const TABS = [
  ['catalog', 'Modelos da empresa'],
  ['runs', 'Em acompanhamento'],
  ['metrics', 'Prazos e produtividade'],
] as const;
type Tab = (typeof TABS)[number][0];

const tabOf = (value: string | null): Tab => (value === 'runs' || value === 'metrics' ? value : 'catalog');

/**
 * Processos e prazos (RF-50 a RF-53): os modelos do catálogo, os processos em acompanhamento (por cursor, com
 * busca, setor e situação filtrados na API) e os indicadores. Os contadores vêm prontos da API, sobre todos os processos que a pessoa vê; a
 * tela não baixa a base para contar. Aba, setor e situação ficam na URL; o texto das buscas, não.
 */
export function ProcessesPage({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const [params, setParam] = useSearchParam();
  const tab = tabOf(params.get('tab'));
  const sector = params.get('sector')?.slice(0, 60) ?? '';
  const situation = parseSituation(params.get('situation'));
  const catalog = useQuery(catalogQuery());
  const summary = useQuery(summaryQuery());

  const selectTab = (next: Tab) => setParam('tab', next === 'catalog' ? '' : next);
  // Setas entre as abas (padrão de `tablist`).
  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const at = TABS.findIndex(([id]) => id === tab);
    const next = TABS[(at + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]![0];
    selectTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
  }

  const count = (value: number | undefined) => (value === undefined ? '…' : value.toLocaleString('pt-BR'));
  const stats: [string, string][] = [
    [count(catalog.data?.templates.length), 'Modelos disponíveis'],
    [count(summary.data?.runs), 'Processos iniciados'],
    [count(summary.data?.steps.unassigned), 'Etapas sem responsável'],
    [count(summary.data?.steps.late), 'Etapas atrasadas'],
  ];

  return (
    <>
      <PageHead
        eyebrow="GESTÃO DA EMPRESA"
        title="Processos e prazos"
        subtitle="Cada etapa com seu próximo passo. Defina os responsáveis conforme começar a usar."
        actions={
          <button type="button" className="button secondary" onClick={() => void queryClient.invalidateQueries({ queryKey: processesKeys.all })}>
            <Icon name="refresh" size={15} /> Atualizar
          </button>
        }
      />
      <div className="p-intro">
        <div>
          <Icon name="grid" size={22} />
          <strong>Uma base para toda a Zartic</strong>
          <p>
            {catalog.data ? `${catalog.data.templates.length} modelos prontos para usar.` : 'Modelos prontos para usar.'} Os responsáveis começam em
            aberto.
          </p>
        </div>
        <span className="chip green">Documentos obrigatórios na conclusão</span>
      </div>
      <div className="p-stats">
        {stats.map(([value, label]) => (
          <div key={label}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      {summary.isError && <ErrorNotice error={summary.error} />}
      <div className="p-tabs" role="tablist" aria-label="Processos" onKeyDown={onTabKey}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`p-tab-${id}`}
            data-tab={id}
            aria-selected={tab === id}
            aria-controls="p-tabpanel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => selectTab(id)}
          >
            {label}
            {id === 'catalog' && catalog.data && <small>{catalog.data.templates.length}</small>}
            {id === 'runs' && summary.data && <small>{summary.data.runs}</small>}
          </button>
        ))}
      </div>
      <div id="p-tabpanel" role="tabpanel" aria-labelledby={`p-tab-${tab}`}>
        {tab === 'catalog' ? (
          <CatalogTab me={me} catalog={catalog} sector={sector} onSector={(value) => setParam('sector', value)} />
        ) : tab === 'runs' ? (
          <RunsTab
            catalog={catalog.data}
            sector={sector}
            onSector={(value) => setParam('sector', value)}
            situation={situation}
            onSituation={(value) => setParam('situation', value)}
            onChooseTemplate={() => selectTab('catalog')}
          />
        ) : (
          <MetricsTab summary={summary} indicators={catalog.data?.indicators} />
        )}
      </div>
    </>
  );
}
