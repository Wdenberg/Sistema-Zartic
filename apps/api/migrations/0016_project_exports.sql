CREATE TABLE "project_exports" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"tier" varchar(16) NOT NULL,
	"format" varchar(8) NOT NULL,
	"document_number" varchar(40) NOT NULL,
	"project_revision" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_project_exports" PRIMARY KEY("id"),
	CONSTRAINT "ck_project_exports__tier_format" CHECK (("project_exports"."tier" in ('gold','premium') and "project_exports"."format" = 'pdf') or ("project_exports"."tier" = 'internal' and "project_exports"."format" = 'xlsx'))
);
--> statement-breakpoint
ALTER TABLE "project_exports" ADD CONSTRAINT "fk_project_exports__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_exports" ADD CONSTRAINT "fk_project_exports__organization_id_project_id" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."projects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_exports" ADD CONSTRAINT "fk_project_exports__organization_id_created_by" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."users"("organization_id","id") ON DELETE SET NULL ("created_by") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_project_exports__organization_id_project_id_created_at_id" ON "project_exports" USING btree ("organization_id","project_id","created_at","id");--> statement-breakpoint
CREATE INDEX "ix_project_exports__organization_id_created_by" ON "project_exports" USING btree ("organization_id","created_by");