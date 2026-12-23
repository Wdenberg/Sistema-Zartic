import { describe, expect, it } from 'vitest';
import { rawAuvoTask, rawAuvoTicket } from '../../../../test/fakes/auvo.js';
import { AuvoError } from './auvo.client.js';
import { kindOf, normalizeOperation, technicalDetail } from './auvo.operations.js';

const opts = { timeZone: 'America/Sao_Paulo', now: new Date('2026-12-02T12:00:00.000Z') };

describe('normalizeOperation', () => {
  it('tarefa: colunas e payload da versão Sites, datas em UTC pelo fuso', () => {
    const op = normalizeOperation('task', rawAuvoTask(501), opts);
    expect(op).toEqual({
      kind: 'task',
      sourceId: '501',
      customerSourceId: '10',
      status: '5',
      owner: 'Técnico Fictício',
      scheduledAt: new Date('2026-10-03T11:00:00.000Z'),
      closedAt: null,
      stage: null,
      slaDue: null,
      payload: {
        title: 'Visita técnica fictícia 501',
        openedAt: '2026-10-01T12:30:00.000Z',
        owner: 'Técnico Fictício',
        finished: true,
        firstAt: null,
        slaDue: null,
        priority: null,
        checkInAt: null,
        system: 'Preventiva',
        linkedTaskIds: [],
        ticketId: null,
        customerSourceId: '10',
        needsMapping: true,
      },
      technicalDetail: null,
    });
  });

  it('chamado: abertura vira a data de referência; vínculos com tarefas preservados', () => {
    const op = normalizeOperation('ticket', rawAuvoTicket(77, { tasks: [{ taskID: 501 }, { id: 502 }, { taskID: '' }, 'x'] }), opts);
    expect(op).toMatchObject({
      kind: 'ticket',
      sourceId: '77',
      status: 'Aberto',
      owner: 'Atendente Fictícia',
      scheduledAt: new Date('2026-10-05T17:00:00.000Z'),
      closedAt: null,
      technicalDetail: null,
      payload: { title: 'Chamado fictício 77', openedAt: '2026-10-05T17:00:00.000Z', owner: 'Atendente Fictícia', finished: null, system: 'A classificar', linkedTaskIds: ['501', '502'] },
    });
  });

  it('chamado do AuvoDesk: situação de `statusDescription` e OS de `taskIds`, com os nomes antigos como reserva (D3)', () => {
    const desk = rawAuvoTicket(78, { status: undefined, tasks: undefined, statusDescription: '  Aguardando fictício ', taskIds: [501, ' 502 ', 501, '', null, { id: 9 }] });
    const op = normalizeOperation('ticket', desk, opts);
    expect(op.status).toBe('Aguardando fictício');
    expect(op.payload.linkedTaskIds).toEqual(['501', '502']);

    const both = normalizeOperation('ticket', rawAuvoTicket(79, { statusDescription: 'Do AuvoDesk', taskIds: [601] }), opts);
    expect(both.status).toBe('Do AuvoDesk');
    expect(both.payload.linkedTaskIds).toEqual(['601']);
    // Lista vazia é resposta do AuvoDesk (sem OS), e não campo ausente.
    expect(normalizeOperation('ticket', rawAuvoTicket(80, { taskIds: [] }), opts).payload.linkedTaskIds).toEqual([]);

    // Só do chamado: a tarefa segue com `taskStatus`. O mapeamento de prazo continua a conferir (RN-27).
    expect(normalizeOperation('task', rawAuvoTask(11, { statusDescription: 'Outra', taskIds: [1] }), opts)).toMatchObject({ payload: { linkedTaskIds: [] } });
    expect(normalizeOperation('task', rawAuvoTask(11, { statusDescription: 'Outra' }), opts).status).not.toBe('Outra');
    expect(op).toMatchObject({ closedAt: null, payload: { firstAt: null, slaDue: null, priority: null, needsMapping: true } });
  });

  it('OS sem chamado: o Auvo manda `ticketId` 0, que vira vazio', () => {
    const ticketOf = (ticketId: unknown) => normalizeOperation('task', rawAuvoTask(13, { ticketId }), opts).payload.ticketId;
    expect([0, '0', '', null].map(ticketOf)).toEqual([null, null, null, null]);
    expect(ticketOf(826)).toBe('826');
  });

  describe('etapa, encerramento e prazo do chamado (RN-27, D3)', () => {
    // Abertura: segunda, 05/10/2026, 14h em São Paulo. A leitura é depois do encerramento.
    const late = { ...opts, now: new Date('2026-12-01T12:00:00Z') };
    const ticket = (extra: Record<string, unknown>) =>
      normalizeOperation('ticket', rawAuvoTicket(90, { statusType: 'Abertura', priority: 'Média', endDate: '2026-10-06T09:00:00', ...extra }), late);

    it('em aberto: prazo de 48 h; o `endDate` preenchido não encerra', () => {
      const op = ticket({});
      expect(op).toMatchObject({ stage: 'open', closedAt: null, slaDue: new Date('2026-10-07T17:00:00Z') });
      expect(op.payload).toMatchObject({ priority: 'Média', needsMapping: false });
    });

    it('só Alta tem 4 h de expediente; maiúsculas e acentos não importam', () => {
      expect(ticket({ priority: 'ALTA' }).slaDue).toEqual(new Date('2026-10-05T21:00:00Z'));
      // Aberto às 16h: 2 h na segunda, até as 18h, e 2 h na terça, a partir das 8h.
      expect(ticket({ priority: 'Alta', creationDate: '2026-10-05T16:00:00' }).slaDue).toEqual(new Date('2026-10-06T13:00:00Z'));
      for (const priority of ['media', 'Baixa']) expect(ticket({ priority }).slaDue).toEqual(new Date('2026-10-07T17:00:00Z'));
    });

    it('encerrado: `endDate`; fora do intervalo entre a abertura e agora, a conferir', () => {
      expect(ticket({ statusType: 'Encerramento' })).toMatchObject({ stage: 'closed', closedAt: new Date('2026-10-06T12:00:00Z'), payload: { needsMapping: false } });
      for (const endDate of [null, 'ontem', '2026-10-05T13:59:59', '2027-01-01T00:00:00']) {
        expect(ticket({ statusType: 'Encerramento', endDate }), String(endDate)).toMatchObject({ stage: 'closed', closedAt: null, payload: { needsMapping: true } });
      }
    });

    it('cancelado: sem prazo nem encerramento, qualquer que seja a prioridade', () => {
      expect(ticket({ statusType: 'Cancelamento', priority: null })).toMatchObject({ stage: 'cancelled', closedAt: null, slaDue: null, payload: { needsMapping: false } });
    });

    it('situação, prioridade ou abertura não reconhecida: a conferir, sem prazo', () => {
      expect(ticket({ statusType: 'Outra' })).toMatchObject({ stage: null, slaDue: null, payload: { needsMapping: true } });
      expect(ticket({ priority: 'Urgente' })).toMatchObject({ stage: 'open', slaDue: null, payload: { priority: 'Urgente', needsMapping: true } });
      expect(ticket({ creationDate: null })).toMatchObject({ slaDue: null, payload: { needsMapping: true } });
    });

    it('tarefa: guarda o check-in e ignora os campos do chamado', () => {
      const op = normalizeOperation('task', rawAuvoTask(12, { checkInDate: '2026-10-03T08:10:00', statusType: 'Encerramento', priority: 'Alta', endDate: '2026-10-03T09:00:00' }), late);
      expect(op).toMatchObject({ stage: null, closedAt: null, slaDue: null, payload: { priority: null, checkInAt: '2026-10-03T11:10:00.000Z' } });
    });
  });

  it('RN-27: tarefa finalizada com check-out não preenche primeiro atendimento nem encerramento', () => {
    const op = normalizeOperation('task', rawAuvoTask(9, { finished: true, checkInDate: '2026-10-03T08:10:00', checkOutDate: '2026-10-03T09:00:00' }), opts);
    expect(op.closedAt).toBeNull();
    expect(op.payload.firstAt).toBeNull();
    expect(op.payload.needsMapping).toBe(true);
    // A listagem que já traz check-in/out gera a ficha inicial.
    expect(op.technicalDetail?.times).toEqual([
      { label: 'Check-in da visita', value: '2026-10-03T11:10:00.000Z' },
      { label: 'Check-out da visita', value: '2026-10-03T12:00:00.000Z' },
    ]);
  });

  it('padrões da versão Sites quando faltam campos', () => {
    const task = normalizeOperation('task', { taskID: 3, finished: 'sim' }, opts);
    expect(task).toMatchObject({ customerSourceId: null, status: null, owner: null, scheduledAt: null });
    expect(task.payload).toMatchObject({ title: 'Tarefa Auvo 3', owner: 'Não informado', system: 'A classificar', finished: null, openedAt: null });
    const ticket = normalizeOperation('ticket', { id: 4, description: 'Pela descrição', taskStatus: 'x'.repeat(120) }, opts);
    expect(ticket.payload.title).toBe('Pela descrição');
    expect(ticket.status).toHaveLength(60);
  });

  it('responsável do chamado do AuvoDesk (`userResponsableName`), com o nome da versão Sites como reserva (D10)', () => {
    const desk = normalizeOperation('ticket', rawAuvoTicket(8, { responsableUserName: undefined, userResponsableName: '  Lúcia Ferraz ' }), opts);
    expect([desk.owner, desk.payload.owner]).toEqual(['Lúcia Ferraz', 'Lúcia Ferraz']);
    const both = normalizeOperation('ticket', rawAuvoTicket(9, { userResponsableName: 'Nome do AuvoDesk', responsableUserName: 'Nome antigo' }), opts);
    expect(both.owner).toBe('Nome do AuvoDesk');
    const none = normalizeOperation('ticket', rawAuvoTicket(10, { responsableUserName: '   ' }), opts);
    expect([none.owner, none.payload.owner]).toEqual([null, 'Não informado']);
  });

  it('data em formato desconhecido fica nula', () => {
    expect(normalizeOperation('task', rawAuvoTask(1, { taskDate: '03/10/2026', creationDate: 'ontem' }), opts)).toMatchObject({ scheduledAt: null, payload: { openedAt: null } });
  });

  it('registro sem ID → erro do Auvo', () => {
    expect(() => normalizeOperation('task', { id: 5 }, opts)).toThrow(AuvoError);
    expect(() => normalizeOperation('ticket', { taskID: 5 }, opts)).toThrow('Há registros sem identificador reconhecido.');
  });

  it('kindOf', () => {
    expect(kindOf('tasks')).toBe('task');
    expect(kindOf('tickets')).toBe('ticket');
  });
});

