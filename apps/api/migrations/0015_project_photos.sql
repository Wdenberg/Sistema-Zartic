CREATE TABLE "project_photos" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"object_key" varchar(300) NOT NULL,
	"thumb_key" varchar(300) NOT NULL,
	"file_name" varchar(180) NOT NULL,
	"mime" varchar(60) NOT NULL,
	"size_bytes" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"include_in_proposal" boolean DEFAULT false NOT NULL,
	"sort_order" integer NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_project_photos" PRIMARY KEY("id"),
	CONSTRAINT "ck_project_photos__size" CHECK ("project_photos"."size_bytes" > 0 and "project_photos"."size_bytes" <= 10485760),
	CONSTRAINT "ck_project_photos__mime" CHECK ("project_photos"."mime" in ('image/png','image/jpeg','image/webp')),
	CONSTRAINT "ck_project_photos__dimensions" CHECK ("project_photos"."width" > 0 and "project_photos"."height" > 0)
);
--> statement-breakpoint
ALTER TABLE "project_photos" ADD CONSTRAINT "fk_project_photos__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_photos" ADD CONSTRAINT "fk_project_photos__organization_id_project_id" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."projects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_photos" ADD CONSTRAINT "fk_project_photos__organization_id_uploaded_by" FOREIGN KEY ("organization_id","uploaded_by") REFERENCES "public"."users"("organization_id","id") ON DELETE SET NULL ("uploaded_by") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_project_photos__organization_id_project_id_sort_order" ON "project_photos" USING btree ("organization_id","project_id","sort_order");--> statement-breakpoint
CREATE INDEX "ix_project_photos__organization_id_uploaded_by" ON "project_photos" USING btree ("organization_id","uploaded_by");