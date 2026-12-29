-- A chave única vem primeiro (o Drizzle a gera no fim): a FK composta de article_files depende dela.
ALTER TABLE "articles" ADD CONSTRAINT "uq_articles__organization_id_id" UNIQUE("organization_id","id");--> statement-breakpoint
CREATE TABLE "article_files" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"article_id" uuid NOT NULL,
	"object_key" varchar(300) NOT NULL,
	"name" varchar(180) NOT NULL,
	"mime" varchar(60) NOT NULL,
	"size_bytes" integer NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_article_files" PRIMARY KEY("id"),
	CONSTRAINT "ck_article_files__size" CHECK ("article_files"."size_bytes" > 0 and "article_files"."size_bytes" <= 10485760),
	CONSTRAINT "ck_article_files__mime" CHECK ("article_files"."mime" in ('application/pdf','image/png','image/jpeg','image/webp'))
);--> statement-breakpoint
ALTER TABLE "article_files" ADD CONSTRAINT "fk_article_files__organization_id_article_id" FOREIGN KEY ("organization_id","article_id") REFERENCES "public"."articles"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "article_files" ADD CONSTRAINT "fk_article_files__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "article_files" ADD CONSTRAINT "fk_article_files__organization_id_uploaded_by" FOREIGN KEY ("organization_id","uploaded_by") REFERENCES "public"."users"("organization_id","id") ON DELETE SET NULL ("uploaded_by") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_article_files__organization_id_article_id" ON "article_files" USING btree ("organization_id","article_id");--> statement-breakpoint
CREATE INDEX "ix_article_files__organization_id_uploaded_by" ON "article_files" USING btree ("organization_id","uploaded_by");
