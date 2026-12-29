import { type AppError, Errors } from '../../shared/errors.js';

/** Campos relevantes de um erro do PostgreSQL (node-postgres / PGlite). */
export interface PgErrorLike {
  code: string;
  constraint?: string;
  detail?: string;
  table?: string;
  column?: string;
}

/** O Drizzle embrulha o erro do driver em `cause`; procura o primeiro com SQLSTATE. */
export function findPgError(error: unknown, depth = 0): PgErrorLike | null {
  if (!error || typeof error !== 'object' || depth > 5) return null;
  const e = error as Record<string, unknown>;
  if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) {
    return {
      code: e.code,
      constraint: typeof e.constraint === 'string' ? e.constraint : undefined,
      detail: typeof e.detail === 'string' ? e.detail : undefined,
      table: typeof e.table === 'string' ? e.table : undefined,
      column: typeof e.column === 'string' ? e.column : undefined,
    };
  }
  return findPgError(e.cause, depth + 1);
}

/** Mensagens de negócio para constraints conhecidas. Sem detalhe técnico para o cliente. */
const constraintMessages: Record<string, string> = {
  uq_users__email: 'Este e-mail já está cadastrado. Edite o usuário existente.',
  uq_customers__organization_id_source_source_id: 'Já existe um cliente com este ID de origem.',
  uq_articles__organization_id_slug: 'Já existe um artigo com este endereço. Tente salvar de novo.',
  uq_suppliers__organization_id_document: 'Já existe um fornecedor com este CNPJ.',
  uq_categories__organization_id_slug: 'Já existe uma categoria com este endereço (slug).',
  uq_markup_groups__organization_id_name: 'Já existe um grupo de markup com este nome.',
  uq_products__organization_id_ean: 'Já existe um produto com este EAN.',
  uq_products__organization_id_brand_manufacturer_code: 'Já existe um produto com esta marca e este código do fabricante.',
  uq_supplier_offers__organization_id_supplier_id_supplier_code: 'Este fornecedor já tem uma oferta com este código.',
  uq_supplier_offers__organization_id_supplier_id_product_id: 'Este produto já tem uma oferta deste fornecedor. Edite a oferta existente.',
  uq_report_notes__organization_id_customer_id_period: 'Já existem notas para este cliente e período.',
  ck_report_notes__period: 'A data inicial deve ser anterior ou igual à final.',
  ck_process_files__size: 'Envie um arquivo de até 10 MB.',
  ck_article_files__size: 'Envie um arquivo de até 10 MB.',
  ck_project_photos__size: 'Envie uma foto de até 10 MB.',
  ck_project_photos__mime: 'Formato não aceito. Use JPG, PNG ou WebP.',
  ck_article_files__mime: 'Formato não aceito. Use PDF, JPG, PNG ou WebP.',
  ck_process_files__mime: 'Formato não aceito. Use PDF, JPG, PNG ou WebP.',
  // FKs compostas com organization_id: pai de outra organização = pai inexistente (não revela que ele existe).
  fk_operations__organization_id_customer_id: 'Cliente não encontrado.',
  fk_report_notes__organization_id_customer_id: 'Cliente não encontrado.',
  fk_record_reviews__organization_id_operation_id: 'Atendimento não encontrado.',
  fk_record_reviews__organization_id_reviewed_by: 'Usuário não encontrado.',
  fk_article_files__organization_id_article_id: 'Artigo não encontrado.',
  fk_article_files__organization_id_uploaded_by: 'Usuário não encontrado.',
  fk_products__organization_id_primary_category_id: 'Categoria não encontrada.',
  fk_products__organization_id_markup_group_id: 'Grupo de markup não encontrado.',
  fk_product_categories__organization_id_category_id: 'Categoria não encontrada.',
  fk_product_categories__organization_id_product_id: 'Produto não encontrado.',
  fk_supplier_offers__organization_id_product_id: 'Produto não encontrado.',
  fk_supplier_offers__organization_id_supplier_id: 'Fornecedor não encontrado.',
  fk_supplier_import_aliases__organization_id_supplier_id: 'Fornecedor não encontrado.',
  fk_offer_price_history__organization_id_offer_id: 'Oferta não encontrada.',
  fk_offer_price_history__organization_id_changed_by: 'Usuário não encontrado.',
  fk_catalog_imports__organization_id_supplier_id: 'Fornecedor não encontrado.',
  fk_catalog_imports__organization_id_created_by: 'Usuário não encontrado.',
  fk_supplier_import_mappings__organization_id_supplier_id: 'Fornecedor não encontrado.',
  fk_offer_price_history__organization_id_import_id: 'Importação não encontrada.',
  uq_project_items__organization_id_project_id_product_id: 'Um produto aparece no máximo uma vez no projeto.',
  fk_projects__organization_id_customer_id: 'Cliente não encontrado.',
  fk_projects__organization_id_created_by: 'Usuário não encontrado.',
  fk_project_items__organization_id_project_id: 'Projeto não encontrado.',
  fk_project_exports__organization_id_project_id: 'Projeto não encontrado.',
  fk_project_exports__organization_id_created_by: 'Usuário não encontrado.',
  fk_project_photos__organization_id_project_id: 'Projeto não encontrado.',
  fk_project_photos__organization_id_uploaded_by: 'Usuário não encontrado.',
  fk_project_items__organization_id_product_id: 'Produto não encontrado.',
  fk_project_items__organization_id_supplier_offer_id: 'Oferta não encontrada.',
  fk_project_items__organization_id_supplier_id: 'Fornecedor não encontrado.',
  fk_project_items__organization_id_category_id: 'Categoria não encontrada.',
  fk_process_files__organization_id_run_id: 'Processo não encontrado.',
  fk_process_files__organization_id_uploaded_by: 'Usuário não encontrado.',
};

