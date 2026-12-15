import { describe, expect, it } from 'vitest';
import { describeFields, formatFieldReport, type FieldSummary } from './auvo.fields.js';

const field = (fields: FieldSummary[], path: string) => {
  const found = fields.find((f) => f.path === path);
  if (!found) throw new Error(`campo ${path} ausente`);
  return found;
};

/** Chamados fictícios no formato cru, com dados que nunca podem aparecer na saída. */
const PRIVATE = [
  'Portão da garagem travado',
  'Câmera 3 sem imagem desde ontem',
  'Atendente Fictícia',
  'Pessoa Solicitante',
  'solicitante@cliente.invalid',
  '(00) 90000-0000',
  '123.456.789-00',
  'Rua Exemplo, 100',
  'Observação livre do chamado',
];

const tickets = [
  {
    id: 1,
    title: PRIVATE[0],
    priority: 'Alta',
    status: 'Aberto',
    creationDate: '2026-11-03T08:00:00',
    closeDate: null,
    responsableUserName: PRIVATE[2],
    requester: { name: PRIVATE[3], email: PRIVATE[4], phone: PRIVATE[5] },
    document: PRIVATE[6],
    extra: PRIVATE[8],
    tasks: [{ taskID: 501, checkInDate: '2026-11-03T09:10:00' }],
    tags: ['portao', 'urgente'],
  },
  {
    id: 2,
    title: PRIVATE[1],
    priority: 'Média',
    status: 'Fechado',
    creationDate: '2026-11-04T10:00:00',
    closeDate: '05/11/2026 16:00',
    responsableUserName: PRIVATE[2],
    requester: { name: PRIVATE[3], email: PRIVATE[4], phone: PRIVATE[5] },
    document: PRIVATE[6],
    extra: 'Outra observação',
    tasks: [{ taskID: 502 }, { taskID: 503, checkInDate: '' }],
    tags: ['camera'],
  },
  {
    id: 3,
    title: 'Interfone mudo',
    priority: 'Média',
    status: 'Aberto',
    creationDate: '2026-11-05T11:00:00Z',
    responsableUserName: 'Outra Atendente',
    address: PRIVATE[7],
    document: PRIVATE[6],
    extra: 'Terceira observação',
    tasks: [],
  },
  {
    id: 4,
    title: 'Cerca sem energia',
    priority: 'Alta',
    status: 'Fechado',
    creationDate: '2026-11-06T12:00:00',
    closeDate: '2026-11-07T09:00:00',
    responsableUserName: 'Outra Atendente',
    document: PRIVATE[6],
    extra: 'Quarta observação',
  },
];

