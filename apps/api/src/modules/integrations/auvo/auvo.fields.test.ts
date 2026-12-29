import { describe, expect, it } from 'vitest';
import { describeFields, formatFieldReport, MIN_TICKETS_PER_VALUE, type FieldReport } from './auvo.fields.js';

const field = (report: FieldReport, path: string) => {
  const found = report.fields.find((f) => f.path === path);
  if (!found) throw new Error(`campo ${path} ausente`);
  return found;
};
const print = (items: readonly unknown[]) => formatFieldReport(describeFields(items), { period: '2026-11', count: items.length, maxPages: 3 }).join('\n');
const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));
const shown = (report: FieldReport, path: string) => field(report, path).values.map((v) => v.value);

describe('auvo.fields: estrutura dos chamados sem os dados (D3)', () => {
  it('estrutura: tipos, preenchimento e total de campos, listas e objetos internos', () => {
    const report = describeFields([
      { id: 1, closeDate: null, requester: { name: 'Pessoa A' }, tasks: [{ taskID: 501, checkInDate: '2026-11-03T09:10:00' }], tags: ['a', 'b'] },
      { id: 2, closeDate: '05/11/2026 16:00', requester: { name: 'Pessoa B' }, tasks: [{ taskID: 502 }, { taskID: 503, checkInDate: '' }], tags: ['c'] },
      { id: 3, address: 'Rua Exemplo, 100', tasks: [] },
      { id: 4, closeDate: '2026-11-07T09:00:00' },
    ]);
    expect(field(report, 'id')).toMatchObject({ types: ['number'], present: 4, total: 4, choice: false, values: [] });
    // Nulo e ausente não contam como preenchido; os dois formatos de data aparecem.
    expect(field(report, 'closeDate')).toMatchObject({ types: ['null', 'string'], present: 2, total: 4, dates: 2 });
    expect(field(report, 'closeDate').dateFormats.map((d) => d.format).sort()).toEqual(['99/99/9999 99:99', '9999-99-99T99:99:99']);
    // Lista vazia não conta como preenchida; os campos dos elementos contam sobre os 3 elementos.
    expect(field(report, 'tasks')).toMatchObject({ types: ['array'], present: 2, total: 4 });
    expect(field(report, 'tasks[].taskID')).toMatchObject({ present: 3, total: 3 });
    expect(field(report, 'tasks[].checkInDate')).toMatchObject({ present: 1, total: 3, dates: 1 });
    expect(field(report, 'requester.name')).toMatchObject({ present: 2, total: 2 });
    expect(field(report, 'tags[]')).toMatchObject({ present: 3, total: 3 });
    expect(field(report, 'address')).toMatchObject({ present: 1, total: 4 });
  });

  it('datas: conta e mostra só o formato, nunca o valor, nem em campo de opção', () => {
    const items = times(4, (i) => ({ creationDate: i < 3 ? '2026-11-03T08:00:00' : '2026-11-05T11:00:00Z', statusDate: '2026-11-04', status: '2026-11-04' }));
    const report = describeFields(items);
    expect(field(report, 'creationDate')).toMatchObject({
      dates: 4,
      dateFormats: [
        { format: '9999-99-99T99:99:99', count: 3 },
        { format: '9999-99-99T99:99:99Z', count: 1 },
      ],
    });
    expect(field(report, 'statusDate')).toMatchObject({ dates: 4, values: [], hiddenValues: 0 });
    expect(field(report, 'status')).toMatchObject({ dates: 4, values: [], hiddenValues: 0 });
    expect(print(items)).not.toContain('2026-11-0');
    expect(print(items)).toContain('| status | string | 4/4 | 4 (9999-99-99 ×4) | só datas |');
  });

  it('campos de opção: valores de prioridade, situação, tipo, nível e SLA que se repetem aparecem', () => {
    const report = describeFields(
      times(12, (i) => ({
        priority: ['Baixa', 'Normal', 'Emergencial'][i % 3],
        priorityId: i % 3,
        ticketStatusDescription: i < 8 ? 'Em Andamento' : 'Finalizado',
        status: { id: i % 2, description: i % 2 ? 'Aberto' : 'Fechado' },
        type: { name: 'Corretiva' },
        situação: 'Aguardando',
        state: i % 2 ? 'Em Atendimento' : 'Aguardando Cliente',
        fase: 'Concluído',
        criticidade: 'Alta',
        firstResponseSla: i % 2 ? 'No prazo' : 'Atrasado',
        exceptionKind: 'Nenhuma',
        finished: i % 2 === 0,
      })),
    );
    expect(field(report, 'priority')).toMatchObject({
      choice: true,
      hiddenValues: 0,
      values: [
        { value: 'Baixa', count: 4 },
        { value: 'Emergencial', count: 4 },
        { value: 'Normal', count: 4 },
      ],
    });
    expect(shown(report, 'priorityId')).toEqual(['0', '1', '2']);
    // Iniciais maiúsculas não são confundidas com nome de pessoa num campo de opção.
    expect(shown(report, 'ticketStatusDescription')).toEqual(['Em Andamento', 'Finalizado']);
    expect(shown(report, 'status.description')).toEqual(['Aberto', 'Fechado']);
    expect(shown(report, 'status.id')).toEqual(['0', '1']);
    expect(shown(report, 'type.name')).toEqual(['Corretiva']);
    // Acento no nome do campo; termos que antes caíam como dado pessoal por trecho (`cidade`, `respons`, `cep`).
    expect(shown(report, 'situação')).toEqual(['Aguardando']);
    expect(shown(report, 'state')).toEqual(['Aguardando Cliente', 'Em Atendimento']);
    expect(shown(report, 'fase')).toEqual(['Concluído']);
    expect(shown(report, 'criticidade')).toEqual(['Alta']);
    expect(shown(report, 'firstResponseSla')).toEqual(['Atrasado', 'No prazo']);
    expect(shown(report, 'exceptionKind')).toEqual(['Nenhuma']);
    // Booleano: a contagem de `true` e `false`, em qualquer campo.
    expect(field(report, 'finished')).toMatchObject({ choice: false, values: [], booleans: { true: 6, false: 6 } });
  });

  it.each([
    'priority', 'prioridade', 'priorities', 'importance', 'impacto', 'status', 'statuses', 'situacao', 'situacoes', 'situation',
    'state', 'states', 'estado', 'estados', 'fase', 'phase', 'stage', 'etapa',
    'type', 'tipo', 'kind', 'category', 'categoria', 'level', 'nivel', 'urgency', 'urgencia', 'severity', 'severidade',
    'criticality', 'criticidade', 'gravidade', 'sla',
  ])('termo de opção "%s" mostra os valores, também com sufixo de rótulo', (term) => {
    const report = describeFields(times(3, () => ({ [term]: 'Opção A', [`ticket_${term}_description`]: 'Opção B' })));
    expect(shown(report, term)).toEqual(['Opção A']);
    expect(shown(report, `ticket_${term}_description`)).toEqual(['Opção B']);
  });

  it('booleanos e listas no plural: contagem de true/false e valores de priorities[]', () => {
    const items = times(4, (i) => ({ isPublic: i < 3, slaBreached: false, priorities: ['Alta'], mixed: i ? true : 'texto livre' }));
    const report = describeFields(items);
    expect(field(report, 'isPublic').booleans).toEqual({ true: 3, false: 1 });
    expect(shown(report, 'priorities[]')).toEqual(['Alta']);
    const output = print(items);
    expect(output).toContain('| isPublic | boolean | 4/4 | - | true ×3 · false ×1 |');
    expect(output).toContain('| mixed | boolean, string | 4/4 | - | true ×3 · false ×0 · demais não mostrados |');
    expect(output).not.toContain('texto livre');
  });

  it(`valor raro não aparece: precisa estar em ${MIN_TICKETS_PER_VALUE} chamados distintos`, () => {
    const items = times(30, (i) => ({
      status: i < 20 ? 'Aberto' : i < 29 ? 'Fechado' : 'Aguardando MARIA SOUZA',
      type: i < 29 ? 'Corretiva' : 'Outro: portão da casa 12',
      // Em 2 chamados não basta; em 3, aparece.
      priority: i < 2 ? 'Duas vezes' : i < 5 ? 'Três vezes' : 'Normal',
      // Repetido 3 vezes dentro de um só chamado não conta como 3 chamados.
      statusChanges: i === 0 ? [{ status: 'Texto do chamado 1' }, { status: 'Texto do chamado 1' }, { status: 'Texto do chamado 1' }] : [{ status: 'Aberto' }],
    }));
    const report = describeFields(items);
    expect(field(report, 'status')).toMatchObject({
      values: [
        { value: 'Aberto', count: 20 },
        { value: 'Fechado', count: 9 },
      ],
      hiddenValues: 1,
    });
    expect(field(report, 'type')).toMatchObject({ values: [{ value: 'Corretiva', count: 29 }], hiddenValues: 1 });
    expect(shown(report, 'priority')).toEqual(['Normal', 'Três vezes']);
    expect(field(report, 'statusChanges[].status')).toMatchObject({ values: [{ value: 'Aberto', count: 29 }], hiddenValues: 3 });
    const output = print(items);
    for (const text of ['MARIA SOUZA', 'portão da casa 12', 'Duas vezes', 'Texto do chamado 1']) expect(output, text).not.toContain(text);
    expect(output).toContain('| status | string | 30/30 | - | "Aberto" ×20 · "Fechado" ×9 · +1 oculto(s) |');

    // Competência com um só chamado: nenhum valor aparece.
    expect(describeFields([{ status: 'Aberto', priority: 'Alta' }]).fields.flatMap((f) => f.values)).toEqual([]);
  });

  it('fora dos campos de opção, nenhum valor aparece: nomes de pessoa e texto livre repetidos', () => {
    const items = times(12, (i) => ({
      status: { id: 1, description: 'Aberto', changedBy: i % 2 ? 'Maria Souza' : 'Carlos Lima' },
      statusChangedBy: i % 2 ? 'Maria Souza' : 'Carlos Lima',
      team: { id: 3, name: 'Suporte', leader: 'Ana Paula Souza' },
      teamMember: i % 3 ? 'João Pereira' : 'Bruna Alves',
      priorityUpdatedBy: 'Ricardo Gomes',
      closedBy: i % 2 ? 'MARIA SOUZA' : 'CARLOS LIMA',
      finishedBy: 'maria souza',
      attendedBy: 'Maria',
      resolvedBy: 'Maria S.',
      lastModifiedBy: "Pedro D'Ávila",
      subject: 'Portão travado no bloco C',
      assunto: 'Falar com a síndica Joana',
      motivo: 'Inadimplência do morador',
      local: 'Torre 2, apto 51',
      vehicle: 'ABC1D23',
      lat: -23.5505,
      ramal: '4021',
      tasks: [{ taskID: 501, orientation: 'Chave com o Sr. Carlos' }],
    }));
    const report = describeFields(items);
    const output = print(items);
    for (const text of ['Maria', 'MARIA', 'maria', 'Carlos', 'CARLOS', 'Ana Paula', 'João', 'Bruna', 'Ricardo', 'Pedro', 'Portão', 'Joana', 'Inadimplência', 'Torre', 'ABC1D23', '23.5505', '4021', 'Suporte']) {
      expect(output, text).not.toContain(text);
    }
    for (const path of ['status.changedBy', 'statusChangedBy', 'team.name', 'team.leader', 'teamMember', 'priorityUpdatedBy', 'closedBy', 'subject', 'tasks[].orientation']) {
      expect(field(report, path), path).toMatchObject({ choice: false, values: [], hiddenValues: 0 });
    }
    expect(output).toContain('| closedBy | string | 12/12 | - | não mostrados |');
    // O campo de opção vizinho continua aparecendo.
    expect(shown(report, 'status.description')).toEqual(['Aberto']);
  });

  it('palavra de pessoa no caminho bloqueia, também no plural; no próprio nome, só antes de um termo de tipo', () => {
    const report = describeFields(
      times(6, () => ({
        requester: { status: 'Ativo' },
        userStatus: 'Ativo',
        statusKey: 'ativo',
        endereço: { tipo: 'Residencial' },
        closedBy: { type: 'Técnico' },
        customers: [{ name: 'Joana Lima', status: 'Ativo' }],
        customersInfo: { name: 'Joana Lima' },
        addresses: [{ type: 'Residencial' }],
        customerType: 'Condomínio',
        userType: 'Atendente',
        interactions: [{ authorType: 'Cliente', message: 'Bom dia' }],
      })),
    );
    for (const path of ['requester.status', 'userStatus', 'statusKey', 'endereço.tipo', 'closedBy.type', 'customers[].name', 'customers[].status', 'customersInfo.name', 'addresses[].type']) {
      expect(field(report, path), path).toMatchObject({ choice: false, values: [] });
    }
    // O tipo da pessoa (quem escreveu a interação, o tipo de cliente) é categoria, não dado pessoal.
    expect(shown(report, 'customerType')).toEqual(['Condomínio']);
    expect(shown(report, 'userType')).toEqual(['Atendente']);
    expect(shown(report, 'interactions[].authorType')).toEqual(['Cliente']);
    expect(print(times(6, () => ({ customers: [{ name: 'Joana Lima' }] })))).not.toContain('Joana');
  });

  it('tipo de pessoa: o termo de tipo como palavra do nome, ou como pai de um rótulo genérico', () => {
    const report = describeFields(
      times(3, () => ({
        userPrototype: 'Joana Lima',
        clienteLogotipo: 'Joana Lima',
        userTypeStatus: 'Joana Lima',
        authorTypeId: 'A1',
        userType: { name: 'Atendente' },
        interactions: [{ authorType: { id: 2, description: 'Cliente' } }],
        requester: { userType: { name: 'Joana Lima' }, status: { description: 'Joana Lima' } },
        responsaveis: [{ status: 'Joana Lima' }],
      })),
    );
    for (const path of ['userPrototype', 'clienteLogotipo', 'userTypeStatus', 'requester.userType.name', 'requester.status.description', 'responsaveis[].status']) {
      expect(field(report, path), path).toMatchObject({ choice: false, values: [] });
    }
    expect(shown(report, 'authorTypeId')).toEqual(['A1']);
    expect(shown(report, 'userType.name')).toEqual(['Atendente']);
    expect(shown(report, 'interactions[].authorType.description')).toEqual(['Cliente']);
    expect(shown(report, 'interactions[].authorType.id')).toEqual(['2']);

    // Sob um tipo de pessoa, `value` e `title` podem guardar o dado da pessoa: ficam ocultos.
    const data = describeFields(
      times(3, () => ({ addressType: { value: 'Rua das Flores 12' }, contactTypes: [{ value: 'Joana Lima' }], requesterType: { title: 'Síndica Joana Lima', label: 'Síndica' } })),
    );
    for (const path of ['addressType.value', 'contactTypes[].value', 'requesterType.title']) {
      expect(field(data, path), path).toMatchObject({ choice: false, values: [] });
    }
    expect(shown(data, 'requesterType.label')).toEqual(['Síndica']);
  });

  it('em campo de opção, valor com cara de e-mail, telefone ou documento, ou longo, fica oculto', () => {
    const values = ['portaria@cliente.invalid', '3333-4444', '(11) 3333-4444', '123.456.789-00', 'Aguardando retorno do cliente para agendamento', 'Aberto'];
    const items = times(18, (i) => ({ status: values[i % values.length] }));
    expect(field(describeFields(items), 'status')).toMatchObject({ values: [{ value: 'Aberto', count: 3 }], hiddenValues: 15 });
    for (const value of values.slice(0, 5)) expect(print(items), value).not.toContain(value);
  });

  it('no máximo 20 valores por campo; os outros contam como ocultos', () => {
    const report = describeFields(times(75, (i) => ({ status: `Situação ${String(i % 25).padStart(2, '0')}` })));
    expect(field(report, 'status').values).toHaveLength(20);
    expect(field(report, 'status').hiddenValues).toBe(15);
  });

  it('rótulo genérico só vale quando o pai direto é campo de opção', () => {
    const report = describeFields(
      times(6, () => ({
        priority: { description: 'Alta', history: [{ note: 'Cliente pediu urgência', description: 'Revisado pela equipe' }] },
        statusChanges: [{ status: 'Fechado', description: 'Encerrado pelo atendente' }],
      })),
    );
    expect(shown(report, 'priority.description')).toEqual(['Alta']);
    expect(field(report, 'priority.history[].note')).toMatchObject({ choice: false, values: [] });
    expect(field(report, 'priority.history[].description')).toMatchObject({ choice: false, values: [] });
    expect(field(report, 'statusChanges[].description')).toMatchObject({ choice: false, values: [] });
    expect(shown(report, 'statusChanges[].status')).toEqual(['Fechado']);
  });

  it('campos personalizados: o rótulo aparece, e o valor de um rótulo de opção vira campo à parte', () => {
    const items = times(6, (i) => ({
      customFields: [
        { id: 9, description: 'Prioridade', value: i % 2 ? 'Alta' : 'Baixa' },
        { id: 10, description: 'Nome do síndico', value: 'Joana Fictícia' },
        { id: 11, description: 'Tipo de chamado', value: 'Corretiva' },
        { id: 12, description: 'Tipo de cliente', value: 'Pessoa Física' },
        { id: 13, description: 'Bloco', value: 'A' },
      ],
    }));
    const report = describeFields(items);
    expect(shown(report, 'customFields[].description')).toEqual(['Bloco', 'Nome do síndico', 'Prioridade', 'Tipo de chamado', 'Tipo de cliente']);
    expect(field(report, 'customFields[].value «Prioridade»')).toMatchObject({
      present: 6,
      total: 6,
      values: [
        { value: 'Alta', count: 3 },
        { value: 'Baixa', count: 3 },
      ],
    });
    expect(shown(report, 'customFields[].value «Tipo de chamado»')).toEqual(['Corretiva']);
    // Rótulo sem termo de opção, ou com palavra de pessoa: o valor fica só na estrutura.
    expect(report.fields.map((f) => f.path)).not.toContain('customFields[].value «Bloco»');
    expect(report.fields.map((f) => f.path)).not.toContain('customFields[].value «Nome do síndico»');
    expect(report.fields.map((f) => f.path)).not.toContain('customFields[].value «Tipo de cliente»');
    expect(field(report, 'customFields[].value')).toMatchObject({ choice: false, values: [] });
    const output = print(items);
    expect(output).not.toContain('Joana');
    expect(output).not.toContain('Pessoa Física');
  });

  it('campo personalizado: lista com "custom" no meio de outra palavra ou sob pessoa não conta', () => {
    const items = times(6, (i) => ({
      customers: [{ id: 1, name: i % 2 ? 'Joana Lima' : 'Carlos Souza', description: 'Síndica do bloco B' }],
      customer: { customFields: [{ description: 'Categoria', value: i % 2 ? 'Condomínio Solar' : 'Edifício Aurora' }] },
      requester: { customFields: [{ description: 'Tipo de unidade', value: 'Apto 51 Bloco B' }] },
    }));
    const report = describeFields(items);
    for (const path of ['customers[].name', 'customers[].description', 'customer.customFields[].description', 'requester.customFields[].description']) {
      expect(field(report, path), path).toMatchObject({ choice: false, values: [] });
    }
    expect(report.fields.map((f) => f.path).filter((p) => p.includes('«'))).toEqual([]);
    const output = print(items);
    for (const text of ['Joana', 'Carlos', 'Síndica', 'Solar', 'Aurora', 'Apto 51']) expect(output, text).not.toContain(text);

    // "custom" dentro de outra palavra não é lista de campos personalizados.
    const other = describeFields(times(3, () => ({ customizations: [{ name: 'Joana Lima', value: 'Prioridade' }] })));
    expect(field(other, 'customizations[].name')).toMatchObject({ choice: false, values: [] });
  });

  it('campo personalizado: rótulo em menos de 3 chamados não aparece, nem os campos de dentro da resposta; com duas chaves de rótulo, nenhuma mostra valores', () => {
    const items = times(6, (i) => ({
      customFields: [
        { id: 9, description: 'Prioridade', value: 'Alta' },
        ...(i === 0
          ? [
              { description: 'Status: falar com Joana no 51', value: { id: 1, name: 'Sim' } },
              { name: 'Tipo de defeito do Sr. Carlos', value: ['Troca', 'Ajuste'] },
            ]
          : []),
        { id: 10, name: 'Nome do síndico', description: 'Joana Fictícia', value: 15 },
        { id: 11, label: 'Tipo de local', title: 'Sr. Carlos Lima', value: 'Portaria' },
      ],
    }));
    const report = describeFields(items);
    const paths = report.fields.map((f) => f.path);
    expect(paths.filter((p) => p.includes('«'))).toEqual(['customFields[].value «Prioridade»', 'customFields[].value «Tipo de local»']);
    expect(shown(report, 'customFields[].value «Tipo de local»')).toEqual(['Portaria']);
    // `description` guarda a resposta quando `name` é o rótulo; `title`, quando `label` é.
    expect(field(report, 'customFields[].description')).toMatchObject({ choice: false, values: [] });
    expect(field(report, 'customFields[].title')).toMatchObject({ choice: false, values: [] });
    // Com duas chaves de rótulo no item, nenhuma mostra valores; o campo à parte usa a primeira.
    expect(field(report, 'customFields[].name')).toMatchObject({ choice: false, values: [] });
    expect(field(report, 'customFields[].label')).toMatchObject({ choice: false, values: [] });
    const output = print(items);
    for (const text of ['Joana', 'Carlos', 'falar com']) expect(output, text).not.toContain(text);
  });

  it('campo personalizado: rótulo com cara de dado pessoal ou longo não vira campo à parte', () => {
    const labels = ['Prioridade contato@cliente.invalid', 'Prioridade 11988887777', 'Tipo de atendimento com descrição bem longa'];
    const report = describeFields(times(4, () => ({ customFields: labels.map((description) => ({ description, value: 'Alta' })) })));
    expect(report.fields.map((f) => f.path).filter((p) => p.includes('«'))).toEqual([]);
  });

  it('campo personalizado em outro formato: chaves que terminam em descrição e valor', () => {
    const report = describeFields(times(4, (i) => ({ customFields: [{ customFieldId: 9, customFieldDescription: 'Prioridade', customFieldValue: i % 2 ? 'Alta' : 'Baixa' }] })));
    expect(shown(report, 'customFields[].customFieldDescription')).toEqual(['Prioridade']);
    expect(field(report, 'customFields[].customFieldValue «Prioridade»').values).toEqual([]);
    expect(field(report, 'customFields[].customFieldValue «Prioridade»').hiddenValues).toBe(4);
  });

  it('campo personalizado: chave de rótulo pelo nome exato ou com custom/field antes, com texto, e nunca <chave>', () => {
    const items = times(6, (i) => ({
      customFields: [
        { id: 1, value: 'Alta', description: 'Joana Fictícia', name: 'Prioridade' },
        { id: 2, name: 'campo_12', description: 'Tipo de chamado', value: i % 2 ? 'Corretiva' : 'Preventiva' },
        { fileName: 'contrato-joana.pdf', value: 'Prioridade' },
        { fullName: 'Joana Lima', value: 'Prioridade' },
        { 'Nome?': 'Joana Lima', value: 'Categoria' },
        { description: 42, name: 'Urgência', value: i % 2 ? 'Alta' : 'Baixa' },
        { description: 'Prioridade [SLA]', defaultValue: 'Normal', value: i % 2 ? 'Alta' : 'Baixa' },
      ],
    }));
    const report = describeFields(items);
    expect(report.fields.map((f) => f.path).filter((p) => p.includes('«'))).toEqual([
      'customFields[].value «Prioridade SLA»',
      'customFields[].value «Prioridade»',
      'customFields[].value «Tipo de chamado»',
      'customFields[].value «Urgência»',
    ]);
    // Com duas chaves de rótulo, o campo à parte usa a primeira cujo texto tem termo de opção.
    expect(shown(report, 'customFields[].value «Prioridade»')).toEqual(['Alta']);
    expect(shown(report, 'customFields[].value «Tipo de chamado»')).toEqual(['Corretiva', 'Preventiva']);
    expect(shown(report, 'customFields[].value «Urgência»')).toEqual(['Alta', 'Baixa']);
    expect(shown(report, 'customFields[].value «Prioridade SLA»')).toEqual(['Alta', 'Baixa']);
    for (const path of ['customFields[].fileName', 'customFields[].fullName', 'customFields[].<chave>', 'customFields[].description', 'customFields[].name']) {
      expect(field(report, path), path).toMatchObject({ choice: false, values: [] });
    }
    const output = print(items);
    for (const text of ['Joana', 'contrato', 'Normal', 'campo_12']) expect(output, text).not.toContain(text);
  });

  it('campo personalizado: rótulo conta por chamado, só em lista, e não sob palavra de pessoa', () => {
    const repeated = describeFields(times(2, () => ({ customFields: times(3, () => ({ description: 'Prioridade', value: 'Alta' })) })));
    expect(repeated.fields.map((f) => f.path).filter((p) => p.includes('«'))).toEqual([]);
    const object = describeFields(times(3, () => ({ customFields: { description: 'Prioridade', value: 'Alta' } })));
    expect(object.fields.map((f) => f.path).filter((p) => p.includes('«'))).toEqual([]);
    expect(field(object, 'customFields.description')).toMatchObject({ choice: false, values: [] });
    const people = times(3, () => ({
      customRecipients: [{ name: 'Joana Lima', value: 'Prioridade' }],
      customApprovers: [{ name: 'Carlos Souza' }],
      destinatariosPersonalizados: [{ nome: 'Ana Dias' }],
    }));
    const output = print(people);
    for (const text of ['Joana', 'Carlos', 'Ana Dias']) expect(output, text).not.toContain(text);
  });

  it('chaves que não parecem nome de campo viram <chave>, com o total pelas ocorrências', () => {
    const items = times(4, () => ({ answers: { 'Maria Souza': 'Sim', 'joana@cliente.invalid': 'Não', 'Qual o telefone? (11) 98888-7777': 'x', '12345': 1, ok: true } }));
    const report = describeFields(items);
    expect(report.fields.map((f) => f.path)).toEqual(['answers', 'answers.<chave>', 'answers.ok']);
    expect(field(report, 'answers.<chave>')).toMatchObject({ present: 16, total: 16 });
    expect(field(report, 'answers.ok')).toMatchObject({ present: 4, total: 4 });
    const output = print(items);
    for (const text of ['Maria', 'joana', '98888', '12345']) expect(output, text).not.toContain(text);
  });

  it('no máximo 400 campos listados; o resto é contado', () => {
    // 15 grupos de 30 campos (sem passar do limite de chaves por objeto): 15 + 450 campos.
    const item = Object.fromEntries(times(15, (g) => [`grupo${g}`, Object.fromEntries(times(30, (i) => [`campo${i}`, 1]))]));
    const report = describeFields([item]);
    expect(report.fields).toHaveLength(400);
    expect(report.omittedFields).toBe(65);
    expect(print([item])).toContain('+65 campo(s) além do limite de 400 linhas, não listados.');
    // O corte tira primeiro os campos mais fundos: um campo do chamado que só aparece no último não cai.
    const closed = describeFields([item, { closeDate: '2026-11-30T10:00:00' }]);
    expect(closed.fields.map((f) => f.path)).toContain('closeDate');
    expect(closed.omittedFields).toBe(66);
    // Além dos 2.000 campos guardados no percurso, os outros também entram na conta: 70 grupos de 30 = 2.170 campos.
    const huge = Object.fromEntries(times(70, (g) => [`grupo${g}`, Object.fromEntries(times(30, (i) => [`campo${i}`, 1]))]));
    expect(describeFields([huge]).omittedFields).toBe(1770);
  });

  it('objeto interno com chaves que variam entre os itens é mapa por dado: todas as chaves viram <chave>', () => {
    // 12 logins por chamado, diferentes em cada um: 36 chaves na amostra, mais de 30 e do dobro do maior objeto.
    const items = times(3, (t) => ({
      readBy: Object.fromEntries(times(12, (i) => [`login${t}x${i}`, { at: '2026-11-03', status: 'Lido' }])),
      answers: { Maria: 'Sim', jsilva: 'Não' },
      status: 'Aberto',
    }));
    const report = describeFields(items);
    expect(report.fields.filter((f) => f.path.startsWith('readBy.')).map((f) => f.path)).toEqual(['readBy.<chave>', 'readBy.<chave>.at', 'readBy.<chave>.status']);
    expect(field(report, 'readBy.<chave>')).toMatchObject({ present: 36, total: 36 });
    expect(field(report, 'readBy.<chave>.at')).toMatchObject({ present: 36, total: 36, dates: 36 });
    expect(field(report, 'readBy.<chave>.status')).toMatchObject({ present: 36, total: 36, choice: false, values: [] });
    expect(print(items)).not.toContain('login0x0');
    // Campo interno de uma chave só do mapa (a mesma nos 3 chamados), sem palavra de pessoa no caminho: também sem valores.
    const single = describeFields(times(3, (t) => ({ marks: { fixo: { status: 'Lido' }, ...Object.fromEntries(times(12, (i) => [`k${t}x${i}`, true])) } })));
    expect(field(single, 'marks.<chave>.status')).toMatchObject({ present: 3, total: 3, choice: false, values: [] });
    // Objeto pequeno: as chaves de uma palavra continuam aparecendo (limite registrado na especificação).
    expect(report.fields.map((f) => f.path)).toContain('answers.Maria');
    expect(shown(report, 'status')).toEqual(['Aberto']);
  });

  it('mapa por dado: mais de 30 chaves diferentes e mais do dobro do maior objeto, ou mais de 100', () => {
    // Um chamado por tamanho, cada um com chaves próprias.
    const keysOf = (...sizes: number[]) =>
      describeFields(sizes.map((size, t) => ({ m: Object.fromEntries(times(size, (i) => [`k${t}x${i}`, 1])) })))
        .fields.map((f) => f.path)
        .filter((p) => p.startsWith('m.'));
    expect(keysOf(10, 10, 10)).toHaveLength(30); // 30 chaves: não é mapa
    expect(keysOf(11, 10, 10)).toEqual(['m.<chave>']); // 31 chaves, mais do dobro de 11
    expect(keysOf(16, 16)).toHaveLength(32); // 32 chaves, o dobro do maior objeto: não é mapa
    expect(keysOf(100)).toHaveLength(100); // 100 chaves num objeto só: não é mapa
    expect(keysOf(101)).toEqual(['m.<chave>']); // mais de 100 chaves, mesmo num objeto só
  });

  it('mapa por dado: um item grande não desliga a detecção, que compara com a média de chaves por objeto', () => {
    // Um chamado com 18 leitores e 17 com um leitor diferente cada: 35 chaves, média de 2 por objeto.
    const items = times(18, (t) => ({ marks: t === 0 ? Object.fromEntries(times(18, (i) => [`nome${i}`, true])) : { [`outro${t}`]: true } }));
    expect(describeFields(items).fields.map((f) => f.path).filter((p) => p.startsWith('marks.'))).toEqual(['marks.<chave>']);
  });

  it('o chamado nunca é mapa: campos opcionais que variam entre os chamados aparecem com o próprio nome', () => {
    // 6 campos diferentes em cada chamado: 38 chaves na raiz, mais do dobro do maior chamado (8).
    const items = times(6, (t) => ({ priority: t % 2 ? 'Alta' : 'Normal', status: 'Aberto', ...Object.fromEntries(times(6, (i) => [`opcional${t}x${i}`, 1])) }));
    const report = describeFields(items);
    expect(report.fields.map((f) => f.path)).not.toContain('<chave>');
    expect(shown(report, 'priority')).toEqual(['Alta', 'Normal']);
    expect(field(report, 'opcional0x0')).toMatchObject({ present: 1, total: 6 });
  });

  it('objeto interno de campos fixos não é mapa, mesmo com mais de 30 campos (a tarefa do Auvo)', () => {
    const task = (t: number) => ({
      ...Object.fromEntries(times(43, (i) => [`campo${i}`, 1])),
      taskStatus: t % 2 ? 'Finalizada' : 'Aberta',
      checkInDate: '2026-11-03T08:00:00',
      ...(t === 0 ? { extra: 1 } : {}),
    });
    const report = describeFields(times(6, (t) => ({ tasks: [task(t)] })));
    expect(report.fields.map((f) => f.path)).not.toContain('tasks[].<chave>');
    expect(shown(report, 'tasks[].taskStatus')).toEqual(['Aberta', 'Finalizada']);
    expect(field(report, 'tasks[].checkInDate')).toMatchObject({ present: 6, total: 6, dates: 6 });
  });

  it('mapa por dado: as chaves além de 100 já entram ocultas, sem tirar outros campos da lista', () => {
    // 2.500 chaves passariam do limite de campos guardados no percurso (2.000) e tirariam `status` da tabela.
    const item = { readBy: Object.fromEntries(times(2500, (i) => [`login${i}`, true])), status: 'Aberto' };
    const report = describeFields([item, item, item]);
    expect(report.omittedFields).toBe(0);
    expect(report.fields.map((f) => f.path)).toEqual(['readBy', 'readBy.<chave>', 'status']);
    expect(shown(report, 'status')).toEqual(['Aberto']);
  });

  it('o limite de 400 linhas vale depois de juntar as chaves dos mapas', () => {
    // Antes da junção, 5 mapas de 150 chaves seriam 515 campos.
    const item = { ...Object.fromEntries(times(5, (g) => [`mapa${g}`, Object.fromEntries(times(150, (i) => [`k${i}`, 1]))])), status: 'Aberto' };
    const report = describeFields([item, item, item]);
    expect(report.omittedFields).toBe(0);
    expect(report.fields.map((f) => f.path)).toEqual([...times(5, (g) => [`mapa${g}`, `mapa${g}.<chave>`]).flat(), 'status']);
  });

  it('chave com 8 dígitos ou mais vira <chave>, mesmo começando por letra', () => {
    const report = describeFields(times(3, () => ({ map: { a1234567890: 1, b11988887777: 2, ok: 3 } })));
    expect(report.fields.map((f) => f.path)).toEqual(['map', 'map.<chave>', 'map.ok']);
  });

  it('tabela pronta para colar, com `|` escapado e o aviso no cabeçalho', () => {
    const lines = formatFieldReport(describeFields(times(3, () => ({ status: 'A|B', tasks: [] }))), { period: '2026-11', count: 3, maxPages: 1 });
    expect(lines[0]).toBe('Chamados do Auvo · competência 2026-11 · 3 lido(s), até 1 página(s)');
    expect(lines[2]).toBe(
      'Confira cada valor e cada nome de campo antes de compartilhar: um texto digitado num campo de opção aparece se estiver repetido, em especial nas descrições de situação e de tipo de pessoa, e um nome ou login usado como chave num objeto pequeno aparece como campo.',
    );
    expect(lines).toContain('| status | string | 3/3 | - | "A\\|B" ×3 |');
    expect(lines).toContain('| tasks | array | 0/3 | - | - |');
    const broken = formatFieldReport(describeFields(times(3, () => ({ status: 'Aberto\n| injetado |' }))), { period: '2026-11', count: 3, maxPages: 1 });
    expect(broken).toContain('| status | string | 3/3 | - | "Aberto \\| injetado \\|" ×3 |');
  });
});
