CREATE TABLE "catalog_imports" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"status" varchar(16) DEFAULT 'previewed' NOT NULL,
	"file_name" varchar(180) NOT NULL,
	"preview" jsonb,
	"summary" jsonb NOT NULL,
	"catalog_version" varchar(60) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"applied_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_catalog_imports" PRIMARY KEY("id"),
	CONSTRAINT "uq_catalog_imports__organization_id_id" UNIQUE("organization_id","id"),
	CONSTRAINT "ck_catalog_imports__status" CHECK ("catalog_imports"."status" in ('previewed','applied','expired')),
	CONSTRAINT "ck_catalog_imports__preview" CHECK (("catalog_imports"."status" = 'previewed') = ("catalog_imports"."preview" is not null)),
	CONSTRAINT "ck_catalog_imports__applied_at" CHECK (("catalog_imports"."status" = 'applied') = ("catalog_imports"."applied_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "supplier_import_mappings" (
	"organization_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"mapping" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_supplier_import_mappings" PRIMARY KEY("organization_id","supplier_id")
);
--> statement-breakpoint
ALTER TABLE "offer_price_history" ADD COLUMN "import_id" uuid;--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD CONSTRAINT "fk_catalog_imports__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD CONSTRAINT "fk_catalog_imports__organization_id_supplier_id" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD CONSTRAINT "fk_catalog_imports__organization_id_created_by" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."users"("organization_id","id") ON DELETE SET NULL ("created_by") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_import_mappings" ADD CONSTRAINT "fk_supplier_import_mappings__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_import_mappings" ADD CONSTRAINT "fk_supplier_import_mappings__organization_id_supplier_id" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_catalog_imports__organization_id_created_at" ON "catalog_imports" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "ix_catalog_imports__organization_id_supplier_id" ON "catalog_imports" USING btree ("organization_id","supplier_id");--> statement-breakpoint
CREATE INDEX "ix_catalog_imports__organization_id_created_by" ON "catalog_imports" USING btree ("organization_id","created_by");--> statement-breakpoint
ALTER TABLE "offer_price_history" ADD CONSTRAINT "fk_offer_price_history__organization_id_import_id" FOREIGN KEY ("organization_id","import_id") REFERENCES "public"."catalog_imports"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_offer_price_history__organization_id_import_id" ON "offer_price_history" USING btree ("organization_id","import_id");--> statement-breakpoint
ALTER TABLE "offer_price_history" ADD CONSTRAINT "ck_offer_price_history__import" CHECK (("offer_price_history"."source" = 'import') = ("offer_price_history"."import_id" is not null));