describe('auvo.fields: estrutura dos chamados sem os dados (D3)', () => {
  const fields = describeFields(tickets);
  const output = formatFieldReport(fields, { period: '2026-11', count: tickets.length, maxPages: 3 }).join('\n');

  it('nunca imprime texto livre, nome, e-mail, telefone, documento ou endereço', () => {
    for (const value of PRIVATE) expect(output, value).not.toContain(value);
    expect(field(fields, 'title')).toMatchObject({ values: null, hiddenReason: 'o nome indica texto livre' });
    // Qualquer parte do caminho conta: `requester.*` inteiro é dado pessoal.
    expect(field(fields, 'requester.email')).toMatchObject({ values: null, hiddenReason: 'o nome indica dado pessoal' });
    expect(field(fields, 'requester.name')).toMatchObject({ values: null, hiddenReason: 'o nome indica dado pessoal' });
    expect(field(fields, 'responsableUserName')).toMatchObject({ values: null, hiddenReason: 'o nome indica dado pessoal' });
    // O nome do campo não denuncia, mas o valor tem cara de documento.
    expect(field(fields, 'document')).toMatchObject({ values: null });
    // Nome neutro e texto que não se repete: muitos valores diferentes.
    expect(field(fields, 'extra')).toMatchObject({ values: null, hiddenReason: 'muitos valores diferentes' });
    // Identificadores e valores genéricos (campos personalizados) ficam ocultos mesmo se repetidos.
    expect(field(fields, 'id')).toMatchObject({ values: null, hiddenReason: 'identificador' });
    expect(field(fields, 'tasks[].taskID')).toMatchObject({ values: null, hiddenReason: 'identificador' });
    const custom = describeFields([{ customFields: [{ value: 'Síndica Fictícia' }] }, { customFields: [{ value: 'Síndica Fictícia' }] }]);
    expect(field(custom, 'customFields[].value')).toMatchObject({ present: 2, values: null, hiddenReason: 'o nome indica texto livre' });
  });

  it('nome de pessoa repetido: oculto pelo nome do campo ou pela cara do valor', () => {
    const people = describeFields(
      Array.from({ length: 6 }, (_, i) => ({
        owner: i % 2 ? 'Pessoa Fictícia' : 'Outra Pessoa',
        customerName: 'Condomínio Fictício',
        createdBy: 'Atendente Teste',
        // Nome neutro: só a cara do valor denuncia.
        atendimento: i % 2 ? 'Carlos da Silva' : 'Ana Souza',
      })),
    );
    for (const path of ['owner', 'customerName', 'createdBy']) expect(field(people, path), path).toMatchObject({ values: null, hiddenReason: 'o nome indica dado pessoal' });
    expect(field(people, 'atendimento')).toMatchObject({ values: null, hiddenReason: 'valores com cara de dado pessoal' });
    const output = formatFieldReport(people, { period: '2026-11', count: 6, maxPages: 1 }).join('\n');
    for (const name of ['Pessoa Fictícia', 'Outra Pessoa', 'Condomínio', 'Atendente Teste', 'Carlos', 'Ana Souza']) expect(output, name).not.toContain(name);
  });

  it('campo de nome neutro: e-mail, telefone, documento e texto longo ficam ocultos pela cara do valor', () => {
    const repeated = (value: string) => describeFields([{ extra: value }, { extra: value }, { extra: value }]);
    for (const value of ['portaria@cliente.invalid', '(00) 90000-0000', '123.456.789-00', '00000000000']) {
      expect(repeated(value)[0], value).toMatchObject({ values: null, hiddenReason: 'valores com cara de dado pessoal' });
    }
    expect(repeated('Texto repetido com mais de quarenta caracteres no total')[0]).toMatchObject({ values: null, hiddenReason: 'valores longos' });
    // Curto e repetido, sem cara de dado pessoal: aparece.
    expect(repeated('Portaria')[0]?.values).toEqual([{ value: 'Portaria', count: 3 }]);
  });

  it('lista de opções: descrição, nome e id da prioridade ou da situação aparecem', () => {
    const choices = describeFields(
      Array.from({ length: 6 }, (_, i) => ({
        priority: { id: i % 3, description: ['Baixa', 'Normal', 'Emergencial'][i % 3] },
        priorityId: i % 3,
        ticketStatusDescription: i < 4 ? 'Em Andamento' : 'Finalizado',
        type: { name: 'Corretiva' },
      })),
    );
    expect(field(choices, 'priority.description').values).toEqual([
      { value: 'Baixa', count: 2 },
      { value: 'Emergencial', count: 2 },
      { value: 'Normal', count: 2 },
    ]);
    expect(field(choices, 'priority.id').values?.map((v) => v.value)).toEqual(['0', '1', '2']);
    expect(field(choices, 'priorityId').values).toHaveLength(3);
    // Título com iniciais maiúsculas não é confundido com nome próprio numa lista de opções.
    expect(field(choices, 'ticketStatusDescription').values).toEqual([
      { value: 'Em Andamento', count: 4 },
      { value: 'Finalizado', count: 2 },
    ]);
    expect(field(choices, 'type.name').values).toEqual([{ value: 'Corretiva', count: 6 }]);
  });

  it('mostra os valores de campos que são lista curta de opções', () => {
    expect(field(fields, 'priority')).toMatchObject({
      present: 4,
      total: 4,
      values: [
        { value: 'Alta', count: 2 },
        { value: 'Média', count: 2 },
      ],
    });
    expect(field(fields, 'status').values).toEqual([
      { value: 'Aberto', count: 2 },
      { value: 'Fechado', count: 2 },
    ]);
    expect(output).toContain('| priority | string | 4/4 | - | "Alta" ×2 · "Média" ×2 |');
  });

  it('datas: conta e mostra só o formato, nunca o valor', () => {
    expect(field(fields, 'creationDate')).toMatchObject({
      present: 4,
      dates: 4,
      values: null,
      hiddenReason: 'datas',
      dateFormats: [
        { format: '9999-99-99T99:99:99', count: 3 },
        { format: '9999-99-99T99:99:99Z', count: 1 },
      ],
    });
    // Nulo e ausente não contam como preenchido; os dois formatos aparecem.
    expect(field(fields, 'closeDate')).toMatchObject({ types: ['null', 'string'], present: 2, total: 4, dates: 2 });
    expect(field(fields, 'closeDate').dateFormats.map((d) => d.format).sort()).toEqual(['99/99/9999 99:99', '9999-99-99T99:99:99']);
    expect(output).not.toContain('2026-11-03');
  });

  it('listas e objetos: campos dos elementos e dos objetos internos, com o total certo', () => {
    // 3 elementos em `tasks`: o check-in falta em um e está vazio em outro.
    expect(field(fields, 'tasks[].taskID')).toMatchObject({ present: 3, total: 3 });
    expect(field(fields, 'tasks[].checkInDate')).toMatchObject({ present: 1, total: 3, dates: 1 });
    // Lista vazia não conta como preenchida.
    expect(field(fields, 'tasks')).toMatchObject({ types: ['array'], present: 2, total: 4 });
    expect(field(fields, 'requester.name')).toMatchObject({ present: 2, total: 2, values: null });
    expect(field(fields, 'tags[]')).toMatchObject({ present: 3, total: 3, values: null, hiddenReason: 'muitos valores diferentes' });
    // Campo que só alguns chamados têm.
    expect(field(fields, 'address')).toMatchObject({ present: 1, total: 4 });
  });

  it('tabela pronta para colar, com `|` escapado', () => {
    const lines = formatFieldReport(describeFields([{ status: 'A|B' }, { status: 'A|B' }]), { period: '2026-11', count: 2, maxPages: 1 });
    expect(lines[0]).toBe('Chamados do Auvo · competência 2026-11 · 2 lido(s), até 1 página(s)');
    expect(lines).toContain('| status | string | 2/2 | - | "A\\|B" ×2 |');
  });
});
