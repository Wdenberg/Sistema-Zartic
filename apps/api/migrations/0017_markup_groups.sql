CREATE TABLE "markup_groups" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"markup_millis" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_markup_groups" PRIMARY KEY("id"),
	CONSTRAINT "uq_markup_groups__organization_id_id" UNIQUE("organization_id","id"),
	CONSTRAINT "ck_markup_groups__markup_millis" CHECK ("markup_groups"."markup_millis" between 1000 and 99999)
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "markup_group_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "markup_millis" integer;--> statement-breakpoint
ALTER TABLE "project_items" ADD COLUMN "unit_cost" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "project_items" ADD COLUMN "markup_millis" integer;--> statement-breakpoint
-- Itens existentes: custo = preço de catálogo e markup 1,0. Nenhum valor de proposta muda.
UPDATE "project_items" SET "unit_cost" = "catalog_unit_price", "markup_millis" = 1000;--> statement-breakpoint
ALTER TABLE "project_items" ALTER COLUMN "unit_cost" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_items" ALTER COLUMN "markup_millis" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_items" ADD COLUMN "markup_group_name" varchar(80);--> statement-breakpoint
ALTER TABLE "markup_groups" ADD CONSTRAINT "fk_markup_groups__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_markup_groups__organization_id_name" ON "markup_groups" USING btree ("organization_id",lower("name"));--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "fk_products__organization_id_markup_group_id" FOREIGN KEY ("organization_id","markup_group_id") REFERENCES "public"."markup_groups"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_products__organization_id_markup_group_id" ON "products" USING btree ("organization_id","markup_group_id");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "ck_products__markup" CHECK ("products"."markup_millis" between 1000 and 99999 and "products"."markup_group_id" is null or "products"."markup_millis" is null);--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "ck_project_items__markup_millis" CHECK ("project_items"."markup_millis" between 1000 and 99999);--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "ck_project_items__catalog_unit_price" CHECK ("project_items"."unit_cost" >= 0 and "project_items"."catalog_unit_price" = round("project_items"."unit_cost" * "project_items"."markup_millis" / 1000, 2));