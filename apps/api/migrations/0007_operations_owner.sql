ALTER TABLE "operations" ADD COLUMN "owner" varchar(250);--> statement-breakpoint
-- D10 (aceite do mantenedor, 2026-12-21): copia o responsável já gravado no payload para a coluna da busca.
-- Vazio e "Não informado" (o texto que a sincronização grava sem responsável) ficam NULL. O payload não muda:
-- um DROP COLUMN desfaz esta migration sem perda.
UPDATE "operations"
SET "owner" = left(btrim("payload"->>'owner'), 250)
WHERE jsonb_typeof("payload"->'owner') = 'string'
  AND btrim("payload"->>'owner') NOT IN ('', 'Não informado');
