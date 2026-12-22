import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ModuleLink } from '../../../app/ModuleLink.tsx';
import type { NavId } from '../../../app/nav.ts';
import { hasScope, type Me } from '../../../auth/session.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon, type IconName } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { periodLabel } from '../../../lib/period.ts';
import { overviewQuery, type Overview } from '../api.ts';

type Card = { label: string; value: number; icon: IconName; tone: '' | 'yellow' | 'red' | 'green'; target: NavId; note: string };

/** Os indicadores da visão geral, na ordem da tela. Processos atrasados só aparecem para quem vê Processos (RF-71). */
export function overviewCards(overview: Overview): Card[] {
  const month = periodLabel(overview.operations.period);
  const cards: Card[] = [
    { label: 'Clientes ativos', value: overview.customers.active, icon: 'building', tone: '', target: 'customers', note: 'Carteira cadastrada ou importada' },
    { label: 'Tarefas (OS)', value: overview.operations.tasks, icon: 'calendar', tone: '', target: 'records', note: `Sincronizadas em ${month}` },
    { label: 'Chamados', value: overview.operations.tickets, icon: 'ticket', tone: 'yellow', target: 'records', note: `Sincronizados em ${month}` },
    {
      label: 'Sincronizações com falha',
      value: overview.sync.failed,
      icon: overview.sync.failed ? 'alert' : 'circlecheck',
      tone: overview.sync.failed ? 'red' : 'green',
      target: 'integrations',
      note: overview.sync.failed ? 'Última tentativa falhou' : 'Nenhuma falha na última tentativa',
    },
  ];
  if (overview.processes) {
    cards.push({
      label: 'Processos atrasados',
      value: overview.processes.late,
      icon: 'clock',
      tone: overview.processes.late ? 'red' : 'green',
      target: 'processes',
      note: 'Com etapa aberta e prazo vencido',
    });
  }
  return cards;
}

/**
 * Visão geral (`/`, RF-71): só os agregados de `GET /api/overview`, sem registros. Cada indicador leva à área dele,
 * quando o usuário tem acesso a ela; os detalhes ficam nas áreas autorizadas.
 */
export function OverviewPage({ me }: { me: Me }) {
  const overview = useQuery(overviewQuery());
  const can = (id: NavId) => hasScope(me.scopes, id);

  return (
    <section>
      <PageHead
        eyebrow="CONTROLE E PRESTAÇÃO DE CONTAS"
        title="Uma visão de toda a operação."
        subtitle="Clientes no AuvoDesk. Gestão e relatórios no Zartic 360°."
        actions={
          <>
            <button type="button" className="button secondary" disabled={overview.isFetching} onClick={() => void overview.refetch()}>
              <Icon name="refresh" size={15} /> Atualizar
            </button>
            {can('reports') && (
              <ModuleLink id="reports" className="button primary">
                <Icon name="calendar" size={16} /> Relatório mensal
              </ModuleLink>
            )}
          </>
        }
      />
      {overview.isPending ? (
        <LoadingState label="Carregando os indicadores…" />
      ) : overview.isError && !overview.data ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} retrying={overview.isFetching} />
      ) : (
        <>
          {/* "Atualizar" que falha com os números já na tela: o aviso aparece e os números anteriores ficam. */}
          {overview.isRefetchError && <ErrorNotice error={overview.error} />}
          <Indicators overview={overview.data} can={can} />
        </>
      )}
    </section>
  );
}

function Indicators({ overview, can }: { overview: Overview; can: (id: NavId) => boolean }) {
  return (
    <>
      <section className="internal-hero">
        <div>
          <div className="hero-kicker">ZARTIC 360° · GESTÃO INTERNA</div>
          <h2>
            Dados que mostram o trabalho.
            <br />
            <span>Clareza que fortalece a relação.</span>
          </h2>
          <p>Transforme o histórico de atendimento em uma prestação de contas por cliente.</p>
        </div>
        <div className="hero-counter">
          <div>
            <strong>{String(overview.customers.active).padStart(2, '0')}</strong>
            <small>clientes ativos nesta base</small>
          </div>
        </div>
      </section>
      <div className="stats overview-stats">
        {overviewCards(overview).map((card) => (
          <StatCard key={card.label} card={card} linked={can(card.target)} />
        ))}
      </div>
      <p className="data-note">Números calculados em {formatDateTime(overview.generatedAt)}. A API os atualiza a cada minuto.</p>
      <div className="internal-grid">
        <div className="notice blue">
          <Icon name="shield" size={18} />
          <span>Os detalhes operacionais (clientes, atendimentos, relatórios) ficam nas áreas autorizadas para seu usuário.</span>
        </div>
        <aside className="setup-card">
          <h2>Próximos passos</h2>
          {[
            ['1', 'Cadastrar a carteira', 'Importar todos os clientes do Auvo ou conferir um arquivo CSV.'],
            ['2', 'Conectar o atendimento', 'Consultar tickets e tarefas sem alterar dados no Auvo.'],
            ['3', 'Apresentar o mês', 'Revisar o relatório e salvar uma versão em PDF.'],
          ].map(([n, title, text]) => (
            <div key={n} className="setup-step">
              <span className="step-number">{n}</span>
              <div>
                <strong>{title}</strong>
                <p>{text}</p>
              </div>
            </div>
          ))}
          {can('integrations') && (
            <ModuleLink id="integrations" className="text-link">
              Preparar integração <Icon name="arrow" size={13} />
            </ModuleLink>
          )}
        </aside>
      </div>
    </>
  );
}

function StatCard({ card, linked }: { card: Card; linked: boolean }) {
  const body: ReactNode = (
    <>
      <div className="stat-top">
        {card.label}
        <span className="stat-icon">
          <Icon name={card.icon} size={16} />
        </span>
      </div>
      <strong>{String(card.value).padStart(2, '0')}</strong>
      <small>{card.note}</small>
    </>
  );
  const className = card.tone ? `stat ${card.tone}` : 'stat';
  return linked ? (
    <ModuleLink id={card.target} className={className}>
      {body}
    </ModuleLink>
  ) : (
    <div className={className}>{body}</div>
  );
}
