/**
 * Export sintético do D1 da versão Sites para os testes da migração (B10). Dados fictícios (`*.invalid`,
 * nomes genéricos); a credencial do Auvo é inventada e selada com a chave de teste.
 */
import { seal } from '../../src/infra/crypto/vault.js';
import { LEGACY_COLUMNS, type LegacyTable } from '../../src/cli/d1/d1-legacy.js';

export const LEGACY_OWNER = 'chatgpt-sub-0001';
export const MEMBER_SUBJECT = 'chatgpt-sub-0002';
export const RUN_ID = '0f6d3c5e-2a4b-4c8d-9e1f-a2b3c4d5e6f7';
export const FILE_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
export const AUDIT_ID = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
export const RUN_UUID = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f';
export const SECRET = { apiKey: 'chave-ficticia', apiToken: 'token-ficticio' };

/** Seleção ativa com id fora do padrão: é renomeada. */
export const ACTIVE_OUT_OF_PATTERN = 'Seleção Técnico / Olinda';
export const RENAMED_ID = 'Selecao-Tecnico-Olinda';
/** Seleção encerrada com id fora do padrão: mantém o id. */
export const CLOSED_OUT_OF_PATTERN = 'Seleção Antiga 2025';
/** Seleção ativa já no padrão: não muda. */
export const ACTIVE_IN_PATTERN = 'selecao-2026-10';

const AT = '2026-11-20T15:00:00.000Z';
export const SELECTION_CREATED_AT = '2026-10-01T13:00:00.000Z';
const matrix = {
  home: 'view',
  customers: 'edit',
  records: 'view',
  reports: 'view',
  articles: 'view',
  integrations: 'none',
  admin: 'none',
  processes: 'view',
  peopleProcesses: 'edit', // RN-06: cai para o nível de Processos (view)
  recruitment: 'edit',
};

type Row = Record<string, unknown>;
export type Fixture = Partial<Record<LegacyTable | 'd1_migrations', Row[]>>;

const json = (v: unknown) => JSON.stringify(v);

