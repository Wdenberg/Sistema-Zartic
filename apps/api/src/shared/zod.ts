import { z } from 'zod';
import { Errors } from './errors.js';

let configured = false;

/**
 * Valida entradas que não passam pelo Fastify (CLIs). Falha → 400 `VALIDATION_ERROR` com
 * `details.fields`, no mesmo formato do erro de schema das rotas.
 */
export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.map((i) => ({ field: i.path.map(String).join('.'), message: i.message }));
    throw Errors.validation('Dados inválidos.', { fields });
  }
  return result.data;
}

/** Mensagens padrão do Zod em PT-BR (aparecem em `details.fields` do 400). Idempotente. */
export function configureZodLocale(): void {
  if (configured) return;
  z.config(z.locales.ptBR());
  configured = true;
}
