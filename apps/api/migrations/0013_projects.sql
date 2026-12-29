CREATE TABLE "project_items" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"supplier_offer_id" uuid,
	"supplier_id" uuid NOT NULL,
	"product_name" varchar(250) NOT NULL,
	"product_code" varchar(80),
	"brand" varchar(80),
	"category_id" uuid NOT NULL,
	"category_name" varchar(80) NOT NULL,
	"category_sort" integer NOT NULL,
	"supplier_name" varchar(180) NOT NULL,
	"supplier_code" varchar(80) NOT NULL,
	"quantity" integer NOT NULL,
	"catalog_unit_price" numeric(12, 2) NOT NULL,
	"unit_price" numeric(12, 2) NOT NULL,
	"price_overridden" boolean NOT NULL,
	"included_gold" boolean NOT NULL,
	"included_premium" boolean NOT NULL,
	"total_gold" numeric(14, 2) GENERATED ALWAYS AS (case when included_gold then quantity * unit_price else 0 end) STORED NOT NULL,
	"total_premium" numeric(14, 2) GENERATED ALWAYS AS (case when included_premium then quantity * unit_price else 0 end) STORED NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_project_items" PRIMARY KEY("id"),
	CONSTRAINT "uq_project_items__organization_id_project_id_product_id" UNIQUE("organization_id","project_id","product_id"),
	CONSTRAINT "ck_project_items__quantity" CHECK ("project_items"."quantity" between 1 and 100000),
	CONSTRAINT "ck_project_items__package" CHECK ("project_items"."included_gold" or "project_items"."included_premium"),
	CONSTRAINT "ck_project_items__prices" CHECK ("project_items"."catalog_unit_price" >= 0 and "project_items"."unit_price" >= 0),
	CONSTRAINT "ck_project_items__price_overridden" CHECK ("project_items"."price_overridden" = ("project_items"."unit_price" <> "project_items"."catalog_unit_price"))
);
--> statement-breakpoint
CREATE TABLE "project_number_counters" (
	"organization_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"last_seq" integer NOT NULL,
	CONSTRAINT "pk_project_number_counters" PRIMARY KEY("organization_id","year")
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"number_year" integer NOT NULL,
	"number_seq" integer NOT NULL,
	"name" varchar(180) NOT NULL,
	"customer_id" uuid,
	"customer_name" varchar(180) NOT NULL,
	"customer_address" varchar(300),
	"customer_contact" varchar(120),
	"customer_attention" varchar(120),
	"customer_email" varchar(254),
	"apartments_count" integer,
	"notes" varchar(2000),
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"archived_at" timestamp with time zone,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_projects" PRIMARY KEY("id"),
	CONSTRAINT "uq_projects__organization_id_id" UNIQUE("organization_id","id"),
	CONSTRAINT "uq_projects__organization_id_number_year_number_seq" UNIQUE("organization_id","number_year","number_seq"),
	CONSTRAINT "ck_projects__status" CHECK ("projects"."status" in ('draft','finalized')),
	CONSTRAINT "ck_projects__archived_is_finalized" CHECK ("projects"."archived_at" is null or "projects"."status" = 'finalized'),
	CONSTRAINT "ck_projects__apartments_count" CHECK ("projects"."apartments_count" between 0 and 100000)
);
--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "fk_project_items__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "fk_project_items__organization_id_project_id" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."projects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "fk_project_items__organization_id_product_id" FOREIGN KEY ("organization_id","product_id") REFERENCES "public"."products"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "fk_project_items__organization_id_supplier_offer_id" FOREIGN KEY ("organization_id","supplier_offer_id") REFERENCES "public"."supplier_offers"("organization_id","id") ON DELETE SET NULL ("supplier_offer_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "fk_project_items__organization_id_supplier_id" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "fk_project_items__organization_id_category_id" FOREIGN KEY ("organization_id","category_id") REFERENCES "public"."categories"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_number_counters" ADD CONSTRAINT "fk_project_number_counters__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "fk_projects__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "fk_projects__organization_id_customer_id" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."customers"("organization_id","id") ON DELETE SET NULL ("customer_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "fk_projects__organization_id_created_by" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."users"("organization_id","id") ON DELETE SET NULL ("created_by") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_project_items__organization_id_product_id" ON "project_items" USING btree ("organization_id","product_id");--> statement-breakpoint
CREATE INDEX "ix_project_items__organization_id_supplier_offer_id" ON "project_items" USING btree ("organization_id","supplier_offer_id");--> statement-breakpoint
CREATE INDEX "ix_project_items__organization_id_supplier_id" ON "project_items" USING btree ("organization_id","supplier_id");--> statement-breakpoint
CREATE INDEX "ix_project_items__organization_id_category_id" ON "project_items" USING btree ("organization_id","category_id");--> statement-breakpoint
CREATE INDEX "ix_projects__organization_id_updated_at_id" ON "projects" USING btree ("organization_id","updated_at","id");--> statement-breakpoint
CREATE INDEX "ix_projects__organization_id_customer_id" ON "projects" USING btree ("organization_id","customer_id");--> statement-breakpoint
CREATE INDEX "ix_projects__organization_id_created_by" ON "projects" USING btree ("organization_id","created_by");