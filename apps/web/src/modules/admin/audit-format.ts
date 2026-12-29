import { formatDateTime } from '../../lib/format.ts';
import type { AuditEntry } from './api.ts';
import { LEVEL_LABELS, moduleLabel, type Level } from './permissions.ts';

/**
 * Texto da trilha de auditoria (RF-13). As ações seguem `<entidade>.<verbo_passado>` (`AGENTS.md` §4.5) e estão nas
 * seções "Auditoria" de `docs/spec/`. Ação que a tela não conhece aparece com o código, sem quebrar.
 * `before`/`after` chegam já redigidos pela API (sem segredos) e são mostrados como texto no JSX (escapado).
 */

/** Rótulos das ações, por grupo, na ordem do filtro da tela. */
export const ACTION_GROUPS: readonly { label: string; actions: readonly (readonly [string, string])[] }[] = [
  {
    label: 'Usuários e acesso',
    actions: [
      ['user.invited', 'Usuário convidado'],
      ['user.invitation_resent', 'Novo link de convite'],
      ['user.invitation_accepted', 'Convite aceito'],
      ['user.invitation_cancelled', 'Convite cancelado'],
      ['user.updated', 'Usuário alterado'],
      ['user.suspended', 'Usuário suspenso'],
      ['user.reactivated', 'Usuário reativado'],
      ['user.password_reset', 'Senha redefinida pelo link'],
      ['auth.login', 'Entrada no sistema'],
      ['auth.login_failed', 'Entrada recusada'],
      ['auth.logout', 'Saída do sistema'],
      ['auth.password_changed', 'Senha trocada'],
      ['auth.password_change_failed', 'Troca de senha recusada'],
      ['auth.account_locked', 'Conta bloqueada por tentativas'],
      ['auth.refresh_reuse_detected', 'Reuso de sessão detectado'],
      ['service_account.created', 'Conta de serviço criada'],
      ['service_account.revoked', 'Conta de serviço revogada'],
      ['organization.created', 'Organização criada'],
    ],
  },
  {
    label: 'Clientes, Auvo e relatórios',
    actions: [
      ['customer.created', 'Cliente cadastrado'],
      ['customer.imported', 'Clientes importados'],
      ['auvo.credentials_configured', 'Credenciais do Auvo configuradas'],
      ['auvo.sync_started', 'Sincronização iniciada'],
      ['auvo.sync_finished', 'Sincronização concluída'],
      ['auvo.sync_failed', 'Sincronização com falha'],
      ['report.review_saved', 'Revisão técnica salva'],
      ['report.notes_saved', 'Notas do relatório salvas'],
    ],
  },
  {
    label: 'Artigos 360',
    actions: [
      ['article.created', 'Artigo criado'],
      ['article.updated', 'Artigo alterado'],
      ['article.activated', 'Artigo reativado'],
      ['article.deactivated', 'Artigo desativado'],
      ['article.deleted', 'Artigo excluído'],
      ['article.file_uploaded', 'Arquivo de artigo anexado'],
      ['article.file_deleted', 'Arquivo de artigo removido'],
    ],
  },
  {
    label: 'Catálogo',
    actions: [
      ['supplier.created', 'Fornecedor cadastrado'],
      ['supplier.updated', 'Fornecedor alterado'],
      ['supplier.deleted', 'Fornecedor excluído'],
      ['category.created', 'Categoria criada'],
      ['category.updated', 'Categoria alterada'],
      ['category.deleted', 'Categoria excluída'],
      ['markup_group.created', 'Markup criado'],
      ['markup_group.updated', 'Markup alterado'],
      ['markup_group.deleted', 'Markup apagado'],
      ['product.created', 'Produto cadastrado'],
      ['product.updated', 'Produto alterado'],
      ['product.deleted', 'Produto excluído'],
      ['offer.created', 'Oferta cadastrada'],
      ['offer.updated', 'Oferta alterada'],
      ['offer.price_changed', 'Preço de oferta alterado'],
      ['catalog.import_previewed', 'Planilha lida'],
      ['catalog.import_applied', 'Planilha aplicada'],
    ],
  },
  {
    label: 'Projetos',
    actions: [
      ['project.created', 'Projeto criado'],
      ['project.updated', 'Projeto alterado'],
      ['project.item_price_overridden', 'Preço de item alterado'],
      ['project.prices_refreshed', 'Preços do projeto atualizados'],
      ['project.finalized', 'Projeto finalizado'],
      ['project.reopened', 'Projeto reaberto'],
      ['project.archived', 'Projeto arquivado'],
      ['project.deleted', 'Projeto apagado'],
      ['project.exported', 'Projeto exportado'],
      ['project.photo_uploaded', 'Foto enviada'],
      ['project.photo_deleted', 'Foto removida'],
    ],
  },
  {
    label: 'Processos e recrutamento',
    actions: [
      ['process.created', 'Processo criado'],
      ['process.step_updated', 'Etapa de processo alterada'],
      ['process.file_uploaded', 'Anexo enviado'],
      ['process.file_deleted', 'Anexo removido'],
      ['recruitment.candidate_created', 'Candidato cadastrado'],
      ['recruitment.candidate_updated', 'Candidato alterado'],
      ['recruitment.candidates_imported', 'Candidatos importados'],
      ['recruitment.questionnaires_imported', 'Questionários importados'],
      ['recruitment.assessment_reviewed', 'Questionário revisado'],
      ['recruitment.settings_updated', 'Bases da vaga alteradas'],
      ['recruitment.candidates_exported', 'Triagem exportada (CSV)'],
      ['migration.d1_imported', 'Migração da versão anterior'],
    ],
  },
];