describe('technicalDetail', () => {
  it('extrai perguntas e respostas aninhadas, sem repetir, com relatório e data de coleta', () => {
    const detail = technicalDetail(
      {
        report: 'Relatório fictício',
        questionnaires: [
          {
            description: 'Checklist',
            answers: [
              { question: { description: 'Equipamento ligado?' }, answer: 'Sim' },
              { questionDescription: 'Fotos', reply: ['foto-1', 'foto-2'] },
              { question: 'Equipamento ligado?', answer: 'Sim' },
              { question: 'Observação', response: { text: 'Sem falhas' } },
              { question: 'Vazio', answer: '' },
            ],
          },
        ],
      },
      opts,
    );
    expect(detail).toEqual({
      collectedAt: '2026-12-02T12:00:00.000Z',
      report: 'Relatório fictício',
      answers: [
        { question: 'Equipamento ligado?', answer: 'Sim' },
        { question: 'Fotos', answer: 'foto-1; foto-2' },
        { question: 'Observação', answer: 'Sem falhas' },
      ],
      times: [],
    });
  });

  it('limites da versão Sites: 100 respostas, relatório até 6000 e resposta até 4000 caracteres', () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ question: `Pergunta ${i}`, answer: 'x'.repeat(5000) }));
    const detail = technicalDetail({ report: 'r'.repeat(7000), questionnaireAnswers: many }, opts);
    expect(detail.answers).toHaveLength(100);
    expect(detail.answers[0]?.answer).toHaveLength(4000);
    expect(detail.report).toHaveLength(6000);
  });

  it('entrada que não é objeto → ficha vazia', () => {
    expect(technicalDetail(null, opts)).toEqual({ collectedAt: '2026-12-02T12:00:00.000Z', report: '', answers: [], times: [] });
  });
});
