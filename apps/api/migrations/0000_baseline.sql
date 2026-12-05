CREATE TABLE "organizations" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(160) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_organizations" PRIMARY KEY("id")
);
--> statement-breakpoint
CREATE TABLE "refresh_tokens" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"session_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" varchar(32),
	"replaced_by_id" uuid,
	"ip" "inet",
	"user_agent" varchar(400),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_refresh_tokens" PRIMARY KEY("id")
);
--> statement-breakpoint
CREATE TABLE "service_accounts" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"key_prefix" varchar(16) NOT NULL,
	"key_hash" varchar(64) NOT NULL,
	"scopes" text[] NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_by" uuid,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_service_accounts" PRIMARY KEY("id"),
	CONSTRAINT "ck_service_accounts__status" CHECK ("service_accounts"."status" in ('active','revoked')),
	CONSTRAINT "ck_service_accounts__has_scopes" CHECK (cardinality("service_accounts"."scopes") > 0)
);
--> statement-breakpoint
CREATE TABLE "user_invitations" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_user_invitations" PRIMARY KEY("id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" text,
	"role" varchar(16) DEFAULT 'member' NOT NULL,
	"status" varchar(16) DEFAULT 'invited' NOT NULL,
	"permissions" jsonb NOT NULL,
	"permission_version" integer DEFAULT 1 NOT NULL,
	"failed_login_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_users" PRIMARY KEY("id"),
	CONSTRAINT "ck_users__email_lowercase" CHECK ("users"."email" = lower("users"."email")),
	CONSTRAINT "ck_users__status" CHECK ("users"."status" in ('invited','active','suspended')),
	CONSTRAINT "ck_users__role" CHECK ("users"."role" in ('owner','member')),
	CONSTRAINT "ck_users__active_has_password" CHECK ("users"."status" <> 'active' or "users"."password_hash" is not null)
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"actor_type" varchar(16) NOT NULL,
	"actor_id" uuid,
	"actor_name" varchar(160),
	"action" varchar(80) NOT NULL,
	"entity_type" varchar(60) NOT NULL,
	"entity_id" varchar(120),
	"before" jsonb,
	"after" jsonb,
	"request_id" varchar(64),
	"ip" "inet",
	"user_agent" varchar(400),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_audit_log" PRIMARY KEY("id"),
	CONSTRAINT "ck_audit_log__actor_type" CHECK ("audit_log"."actor_type" in ('user','service','system','anonymous'))
);
--> statement-breakpoint
CREATE TABLE "connection_secrets" (
	"organization_id" uuid NOT NULL,
	"provider" varchar(32) NOT NULL,
	"sealed" text NOT NULL,
	"key_version" smallint DEFAULT 1 NOT NULL,
	"tested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_connection_secrets" PRIMARY KEY("organization_id","provider")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"source" varchar(16) NOT NULL,
	"source_id" varchar(80),
	"name" varchar(250) NOT NULL,
	"document" varchar(30) DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"address" varchar(250),
	"city" varchar(120),
	"contact" varchar(250),
	"email" varchar(254),
	"phone" varchar(60),
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_customers" PRIMARY KEY("id"),
	CONSTRAINT "ck_customers__source" CHECK ("customers"."source" in ('manual','csv','auvo')),
	CONSTRAINT "ck_customers__imported_has_source_id" CHECK ("customers"."source" = 'manual' or "customers"."source_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "operations" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"customer_id" uuid,
	"kind" varchar(8) NOT NULL,
	"source" varchar(16) DEFAULT 'auvo' NOT NULL,
	"source_id" varchar(80) NOT NULL,
	"source_period" char(7) NOT NULL,
	"status" varchar(60),
	"scheduled_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"payload" jsonb NOT NULL,
	"technical_detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_operations" PRIMARY KEY("id"),
	CONSTRAINT "ck_operations__kind" CHECK ("operations"."kind" in ('task','ticket')),
	CONSTRAINT "ck_operations__source_period" CHECK ("operations"."source_period" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "record_reviews" (
	"operation_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"reviewed_by" uuid,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_record_reviews" PRIMARY KEY("operation_id")
);
--> statement-breakpoint
CREATE TABLE "report_notes" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"payload" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_report_notes" PRIMARY KEY("id"),
	CONSTRAINT "ck_report_notes__period" CHECK ("report_notes"."start_date" <= "report_notes"."end_date")
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"organization_id" uuid NOT NULL,
	"resource" varchar(16) NOT NULL,
	"period" char(7) NOT NULL,
	"status" varchar(16) NOT NULL,
	"count" integer,
	"upstream_status" smallint,
	"error_message" varchar(500),
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_sync_state" PRIMARY KEY("organization_id","resource","period"),
	CONSTRAINT "ck_sync_state__status" CHECK ("sync_state"."status" in ('pending','running','succeeded','failed'))
);
--> statement-breakpoint
CREATE TABLE "process_files" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"step_id" varchar(100) NOT NULL,
	"object_key" varchar(300) NOT NULL,
	"name" varchar(180) NOT NULL,
	"mime" varchar(60) NOT NULL,
	"size_bytes" integer NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_process_files" PRIMARY KEY("id"),
	CONSTRAINT "ck_process_files__size" CHECK ("process_files"."size_bytes" > 0 and "process_files"."size_bytes" <= 10485760),
	CONSTRAINT "ck_process_files__mime" CHECK ("process_files"."mime" in ('application/pdf','image/png','image/jpeg','image/webp'))
);
--> statement-breakpoint
CREATE TABLE "process_runs" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"sector" varchar(60) NOT NULL,
	"template_id" varchar(80),
	"title" varchar(200) NOT NULL,
	"payload" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_process_runs" PRIMARY KEY("id")
);
--> statement-breakpoint
CREATE TABLE "recruitment_items" (
	"organization_id" uuid NOT NULL,
	"kind" varchar(32) NOT NULL,
	"id" varchar(120) NOT NULL,
	"payload" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_recruitment_items" PRIMARY KEY("organization_id","kind","id")
);
--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "fk_refresh_tokens__user_id" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_accounts" ADD CONSTRAINT "fk_service_accounts__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitations" ADD CONSTRAINT "fk_user_invitations__user_id" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "fk_users__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "fk_audit_log__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_secrets" ADD CONSTRAINT "fk_connection_secrets__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "fk_customers__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations" ADD CONSTRAINT "fk_operations__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations" ADD CONSTRAINT "fk_operations__customer_id" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_reviews" ADD CONSTRAINT "fk_record_reviews__operation_id" FOREIGN KEY ("operation_id") REFERENCES "public"."operations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_reviews" ADD CONSTRAINT "fk_record_reviews__reviewed_by" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_notes" ADD CONSTRAINT "fk_report_notes__customer_id" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_state" ADD CONSTRAINT "fk_sync_state__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_files" ADD CONSTRAINT "fk_process_files__run_id" FOREIGN KEY ("run_id") REFERENCES "public"."process_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_files" ADD CONSTRAINT "fk_process_files__uploaded_by" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_runs" ADD CONSTRAINT "fk_process_runs__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_items" ADD CONSTRAINT "fk_recruitment_items__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_refresh_tokens__token_hash" ON "refresh_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "ix_refresh_tokens__family_id" ON "refresh_tokens" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "ix_refresh_tokens__user_id_active" ON "refresh_tokens" USING btree ("user_id") WHERE "refresh_tokens"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_service_accounts__key_prefix" ON "service_accounts" USING btree ("key_prefix");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_user_invitations__token_hash" ON "user_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "ix_user_invitations__user_id" ON "user_invitations" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_users__email" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "ix_users__organization_id_name" ON "users" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "ix_audit_log__organization_id_created_at" ON "audit_log" USING btree ("organization_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ix_audit_log__entity" ON "audit_log" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "ix_audit_log__actor_id" ON "audit_log" USING btree ("actor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_customers__organization_id_source_source_id" ON "customers" USING btree ("organization_id","source","source_id") WHERE "customers"."source_id" is not null;--> statement-breakpoint
CREATE INDEX "ix_customers__organization_id_name" ON "customers" USING btree ("organization_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_operations__organization_id_kind_source_source_id" ON "operations" USING btree ("organization_id","kind","source","source_id");--> statement-breakpoint
CREATE INDEX "ix_operations__organization_id_customer_id_scheduled_at" ON "operations" USING btree ("organization_id","customer_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "ix_operations__organization_id_source_period" ON "operations" USING btree ("organization_id","source_period");--> statement-breakpoint
CREATE INDEX "ix_record_reviews__organization_id" ON "record_reviews" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_report_notes__organization_id_customer_id_period" ON "report_notes" USING btree ("organization_id","customer_id","start_date","end_date");--> statement-breakpoint
CREATE INDEX "ix_process_files__run_id_step_id" ON "process_files" USING btree ("run_id","step_id");--> statement-breakpoint
CREATE INDEX "ix_process_runs__organization_id_sector" ON "process_runs" USING btree ("organization_id","sector");--> statement-breakpoint
CREATE INDEX "ix_recruitment_items__organization_id_updated_at" ON "recruitment_items" USING btree ("organization_id","updated_at" DESC NULLS LAST);