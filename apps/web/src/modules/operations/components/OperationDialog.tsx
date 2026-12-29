import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { periodLabel } from '../../../lib/period.ts';
import { fetchTechnicalDetail, operationsKeys, type Operation } from '../api.ts';
import { operationCustomer, operationNumber } from '../status.ts';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <small>{label}</small>
      <strong>{children}</strong>
    </div>
  );
}

const yesNo = (value: boolean | null) => (value === true ? 'Sim' : value === false ? 'Não' : 'A conferir');

/**
 * Um atendimento (RF-35) e a ficha técnica da OS (RF-33). A ficha é consultada no Auvo só a pedido ("Consultar ficha
 * do Auvo"), com `records:edit` ou `reports:edit`, como a API; a resposta substitui a ficha anterior e aparece aqui,
 * e as listas são relidas. Chamado não tem ficha (`422`), então o botão é só da tarefa.
 */
export function OperationDialog({ operation, canFetchDetail, onClose }: { operation: Operation; canFetchDetail: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState(operation);
  const [fetched, setFetched] = useState<number | null>(null);
  const detail = useMutation({
    mutationFn: () => fetchTechnicalDetail(current.id),
    onSuccess: (updated) => {
      setCurrent(updated);
      setFetched(updated.technicalDetail?.answers.length ?? 0);
      void queryClient.invalidateQueries({ queryKey: operationsKeys.all });
    },
  });
  const task = current.kind === 'task';
  const tech = current.technicalDetail;

  return (
    <Dialog
      title={current.title}
      subtitle={`${operationNumber(current)} · ${operationCustomer(current)}`}
      onClose={() => {
        if (!detail.isPending) onClose();
      }}
      footer={
        <>
          <button type="button" className="button secondary" disabled={detail.isPending} onClick={onClose}>
            Fechar
          </button>
          {task && canFetchDetail && (
            <button
              type="button"
              className="button primary"
              disabled={detail.isPending}
              onClick={() => {
                setFetched(null);
                detail.mutate();
              }}
            >
              <Icon name="refresh" size={15} />{' '}
              {detail.isPending ? 'Consultando o Auvo…' : tech ? 'Atualizar ficha do Auvo' : 'Consultar ficha do Auvo'}
            </button>
          )}
        </>
      }
    >
      <div className="detail-facts operation-facts">
        <Fact label="Tipo de registro">{task ? 'Tarefa / visita' : 'Chamado'}</Fact>
        <Fact label="Responsável">{current.owner}</Fact>
        <Fact label="Sistema">{current.system}</Fact>
        <Fact label="Situação no Auvo">{current.status || 'Não informada'}</Fact>
        {task ? (
          <>
            <Fact label="Agendamento">{formatDateTime(current.scheduledAt)}</Fact>
            <Fact label="Tarefa finalizada">{yesNo(current.finished)}</Fact>
            <Fact label="Chamado vinculado">{current.ticketId ?? '—'}</Fact>
          </>
        ) : (
          <>
            <Fact label="Abertura">{formatDateTime(current.openedAt)}</Fact>
            <Fact label="Prioridade">{current.priority ?? 'Não informada'}</Fact>
            <Fact label="Primeiro atendimento">{formatDateTime(current.firstAt)}</Fact>
            <Fact label="Prazo do 1º atendimento">{formatDateTime(current.slaDue)}</Fact>
            <Fact label="Conclusão do chamado">{formatDateTime(current.closedAt)}</Fact>
            <Fact label="OS vinculadas">{current.linkedTaskIds.length ? current.linkedTaskIds.join(', ') : '—'}</Fact>
          </>
        )}
        <Fact label="Competência sincronizada">{periodLabel(current.sourcePeriod)}</Fact>
      </div>

      {!task && current.needsMapping && (
        <div className="notice">
          <Icon name="info" size={16} />
          <span>
            A situação, a prioridade ou as datas deste chamado não foram reconhecidas. Confira no AuvoDesk e sincronize a competência de
            novo em Integrações.
          </span>
        </div>
      )}

      {!task && !current.needsMapping && (
        <p className="data-note">
          Primeiro atendimento é a chegada do técnico na OS vinculada. O prazo é contado da abertura: 4 horas de expediente na prioridade
          Alta e 48 horas nas demais. No relatório do cliente, só contam os horários conferidos na revisão.
        </p>
      )}

      {task &&
        (tech ? (
          <section className="review-source" aria-label="Ficha consultada no Auvo">
            <h3>Ficha consultada no Auvo</h3>
            <p>{tech.report || 'Sem relato complementar.'}</p>
            {tech.answers.map((answer, index) => (
              <div className="review-source-answer" key={`${index}:${answer.question}`}>
                <strong>{answer.question}</strong>
                <p>{answer.answer}</p>
              </div>
            ))}
            {tech.times.length > 0 && (
              <ul className="technical-times">
                {tech.times.map((time, index) => (
                  <li key={`${index}:${time.label}`}>
                    {time.label}: {formatDateTime(time.value)}
                  </li>
                ))}
              </ul>
            )}
            <small>Consultada em {formatDateTime(tech.collectedAt)}</small>
          </section>
        ) : (
          <p className="data-note">A ficha técnica desta OS ainda não foi consultada no Auvo.</p>
        ))}

      {detail.isPending && (
        <p className="state-loading" role="status">
          Consultando a ficha desta OS no Auvo…
        </p>
      )}
      {fetched !== null && (
        <div className="notice blue" role="status">
          <Icon name="circlecheck" size={16} />
          <span>
            Ficha atualizada: {fetched} {fetched === 1 ? 'resposta reconhecida' : 'respostas reconhecidas'} para conferência.
          </span>
        </div>
      )}
      {detail.isError && <ErrorNotice error={detail.error} />}

      <div className="info-note">
        <Icon name="info" size={15} />
        <span>O Auvo / AuvoDesk continua como origem do atendimento. Esta tela consolida informações para gestão e relatório.</span>
      </div>
    </Dialog>
  );
}