const ACTION_LABELS = new Map<string, string>(ACTION_GROUPS.flatMap((group) => group.actions));

export function actionLabel(action: string): string {
  return ACTION_LABELS.get(action) ?? action;
}

const ACTOR_TYPES: Record<AuditEntry['actorType'], string> = {
  user: 'Usuário',
  service: 'Conta de serviço',
  system: 'Sistema',
  anonymous: 'Sem sessão',
};

/** Quem fez: o nome gravado na trilha ou, sem ele, o tipo do ator. */
export function actorLabel(entry: Pick<AuditEntry, 'actorType' | 'actorName'>): string {
  if (entry.actorName) return entry.actorType === 'service' ? `${entry.actorName} (conta de serviço)` : entry.actorName;
  return ACTOR_TYPES[entry.actorType];
}

/** Os `entityType` que a API grava (o teste confere contra o código da API). */
const ENTITY_TYPES: Record<string, string> = {
  user: 'Usuário',
  session: 'Sessão',
  service_account: 'Conta de serviço',
  organization: 'Organização',
  article: 'Artigo',
  article_file: 'Arquivo de artigo',
  supplier: 'Fornecedor',
  category: 'Categoria',
  markup_group: 'Markup',
  product: 'Produto',
  offer: 'Oferta',
  catalog_import: 'Importação',
  project: 'Projeto',
  project_photo: 'Foto de projeto',
  customer: 'Cliente',
  operation: 'Atendimento',
  integration: 'Integração',
  sync_state: 'Sincronização',
  report_notes: 'Notas do relatório',
  process: 'Processo',
  process_file: 'Arquivo de processo',
  recruitment_candidate: 'Candidato',
  recruitment_assessment: 'Avaliação de candidato',
  recruitment_selection: 'Seleção',
  recruitment_settings: 'Bases da vaga',
  migration: 'Migração',
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** Sobre o quê: o nome gravado no `after` ou no `before`; sem ele, o tipo do registro. */
export function entityLabel(entry: Pick<AuditEntry, 'entityType' | 'before' | 'after'>): string {
  for (const side of [entry.after, entry.before]) {
    const name = asRecord(side)?.name;
    if (typeof name === 'string' && name.trim()) return name;
  }
  return ENTITY_TYPES[entry.entityType] ?? entry.entityType;
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Nome',
  email: 'E-mail',
  status: 'Situação',
  role: 'Papel',
  scopes: 'Escopos',
  keyPrefix: 'Prefixo da chave',
  expiresAt: 'Validade',
  invitationExpiresAt: 'Validade do convite',
  scheduledAt: 'Agendado para',
  revokedSessions: 'Sessões encerradas',
  revokedInvitations: 'Convites revogados',
  revokedTokens: 'Tokens revogados',
  pendingInvitations: 'Convites pendentes',
  removed: 'Removido',
  source: 'Origem',
  origin: 'Origem',
  failedLoginCount: 'Tentativas erradas',
  reason: 'Motivo',
  resource: 'Recurso',
  period: 'Período',
  count: 'Quantidade',
  total: 'Total',
  created: 'Criados',
  updated: 'Atualizados',
  existing: 'Já existentes',
  added: 'Adicionados',
  upstreamStatus: 'Resposta do Auvo',
  customers: 'Clientes',
  reports: 'Relatórios',
  title: 'Título',
  category: 'Categoria',
  markupGroupId: 'Grupo de markup',
  markupMillis: 'Markup (milésimos)',
  icon: 'Ícone',
  color: 'Cor',
  minutes: 'Minutos de leitura',
  summary: 'Resumo',
  textChanged: 'Texto alterado',
  articleId: 'Artigo (código)',
  files: 'Arquivos',
  description: 'Descrição',
  slug: 'Endereço (slug)',
  sortOrder: 'Ordem',
  brand: 'Marca',
  manufacturerCode: 'Código do fabricante',
  ean: 'EAN',
  primaryCategoryId: 'Categoria principal (código)',
  categoryIds: 'Categorias (códigos)',
  productId: 'Produto (código)',
  supplierId: 'Fornecedor (código)',
  supplierCode: 'Código no fornecedor',
  priceCents: 'Preço',
  number: 'Número',
  customerName: 'Cliente',
  apartmentsCount: 'Apartamentos',
  changedFields: 'Outros dados',
  productName: 'Produto',
  catalogUnitPriceCents: 'Preço de catálogo',
  unitPriceCents: 'Preço usado',
  subtotalGoldCents: 'Subtotal Gold',
  subtotalPremiumCents: 'Subtotal Premium',
  items: 'Itens',
  productsCreated: 'Produtos criados',
  offersCreated: 'Ofertas criadas',
  offersDeleted: 'Ofertas excluídas',
  offersReactivated: 'Ofertas reativadas',
  offersDeactivated: 'Ofertas desativadas',
  itemsAdded: 'Itens incluídos',
  itemsChanged: 'Itens alterados',
  itemsRemoved: 'Itens retirados',
  itemsUnavailable: 'Itens sem oferta',
  archivedAt: 'Arquivado em',
  sector: 'Setor',
  assignee: 'Responsável',
  assigneeName: 'Responsável',
  due: 'Prazo',
  startDate: 'Início',
  endDate: 'Fim',
  hours: 'Horas',
  document: 'Documento',
  mime: 'Tipo do arquivo',
  sizeBytes: 'Tamanho (bytes)',
  notesChanged: 'Notas alteradas',
  reviewStatus: 'Situação da revisão',
  distanceChanged: 'Distância alterada',
  distanceEvidenceChanged: 'Evidência da distância alterada',
  selection: 'Seleção',
  selectionCreated: 'Seleção criada',
  active: 'Ativa',
  revision: 'Revisão',
  testedAt: 'Testado em',
  replaced: 'Substituiu a anterior',
  code: 'Código do erro',
  ids: 'Registros',
  reasonChanged: 'Motivo alterado',
  tables: 'Tabelas',
  discarded: 'Descartados',
  renamedSelections: 'Seleções renomeadas',
  taskCheck: 'Conferência das tarefas',
  customerId: 'Cliente (código)',
  templateId: 'Modelo (código)',
  stepId: 'Etapa (código)',
  runId: 'Execução (código)',
};

/** Motivos que a API grava em `reason` (hoje, só a entrada recusada por e-mail desconhecido). */
const REASON_LABELS: Record<string, string> = {
  unknown_email: 'E-mail não cadastrado',
};

/**
 * Códigos de erro da API (`shared/errors.ts`), gravados em `code` (falha de sincronização com o Auvo). O histórico
 * mostra a descrição com o código entre parênteses, que é o que o suporte procura no log.
 */
export const ERROR_CODE_LABELS: Record<string, string> = {
  VALIDATION_ERROR: 'Dados inválidos',
  UNAUTHENTICATED: 'Sem sessão',
  TOKEN_EXPIRED: 'Sessão expirada',
  SESSION_REVOKED: 'Sessão encerrada',
  FORBIDDEN: 'Sem permissão',
  CSRF_INVALID: 'Falha na verificação de segurança',
  ORIGIN_NOT_ALLOWED: 'Origem não permitida',
  NOT_FOUND: 'Não encontrado',
  CONFLICT: 'Conflito',
  REVISION_CONFLICT: 'Alterado por outra pessoa',
  UNPROCESSABLE: 'Não foi possível concluir',
  RATE_LIMITED: 'Limite de tentativas',
  PAYLOAD_TOO_LARGE: 'Envio grande demais',
  UNSUPPORTED_MEDIA_TYPE: 'Formato não aceito',
  UPSTREAM_ERROR: 'Falha no Auvo',
  SERVICE_UNAVAILABLE: 'Serviço indisponível',
  INTERNAL_ERROR: 'Erro interno',
};

const STATUS_LABELS: Record<string, string> = {
  invited: 'Convite pendente',
  active: 'Ativo',
  suspended: 'Suspenso',
  revoked: 'Revogada',
  draft: 'Rascunho',
  finalized: 'Finalizado',
};

/** Valor de um campo como texto curto. Objeto ou lista vira JSON, cortado para não tomar a tela. */
export function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (key === 'status' && typeof value === 'string') return STATUS_LABELS[value] ?? value;
  if (key === 'reason' && typeof value === 'string') return REASON_LABELS[value] ?? value;
  if (key === 'code' && typeof value === 'string') return ERROR_CODE_LABELS[value] ? `${ERROR_CODE_LABELS[value]} (${value})` : value;
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  // Datas (`…At`, ISO-8601 UTC na API) no fuso da empresa, como no resto da tela.
  if (key.endsWith('At') && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return formatDateTime(value);
  if (typeof value === 'string') return value;
  // Centavos inteiros na API (RN-105).
  if (key.endsWith('Cents') && typeof value === 'number') return (value / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value.join(', ');
  const text = JSON.stringify(value) ?? '';
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}

export type Change = { label: string; before: string | null; after: string | null };

const levelLabel = (value: unknown) => (typeof value === 'string' && value in LEVEL_LABELS ? LEVEL_LABELS[value as Level] : formatValue('', value));

/**
 * O que mudou, campo a campo. `before` sem o campo (criação) dá `before: null`; `after` sem o campo (remoção), `after:
 * null`. Permissões saem módulo a módulo, só os que mudaram. Campos iguais nos dois lados ficam de fora.
 */
export function describeChanges(before: unknown, after: unknown): Change[] {
  const b = asRecord(before) ?? {};
  const a = asRecord(after) ?? {};
  const changes: Change[] = [];
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    const hasBefore = key in b;
    const hasAfter = key in a;
    if (hasBefore && hasAfter && JSON.stringify(b[key]) === JSON.stringify(a[key])) continue;
    const beforePermissions = asRecord(b[key]);
    const afterPermissions = asRecord(a[key]);
    if (key === 'permissions' && (beforePermissions || afterPermissions)) {
      for (const module of new Set([...Object.keys(beforePermissions ?? {}), ...Object.keys(afterPermissions ?? {})])) {
        const was = beforePermissions?.[module];
        const now = afterPermissions?.[module];
        if (was === now) continue;
        changes.push({
          label: moduleLabel(module),
          before: beforePermissions ? levelLabel(was ?? 'none') : null,
          after: afterPermissions ? levelLabel(now ?? 'none') : null,
        });
      }
      continue;
    }
    changes.push({
      label: FIELD_LABELS[key] ?? key,
      before: hasBefore ? formatValue(key, b[key]) : null,
      after: hasAfter ? formatValue(key, a[key]) : null,
    });
  }
  return changes;
}
