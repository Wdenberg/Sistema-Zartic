CREATE TABLE "supplier_code_counters" (
	"organization_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"last_seq" integer NOT NULL,
	CONSTRAINT "pk_supplier_code_counters" PRIMARY KEY("organization_id","year")
);
--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "code_year" integer;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "code_seq" integer;--> statement-breakpoint
-- RN-139: os já cadastrados recebem o código do ano do cadastro, na ordem em que entraram.
UPDATE "suppliers" SET "code_year" = n.year, "code_seq" = n.seq FROM (
	SELECT "id", extract(year from "created_at" at time zone 'America/Sao_Paulo')::integer AS year,
		row_number() OVER (PARTITION BY "organization_id", extract(year from "created_at" at time zone 'America/Sao_Paulo') ORDER BY "created_at", "name", "id")::integer AS seq
	FROM "suppliers"
) n WHERE n."id" = "suppliers"."id";--> statement-breakpoint
INSERT INTO "supplier_code_counters" ("organization_id", "year", "last_seq") SELECT "organization_id", "code_year", max("code_seq") FROM "suppliers" GROUP BY 1, 2;--> statement-breakpoint
ALTER TABLE "suppliers" ALTER COLUMN "code_year" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ALTER COLUMN "code_seq" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_code_counters" ADD CONSTRAINT "fk_supplier_code_counters__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "uq_suppliers__organization_id_code_year_code_seq" UNIQUE("organization_id","code_year","code_seq");