/** Mensagem de negócio de uma constraint, para services que validam antes do banco (mesmo texto do 409). */
export function constraintMessage(constraint: string): string | undefined {
  return constraintMessages[constraint];
}

export const RETRYABLE_SQLSTATES = new Set(['40001', '40P01']);

/**
 * Traduz SQLSTATE → AppError (status HTTP + código estável).
 * Retorna null quando o erro não é do banco, para o handler global decidir.
 */
export function mapPgError(error: unknown): AppError | null {
  const pgErr = findPgError(error);
  if (!pgErr) return null;
  const friendly = pgErr.constraint ? constraintMessages[pgErr.constraint] : undefined;
  const details = pgErr.constraint ? { constraint: pgErr.constraint } : undefined;
  switch (pgErr.code) {
    case '23505': // unique_violation
      return Errors.conflict(friendly ?? 'Registro duplicado.', details);
    case '23503': // foreign_key_violation
      return Errors.conflict(friendly ?? 'O registro está vinculado a outro registro inexistente ou em uso.', details);
    case '23502': // not_null_violation
    case '23514': // check_violation
    case '22P02': // invalid_text_representation (ex.: uuid inválido)
    case '22001': // string_data_right_truncation
    case '22007': // invalid_datetime_format
    case '22008': // datetime_field_overflow
      return Errors.validation(friendly ?? 'Dados inválidos para gravação.', details);
    case '40001': // serialization_failure
    case '40P01': // deadlock_detected
      return Errors.unavailable('Conflito momentâneo de gravação. Tente novamente.');
    case '57014': // query_canceled (statement_timeout)
      return Errors.unavailable('A consulta demorou demais. Tente novamente.');
    case '53300': // too_many_connections
    case '57P01': // admin_shutdown
    case '08006': // connection_failure
    case '08001':
      return Errors.unavailable('Banco de dados indisponível no momento.');
    default:
      return null;
  }
}

/** Executa `fn` repetindo em falhas de serialização/deadlock (backoff exponencial curto). */
export async function withSerializationRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (error) {
      const pgErr = findPgError(error);
      if (!pgErr || !RETRYABLE_SQLSTATES.has(pgErr.code) || i >= attempts) throw error;
      await new Promise((r) => setTimeout(r, 25 * 2 ** i + Math.random() * 25));
    }
  }
}
