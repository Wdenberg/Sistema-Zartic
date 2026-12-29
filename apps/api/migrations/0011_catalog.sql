CREATE TABLE "categories" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"slug" varchar(60) NOT NULL,
	"sort_order" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_categories" PRIMARY KEY("id"),
	CONSTRAINT "uq_categories__organization_id_id" UNIQUE("organization_id","id"),
	CONSTRAINT "uq_categories__organization_id_slug" UNIQUE("organization_id","slug"),
	CONSTRAINT "ck_categories__slug" CHECK ("categories"."slug" ~ '^[a-z0-9-]{1,60}$'),
	CONSTRAINT "ck_categories__sort_order" CHECK ("categories"."sort_order" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE "offer_price_history" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"offer_id" uuid NOT NULL,
	"old_price" numeric(12, 2),
	"new_price" numeric(12, 2) NOT NULL,
	"source" varchar(16) NOT NULL,
	"changed_by" uuid,
	"changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "pk_offer_price_history" PRIMARY KEY("id"),
	CONSTRAINT "ck_offer_price_history__source" CHECK ("offer_price_history"."source" in ('manual','import')),
	CONSTRAINT "ck_offer_price_history__prices" CHECK ("offer_price_history"."old_price" >= 0 and "offer_price_history"."new_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "product_categories" (
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	CONSTRAINT "pk_product_categories" PRIMARY KEY("organization_id","product_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(250) NOT NULL,
	"description" varchar(1000),
	"brand" varchar(80),
	"manufacturer_code" varchar(80),
	"ean" varchar(14),
	"primary_category_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_products" PRIMARY KEY("id"),
	CONSTRAINT "uq_products__organization_id_id" UNIQUE("organization_id","id"),
	CONSTRAINT "ck_products__ean" CHECK ("products"."ean" ~ '^([0-9]{8}|[0-9]{12,14})$')
);
--> statement-breakpoint
CREATE TABLE "supplier_offers" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"supplier_code" varchar(80) NOT NULL,
	"price" numeric(12, 2) NOT NULL,
	"price_updated_at" timestamp with time zone NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_supplier_offers" PRIMARY KEY("id"),
	CONSTRAINT "uq_supplier_offers__organization_id_id" UNIQUE("organization_id","id"),
	CONSTRAINT "uq_supplier_offers__organization_id_supplier_id_supplier_code" UNIQUE("organization_id","supplier_id","supplier_code"),
	CONSTRAINT "uq_supplier_offers__organization_id_supplier_id_product_id" UNIQUE("organization_id","supplier_id","product_id"),
	CONSTRAINT "ck_supplier_offers__price" CHECK ("supplier_offers"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(180) NOT NULL,
	"document" varchar(14),
	"active" boolean DEFAULT true NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_suppliers" PRIMARY KEY("id"),
	CONSTRAINT "uq_suppliers__organization_id_id" UNIQUE("organization_id","id")
);
--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "fk_categories__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_price_history" ADD CONSTRAINT "fk_offer_price_history__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_price_history" ADD CONSTRAINT "fk_offer_price_history__organization_id_offer_id" FOREIGN KEY ("organization_id","offer_id") REFERENCES "public"."supplier_offers"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_price_history" ADD CONSTRAINT "fk_offer_price_history__organization_id_changed_by" FOREIGN KEY ("organization_id","changed_by") REFERENCES "public"."users"("organization_id","id") ON DELETE SET NULL ("changed_by") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "fk_product_categories__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "fk_product_categories__organization_id_product_id" FOREIGN KEY ("organization_id","product_id") REFERENCES "public"."products"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "fk_product_categories__organization_id_category_id" FOREIGN KEY ("organization_id","category_id") REFERENCES "public"."categories"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "fk_products__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "fk_products__organization_id_primary_category_id" FOREIGN KEY ("organization_id","primary_category_id") REFERENCES "public"."categories"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_offers" ADD CONSTRAINT "fk_supplier_offers__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_offers" ADD CONSTRAINT "fk_supplier_offers__organization_id_product_id" FOREIGN KEY ("organization_id","product_id") REFERENCES "public"."products"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_offers" ADD CONSTRAINT "fk_supplier_offers__organization_id_supplier_id" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "fk_suppliers__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_offer_price_history__organization_id_offer_id_changed_at_id" ON "offer_price_history" USING btree ("organization_id","offer_id","changed_at","id");--> statement-breakpoint
CREATE INDEX "ix_offer_price_history__organization_id_changed_by" ON "offer_price_history" USING btree ("organization_id","changed_by");--> statement-breakpoint
CREATE INDEX "ix_product_categories__organization_id_category_id" ON "product_categories" USING btree ("organization_id","category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_products__organization_id_ean" ON "products" USING btree ("organization_id","ean") WHERE "products"."ean" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_products__organization_id_brand_manufacturer_code" ON "products" USING btree ("organization_id",lower("brand"),lower("manufacturer_code")) WHERE "products"."brand" is not null and "products"."manufacturer_code" is not null;--> statement-breakpoint
CREATE INDEX "ix_products__organization_id_name" ON "products" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "ix_products__organization_id_primary_category_id" ON "products" USING btree ("organization_id","primary_category_id");--> statement-breakpoint
CREATE INDEX "ix_supplier_offers__organization_id_product_id" ON "supplier_offers" USING btree ("organization_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_suppliers__organization_id_document" ON "suppliers" USING btree ("organization_id","document") WHERE "suppliers"."document" is not null;--> statement-breakpoint
CREATE INDEX "ix_suppliers__organization_id_name" ON "suppliers" USING btree ("organization_id","name");--> statement-breakpoint
-- RF-102: as categorias iniciais (CFTV e INFRA) para cada organização existente. As novas as recebem ao ser criadas
-- (`modules/catalog/catalog.content.ts`). Só insere em tabela nova: apagar as seis tabelas desfaz esta migration.
INSERT INTO "categories" ("organization_id", "name", "slug", "sort_order")
SELECT o."id", c."name", c."slug", c."sort_order"
FROM "organizations" o
CROSS JOIN (VALUES ('CFTV', 'cftv', 1), ('INFRA', 'infra', 2)) AS c("name", "slug", "sort_order");
