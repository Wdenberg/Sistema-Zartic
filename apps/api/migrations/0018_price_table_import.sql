CREATE TABLE "supplier_import_aliases" (
	"organization_id" uuid NOT NULL,
	"name_key" varchar(180) NOT NULL,
	"supplier_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_supplier_import_aliases" PRIMARY KEY("organization_id","name_key")
);
--> statement-breakpoint
ALTER TABLE "catalog_imports" ALTER COLUMN "supplier_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_offers" ALTER COLUMN "supplier_code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "project_items" ALTER COLUMN "supplier_code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD COLUMN "kind" varchar(16) DEFAULT 'supplier' NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_offers" ADD COLUMN "price_date" date;--> statement-breakpoint
ALTER TABLE "supplier_import_aliases" ADD CONSTRAINT "fk_supplier_import_aliases__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_import_aliases" ADD CONSTRAINT "fk_supplier_import_aliases__organization_id_supplier_id" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_supplier_import_aliases__organization_id_supplier_id" ON "supplier_import_aliases" USING btree ("organization_id","supplier_id");--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD CONSTRAINT "ck_catalog_imports__kind" CHECK ("catalog_imports"."kind" in ('supplier','price_table') and ("catalog_imports"."kind" = 'supplier') = ("catalog_imports"."supplier_id" is not null));