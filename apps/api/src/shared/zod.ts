import { z } from 'zod';

let configured = false;

/** Mensagens padrão do Zod em PT-BR (aparecem em `details.fields` do 400). Idempotente. */
export function configureZodLocale(): void {
  if (configured) return;
  z.config(z.locales.ptBR());
  configured = true;
}
