import { describe, expect, it } from 'vitest';
import { CSV_MAX_ROWS, CsvError, customersCsvModel, decodeCsv, parseCustomersCsv } from './csv.ts';

const BOM = String.fromCharCode(0xfeff);

describe('parseCustomersCsv', () => {
  it('lê `;` com BOM e aspas: coluna auvo_id = origem Auvo; vazio não vai; "nao" = inativo', () => {
    const csv = `${BOM}auvo_id;nome;cnpj;cidade;ativo\r\n123;"Condomínio; Teste";;Olinda;sim\r\n456;"Outro ""B""";00.000.000/0001-00;;nao`;
    expect(parseCustomersCsv(csv)).toEqual({
      source: 'auvo',
      customers: [
        { sourceId: '123', name: 'Condomínio; Teste', active: true, city: 'Olinda' },
        { sourceId: '456', name: 'Outro "B"', active: false, document: '00.000.000/0001-00' },
      ],
      lines: [2, 3],
    });
  });

  it('lê `,`; sem coluna do Auvo, a origem é csv; cabeçalho por apelido, sem acento nem caixa', () => {
    const parsed = parseCustomersCsv('Código,Razão Social,CPF/CNPJ,Responsável,Telefone,E-mail,Endereço,Ativo\nA-1,Cliente A,1,Pessoa,(81) 0000-0000,a@exemplo.invalid,Rua Um,false');
    expect(parsed.source).toBe('csv');
    expect(parsed.customers).toEqual([
      {
        sourceId: 'A-1',
        name: 'Cliente A',
        document: '1',
        contact: 'Pessoa',
        phone: '(81) 0000-0000',
        email: 'a@exemplo.invalid',
        address: 'Rua Um',
        active: false,
      },
    ]);
  });

  it('com id e auvo_id no mesmo cabeçalho, o ID vem do auvo_id, seja qual for a ordem das colunas', () => {
    expect(parseCustomersCsv('id;auvo_id;nome\n1;A-9;Cliente').customers).toEqual([{ sourceId: 'A-9', name: 'Cliente', active: true }]);
    expect(parseCustomersCsv('auvo_id;id;nome\nA-9;1;Cliente').customers[0]?.sourceId).toBe('A-9');
  });

  it('id_auvo também marca a origem Auvo; sem coluna ativo, o cliente entra ativo', () => {
    expect(parseCustomersCsv('id_auvo;nome\n9;Nove')).toEqual({ source: 'auvo', customers: [{ sourceId: '9', name: 'Nove', active: true }], lines: [2] });
  });

  it('linhas em branco saem, e o número da linha continua o do arquivo (também com quebra dentro de aspas)', () => {
    const parsed = parseCustomersCsv('id;nome\n\n1;"Nome em\nduas linhas"\n;\n2;Dois\n');
    expect(parsed.customers.map((c) => c.name)).toEqual(['Nome em\nduas linhas', 'Dois']);
    expect(parsed.lines).toEqual([3, 6]);
  });

  it.each([
    ['id;nome\n1;"teste', 'Há aspas sem fechamento no CSV.'],
    ['id;nome\n', 'O CSV precisa de cabeçalho e pelo menos um cliente.'],
    ['', 'O CSV precisa de cabeçalho e pelo menos um cliente.'],
    ['nome\nTeste', 'Inclua as colunas id (ou auvo_id) e nome.'],
    ['id;cidade\n1;Olinda', 'Inclua as colunas id (ou auvo_id) e nome.'],
    ['id;nome\n1;A\n\n2;', 'Linha 4: ID e nome são obrigatórios.'],
    ['id;nome\n1;A\n1;B\n2;C\n2;D', 'O arquivo contém IDs repetidos (1, 2). Corrija antes de importar.'],
  ])('recusa %j: %s', (csv, message) => {
    expect(() => parseCustomersCsv(csv)).toThrow(new CsvError(message));
  });

  it(`até ${CSV_MAX_ROWS} clientes por arquivo`, () => {
    const rows = (n: number) => ['id;nome', ...Array.from({ length: n }, (_, i) => `${i};Cliente ${i}`)].join('\n');
    expect(parseCustomersCsv(rows(CSV_MAX_ROWS)).customers).toHaveLength(CSV_MAX_ROWS);
    expect(() => parseCustomersCsv(rows(CSV_MAX_ROWS + 1))).toThrow('Importe até 1000 clientes por arquivo.');
  });

  it('IDs repetidos: mostra até 5', () => {
    const csv = ['id;nome', ...['1', '2', '3', '4', '5', '6'].flatMap((id) => [`${id};A`, `${id};B`])].join('\n');
    expect(() => parseCustomersCsv(csv)).toThrow('O arquivo contém IDs repetidos (1, 2, 3, 4, 5…). Corrija antes de importar.');
  });
});

describe('decodeCsv', () => {
  it('UTF-8 (com ou sem BOM) fica como está; bytes que não são UTF-8 são lidos como Windows-1252', () => {
    expect(decodeCsv(new TextEncoder().encode('Código;Razão'))).toBe('Código;Razão');
    const withBom = decodeCsv(Uint8Array.of(0xef, 0xbb, 0xbf, ...new TextEncoder().encode('id;nome')));
    expect(parseCustomersCsv(withBom + '\n1;A').customers).toEqual([{ sourceId: '1', name: 'A', active: true }]);
    const latin1 = Uint8Array.from('Código;Razão', (char) => char.charCodeAt(0));
    expect(decodeCsv(latin1)).toBe('Código;Razão');
    // 0x80 é o euro no Windows-1252 (no ISO-8859-1 seria um caractere de controle).
    expect(decodeCsv(Uint8Array.of(0x80))).toBe('€');
  });
});

describe('customersCsvModel', () => {
  it('BOM, `;`, CRLF e uma linha fictícia; o próprio modelo é aceito pela importação', () => {
    const model = customersCsvModel();
    expect(model.startsWith(BOM)).toBe(true);
    expect(model.split('\r\n')[0]).toBe(`${BOM}"auvo_id";"nome";"cnpj";"cidade";"contato";"email";"telefone";"ativo"`);
    expect(parseCustomersCsv(model)).toEqual({
      source: 'auvo',
      customers: [
        { sourceId: 'EXEMPLO-001', name: 'CLIENTE FICTÍCIO', active: true, city: 'Olinda', contact: 'Contato fictício', email: 'exemplo@exemplo.invalid' },
      ],
      lines: [2],
    });
  });
});