function candidate(selection: string, externalId: string): Row {
  return {
    owner_id: LEGACY_OWNER,
    kind: 'candidate',
    id: `${selection}:${externalId}`,
    payload: json({
      selection,
      name: `Candidato fictício ${externalId}`,
      email: `${externalId.replace(/@.*/, '')}@exemplo.invalid`,
      location: 'Bairro Fictício',
      summary: 'Resumo fictício.\nSegunda linha.',
      stability: 1,
      operations: 2,
      education: null,
      sources: [{ url: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(externalId)}`, subject: 'Currículo', received: '2026-10-03', files: ['cv.pdf'], thread: 'x' }],
      text: '',
      preference: '',
      reviewStatus: 'A revisar',
      notes: '',
      distance: { Olinda: 5.2, Paiva: null },
      distanceEvidence: { Olinda: 'Rota fictícia', Paiva: '' },
      history: [{ at: AT, actor: 'Robô', action: 'Importado' }],
    }),
    revision: 1,
    updated_at: AT,
  };
}

/**
 * @param invalid inclui um registro inválido em cada tabela que tem regra de recusa
 */
export async function buildFixture(vaultKey: string, opts: { invalid?: boolean } = {}): Promise<Fixture> {
  const invalid = opts.invalid ?? true;
  const tasks: Row[] = Array.from({ length: 23 }, (_, i) => {
    const id = 5001 + i;
    const customer = i % 2 === 0 ? 'auvo:100' : 'auvo:101';
    return {
      owner_id: LEGACY_OWNER,
      kind: 'task',
      id: `auvo:${id}`,
      customer_id: customer,
      payload: json({
        id: `auvo:${id}`,
        sourceId: String(id),
        kind: 'task',
        customerId: customer,
        source: 'auvo',
        title: `Tarefa ${id}`,
        openedAt: '2026-11-03 08:30:00',
        scheduledAt: '2026-11-03 08:30:00',
        owner: 'Técnico Fictício',
        finished: true,
        sourceStatus: 'Finalizada',
        firstAt: '',
        closedAt: '2026-11-03T17:00:00',
        slaDue: null,
        priority: 'Alta',
        system: 'Climatização',
        auvoDetail:
          i === 0
            ? { collectedAt: '2026-11-03 18:00:00', report: 'Relato fictício', answers: [{ question: 'Q1', answer: 'A1' }], times: [{ label: 'Check-in', value: '2026-11-03 08:31:00' }] }
            : null,
        linkedTaskIds: [],
        ticketId: null,
        needsMapping: false,
        updatedAt: AT,
        sourcePeriod: '2026-11',
      }),
      updated_at: AT,
    };
  });

  const fixture: Fixture = {
    d1_migrations: [{ id: 1, name: '0001_init.sql', applied_at: '2026-01-01 00:00:00' }],
    system_workspaces: [{ owner_id: LEGACY_OWNER, name: 'Dona Fictícia', email: 'Dona@Empresa.invalid', created_at: '2026-01-05T12:00:00.000Z' }],
    system_members: [
      member('m-ativo', 'Membro Ativo', 'ativo@empresa.invalid', 'active', MEMBER_SUBJECT),
      member('m-suspenso', 'Membro Suspenso', 'suspenso@empresa.invalid', 'paused', null),
      ...(invalid ? [member('m-invalido', 'Membro Inválido', 'nao-e-email', 'active', null)] : []),
    ],
    system_access_audit: [
      {
        owner_id: LEGACY_OWNER,
        id: AUDIT_ID,
        actor_id: LEGACY_OWNER,
        actor_name: 'Dona Fictícia',
        action: 'Usuário cadastrado',
        target_name: 'Membro Ativo',
        details: json({ email: 'ativo@empresa.invalid', status: 'active', changes: [{ module: 'Clientes', before: 'none', after: 'edit' }] }),
        created_at: '2026-02-01T10:00:00.000Z',
      },
      ...(invalid
        ? [{ owner_id: LEGACY_OWNER, id: 'nao-uuid', actor_id: LEGACY_OWNER, actor_name: 'Dona', action: 'Usuário cadastrado', target_name: 'X', details: '{}', created_at: AT }]
        : []),
    ],
    customers: [
      customer('auvo:100', 'Cliente Alfa', 'auvo', '100', { externalId: 'EXT-1', city: 'Cidade Fictícia', legado: 'x' }),
      customer('auvo:101', 'Cliente Beta', 'auvo', '101', {}),
      customer('manual-1', 'Cliente Manual', 'manual', null, { phone: '(00) 0000-0000' }),
      ...(invalid ? [customer('csv-1', 'Cliente Origem Errada', 'planilha', '1', {})] : []),
      { ...customer('auvo:900', 'Cliente de Outro Dono', 'auvo', '900', {}), owner_id: 'outro-dono' },
    ],
    integration_records: [
      ...tasks,
      {
        owner_id: LEGACY_OWNER,
        kind: 'ticket',
        id: 'auvo:7001',
        customer_id: 'auvo:999',
        payload: json({ id: 'auvo:7001', kind: 'ticket', customerId: 'auvo:999', title: 'Ticket', openedAt: '2026-11-04 09:00:00', owner: 'Atendente', sourcePeriod: '2026-11' }),
        updated_at: AT,
      },
      ...(invalid ? [{ owner_id: LEGACY_OWNER, kind: 'visita', id: 'auvo:1', customer_id: null, payload: '{}', updated_at: AT }] : []),
    ],
    import_history: [{ owner_id: LEGACY_OWNER, id: 'h1', kind: 'customers', count: 3, created_at: AT }],
    connection_secrets: [{ owner_id: LEGACY_OWNER, provider: 'auvo', sealed: await seal(vaultKey, LEGACY_OWNER, 'auvo', SECRET), updated_at: AT }],
    sync_state: [{ owner_id: LEGACY_OWNER, resource: 'tasks', period: '2026-11', status: 'succeeded', count: 23, upstream_status: 200, error_message: null, updated_at: AT }],
    record_reviews: [
      {
        owner_id: LEGACY_OWNER,
        kind: 'task',
        record_id: 'auvo:5001',
        customer_id: 'auvo:100',
        payload: json({ reviewedBy: 'Revisora Fictícia', type: 'preventive', demandAt: '', firstServiceAt: '', startedAt: '2026-11-03T11:30:00.000Z', endedAt: '2026-11-03T20:00:00.000Z', updatedAt: AT }),
        updated_at: AT,
      },
    ],
    report_notes: [
      {
        owner_id: LEGACY_OWNER,
        customer_id: 'auvo:100',
        start_date: '2026-11-01',
        end_date: '2026-11-30',
        payload: json({ responsible: 'Responsável', scope: 'Escopo', summary: 'Resumo', conclusion: 'Conclusão', reviewedBy: 'Revisora', startDate: '2026-11-01', endDate: '2026-11-30', updatedAt: AT }),
        updated_at: AT,
      },
    ],
    process_runs: [
      {
        owner_id: LEGACY_OWNER,
        id: RUN_ID,
        sector: 'DP',
        payload: json({
          id: RUN_ID,
          templateId: 'admissao',
          sector: 'DP',
          title: 'Admissão fictícia',
          templateName: 'Admissão',
          reference: '',
          steps: [
            step('docs', 'Coletar documentos', 'owner', 'Dona Fictícia', 'Em andamento'),
            step('exame', 'Exame admissional', 'm-ativo', 'Membro Ativo', 'Não iniciada'),
            step('contrato', 'Assinar contrato', 'removido', 'Ex-membro', 'Não iniciada'),
          ],
          history: [
            { at: AT, actor: 'Dona Fictícia', action: 'Processo criado' },
            {
              at: AT,
              actor: 'Dona Fictícia',
              action: 'Coletar documentos',
              before: { status: 'Não iniciada', due: null, assignee: null, assigneeName: null, hours: 0 },
              after: { status: 'Em andamento', due: null, assignee: 'owner', assigneeName: 'Dona Fictícia', hours: 1 },
              reason: '',
            },
          ],
          createdAt: AT,
          updatedAt: AT,
        }),
        revision: 3,
        created_at: AT,
        updated_at: AT,
      },
    ],
    process_files: [
      {
        owner_id: LEGACY_OWNER,
        id: FILE_ID,
        run_id: RUN_ID,
        step_id: 'docs',
        object_key: `processes/${LEGACY_OWNER}/${RUN_ID}/${FILE_ID}`,
        name: 'rg.pdf',
        mime: 'application/pdf',
        size: 1234,
        actor: 'Dona Fictícia',
        created_at: AT,
      },
    ],
    recruitment_items: [
      selection(ACTIVE_OUT_OF_PATTERN, 'Técnico de manutenção'),
      selection(CLOSED_OUT_OF_PATTERN, 'Seleção encerrada'),
      selection(ACTIVE_IN_PATTERN, 'Auxiliar administrativo'),
      candidate(ACTIVE_OUT_OF_PATTERN, 'c1@lista'),
      candidate(CLOSED_OUT_OF_PATTERN, 'c3'),
      candidate(ACTIVE_IN_PATTERN, 'c2'),
      {
        owner_id: LEGACY_OWNER,
        kind: 'run',
        id: RUN_UUID,
        payload: json({ selection: ACTIVE_OUT_OF_PATTERN, added: 1, existing: 0, actor: 'Robô', at: AT, source: 'Importação assistida' }),
        revision: 1,
        updated_at: AT,
      },
      { owner_id: LEGACY_OWNER, kind: 'settings', id: 'bases', payload: json({ Olinda: 'Base Olinda fictícia', Paiva: 'Base Paiva fictícia' }), revision: 2, updated_at: AT },
      ...(invalid ? [{ ...candidate(ACTIVE_IN_PATTERN, 'c9'), id: 'sem-separador' }] : []),
    ],
  };
  return fixture;
}

function member(id: string, name: string, email: string, status: string, subject: string | null): Row {
  return { owner_id: LEGACY_OWNER, id, name, email, subject_id: subject, status, permissions: json(matrix), revision: 1, created_at: '2026-02-01T10:00:00.000Z', updated_at: AT, last_access_at: null };
}

function customer(id: string, name: string, source: string, sourceId: string | null, payload: Row): Row {
  return { owner_id: LEGACY_OWNER, id, name, source, source_id: sourceId, document: '', active: 1, payload: json({ id, name, ...payload }), updated_at: AT };
}

function step(id: string, title: string, assignee: string | null, assigneeName: string | null, status: string): Row {
  return { id, title, suggestedRole: 'DP', guidance: '', dependency: '', evidence: '', status, assignee, assigneeName, due: null, originalDue: null, notes: '', reason: '', hours: 0, startedAt: null, completedAt: null, blockedAt: null, blockedMs: 0 };
}

function selection(id: string, title: string): Row {
  return { owner_id: LEGACY_OWNER, kind: 'selection', id, payload: json({ id, title, since: '2026-10-01', periodLabel: 'Outubro', messageCount: 10, notes: '', createdAt: SELECTION_CREATED_AT }), revision: 1, updated_at: AT };
}

// ───────────────────────────── SQL no formato do `wrangler d1 export` ─────────────────────────────

function sqlValue(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  const s = String(v);
  const quoted = `'${s.replace(/'/g, "''")}'`;
  if (!s.includes('\n')) return quoted;
  // O dump do SQLite escreve quebra de linha com replace('...\n...','\n',char(10)), com um marcador que não
  // aparece no texto.
  if (s.includes('\\n')) throw new Error('fixture: texto com quebra de linha e "\\n" literal');
  return `replace(${quoted.replace(/\n/g, '\\n')},'\\n',char(10))`;
}

/** Export em SQL: `CREATE TABLE` (ordem das colunas) e `INSERT INTO "<tabela>" VALUES(...)`. */
export function toSqlDump(fixture: Fixture): string {
  const lines = ['PRAGMA defer_foreign_keys=TRUE;'];
  for (const [table, rows] of Object.entries(fixture)) {
    const columns: readonly string[] = (LEGACY_COLUMNS as Record<string, readonly string[]>)[table] ?? Object.keys(rows[0] ?? {});
    lines.push(`CREATE TABLE ${table} (${columns.map((c) => `${c} TEXT`).join(', ')}, PRIMARY KEY (${columns[0]}));`);
    for (const row of rows) lines.push(`INSERT INTO "${table}" VALUES(${columns.map((c) => sqlValue(row[c])).join(',')});`);
  }
  return lines.join('\n');
}
