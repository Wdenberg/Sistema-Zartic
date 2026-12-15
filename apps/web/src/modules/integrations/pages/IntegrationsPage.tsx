import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { navHref } from '../../../app/nav.ts';
import { hasScope, type Me } from '../../../auth/session.ts';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { ErrorState } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { OPEN_IMPORT_STATE } from '../../customers/open-import.ts';
import { auvoStatusQuery, integrationsKeys } from '../api.ts';
import { CredentialsDialog } from '../components/CredentialsDialog.tsx';
import { HelpDialog } from '../components/HelpDialog.tsx';
import { SyncCoverage } from '../components/SyncCoverage.tsx';
import { SyncDialog } from '../components/SyncDialog.tsx';

const FLOW: readonly (readonly [string, string])[] = [
  ['1 · Carteira de clientes', 'Consulta paginada dos cadastros e conferência antes da importação. O ID Auvo identifica o cliente.'],
  ['2 · Tickets e tarefas', 'Extração separada de chamados e atividades. Campos de prazo e encerramento precisam ser conciliados com a sua conta.'],
  ['3 · Relatório mensal', 'Consolidação por cliente e competência. Revise a prévia e salve em PDF para apresentar.'],
];

const CHECKLIST = [
  'Abrir Menu > Integração na conta Auvo.',
  'Usar "Configurar Auvo" para testar e salvar a API Key e o API Token.',
  'Conferir a primeira importação de clientes.',
  'Validar os campos do AuvoDesk: abertura, primeiro atendimento, situação e encerramento.',
  'Conciliar uma competência antes de emitir relatórios oficiais.',
];

/**
 * Integrações (`/integrations`, RF-30 a RF-32): o estado da conexão com o Auvo, as credenciais (nunca reexibidas), a
 * importação da carteira (na tela de Clientes) e a sincronização dos atendimentos por competência, com a conferência
 * de cada mês. Configurar e sincronizar dependem de `integrations:edit`; importar, de `customers:edit`.
 */
export function IntegrationsPage({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const canEdit = hasScope(me.scopes, 'integrations', 'edit');
  const canImport = hasScope(me.scopes, 'customers', 'edit');
  const status = useQuery(auvoStatusQuery());
  const [open, setOpen] = useState<'credentials' | 'sync' | 'help' | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const configured = status.data?.configured === true;

  function openDialog(kind: 'credentials' | 'sync' | 'help') {
    setFlash(null);
    setOpen(kind);
  }

  return (
    <>
      <PageHead
        eyebrow="CONECTAR PARA ENXERGAR MELHOR"
        title="Integrações"
        subtitle="O AuvoDesk recebe o cliente. O Auvo registra a operação. O 360° consolida."
        actions={
          <button
            type="button"
            className="button secondary"
            disabled={status.isFetching}
            onClick={() => void queryClient.invalidateQueries({ queryKey: integrationsKeys.all })}
          >
            <Icon name="refresh" size={15} /> Atualizar
          </button>
        }
      />
      {flash && (
        <div className="notice blue" role="status">
          <Icon name="circlecheck" size={17} />
          <span>{flash}</span>
        </div>
      )}

      <section className="integration-wide" aria-labelledby="auvo-title">
        <div className="integration-title">
          <h2 id="auvo-title">
            auvo <span className="integration-sub">+ AuvoDesk</span>
          </h2>
          {status.isSuccess && (
            <span className={`chip ${configured ? 'green' : 'yellow'}`}>{configured ? 'Conexão testada' : 'Aguardando configuração'}</span>
          )}
        </div>
        <p className="integration-description">
          Conector que consulta a API oficial do Auvo no servidor. Nesta etapa, os dados vêm para a gestão e os relatórios, sem criar ou alterar
          clientes, chamados ou tarefas no Auvo.
        </p>
        <div className="integration-flow">
          {FLOW.map(([title, text]) => (
            <div className="flow-card" key={title}>
              <strong>{title}</strong>
              <p>{text}</p>
            </div>
          ))}
        </div>
        {(canEdit || canImport) && (
          <div className="integration-actions">
            {canEdit && (
              <button type="button" className="button primary" disabled={status.isPending} onClick={() => openDialog('credentials')}>
                <Icon name="lock" size={15} /> {configured ? 'Atualizar conexão' : 'Configurar Auvo'}
              </button>
            )}
            {canImport && (
              <Link to={navHref('customers')} state={OPEN_IMPORT_STATE} className="button secondary">
                <Icon name="building" size={15} /> Importar clientes
              </Link>
            )}
            {canEdit && (
              <button type="button" className="button secondary" onClick={() => openDialog('sync')}>
                <Icon name="ticket" size={15} /> Sincronizar atendimentos
              </button>
            )}
          </div>
        )}
        {status.isPending ? (
          <p className="state-loading" role="status">
            Conferindo a conexão…
          </p>
        ) : status.isError ? (
          <ErrorState error={status.error} onRetry={() => void status.refetch()} retrying={status.isFetching} />
        ) : (
          <div className="notice blue">
            <Icon name="lock" size={16} />
            <span>
              {configured
                ? `Conexão com o Auvo testada em ${formatDateTime(status.data.testedAt)}. `
                : canEdit
                  ? 'Copie a API Key e o API Token em Menu > Integração da sua conta Auvo e use "Configurar Auvo". '
                  : 'A conexão com o Auvo ainda não foi configurada. '}
              As credenciais ficam criptografadas no servidor, sem ser salvas no navegador nem exibidas de novo.
            </span>
          </div>
        )}
      </section>

      <SyncCoverage
        emptyHint={
          canEdit ? 'Use "Sincronizar atendimentos" para trazer chamados e visitas de um mês.' : 'Os meses aparecem aqui depois da primeira sincronização.'
        }
      />

      <div className="report-columns">
        <section className="integration-wide">
          <h2 className="integration-section-title">Como conectar sua conta</h2>
          <ol className="checklist">
            {CHECKLIST.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
          <button type="button" className="button secondary" onClick={() => openDialog('help')}>
            Ajuda se houver bloqueio <Icon name="chevron" size={14} />
          </button>
        </section>
        <section className="integration-wide">
          <h2 className="integration-section-title">O que a integração faz</h2>
          <ul className="checklist">
            <li>Só lê o Auvo: nenhum cliente, chamado ou tarefa é criado ou alterado lá.</li>
            <li>A importação de clientes não cria usuários nem envia convites aos clientes.</li>
            <li>Sincronizar de novo atualiza os atendimentos pelo ID do Auvo, sem duplicar nem apagar fichas e revisões.</li>
            <li>OMIE permanece previsto para uma etapa futura.</li>
          </ul>
        </section>
      </div>

      {open === 'credentials' && (
        <CredentialsDialog
          // Sem saber o estado (erro ao ler), avisa como se houvesse conexão: a nova só substitui a atual se passar no teste.
          replacing={configured || status.isError}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setFlash('Conexão testada e salva. Agora importe os clientes e sincronize os atendimentos.');
            setOpen(null);
          }}
        />
      )}
      {open === 'sync' && <SyncDialog now={new Date()} onClose={() => setOpen(null)} />}
      {open === 'help' && <HelpDialog onClose={() => setOpen(null)} />}
    </>
  );
}
