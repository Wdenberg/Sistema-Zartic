-- FKs compostas com organization_id: o pai de toda tabela filha multi-tenant é da mesma organização (AGENTS §4.3).
-- Gerada por `db:generate` e revisada à mão (DEVELOPER §5.1):
--   1. os UNIQUE (organization_id, id) dos pais vêm antes das FKs que os referenciam;
--   2. FKs opcionais usam ON DELETE SET NULL ("<coluna>") (PostgreSQL 15+): o Drizzle não gera a lista de
--      colunas e, sem ela, o SET NULL tentaria anular organization_id (NOT NULL).
ALTER TABLE "users" ADD CONSTRAINT "uq_users__organization_id_id" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "uq_customers__organization_id_id" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "operations" ADD CONSTRAINT "uq_operations__organization_id_id" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "process_runs" ADD CONSTRAINT "uq_process_runs__organization_id_id" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "operations" DROP CONSTRAINT "fk_operations__customer_id";
--> statement-breakpoint
ALTER TABLE "record_reviews" DROP CONSTRAINT "fk_record_reviews__operation_id";
--> statement-breakpoint
ALTER TABLE "record_reviews" DROP CONSTRAINT "fk_record_reviews__reviewed_by";
--> statement-breakpoint
ALTER TABLE "report_notes" DROP CONSTRAINT "fk_report_notes__customer_id";
--> statement-breakpoint
ALTER TABLE "process_files" DROP CONSTRAINT "fk_process_files__run_id";
--> statement-breakpoint
ALTER TABLE "process_files" DROP CONSTRAINT "fk_process_files__uploaded_by";
--> statement-breakpoint
DROP INDEX "ix_operations__customer_id";--> statement-breakpoint
DROP INDEX "ix_record_reviews__organization_id";--> statement-breakpoint
DROP INDEX "ix_record_reviews__reviewed_by";--> statement-breakpoint
DROP INDEX "ix_report_notes__customer_id";--> statement-breakpoint
DROP INDEX "ix_process_files__organization_id";--> statement-breakpoint
DROP INDEX "ix_process_files__run_id_step_id";--> statement-breakpoint
DROP INDEX "ix_process_files__uploaded_by";--> statement-breakpoint
ALTER TABLE "operations" ADD CONSTRAINT "fk_operations__organization_id_customer_id" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."customers"("organization_id","id") ON DELETE SET NULL ("customer_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_reviews" ADD CONSTRAINT "fk_record_reviews__organization_id_operation_id" FOREIGN KEY ("organization_id","operation_id") REFERENCES "public"."operations"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_reviews" ADD CONSTRAINT "fk_record_reviews__organization_id_reviewed_by" FOREIGN KEY ("organization_id","reviewed_by") REFERENCES "public"."users"("organization_id","id") ON DELETE SET NULL ("reviewed_by") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_notes" ADD CONSTRAINT "fk_report_notes__organization_id_customer_id" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."customers"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_files" ADD CONSTRAINT "fk_process_files__organization_id_run_id" FOREIGN KEY ("organization_id","run_id") REFERENCES "public"."process_runs"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_files" ADD CONSTRAINT "fk_process_files__organization_id_uploaded_by" FOREIGN KEY ("organization_id","uploaded_by") REFERENCES "public"."users"("organization_id","id") ON DELETE SET NULL ("uploaded_by") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_record_reviews__organization_id_operation_id" ON "record_reviews" USING btree ("organization_id","operation_id");--> statement-breakpoint
CREATE INDEX "ix_record_reviews__organization_id_reviewed_by" ON "record_reviews" USING btree ("organization_id","reviewed_by");--> statement-breakpoint
CREATE INDEX "ix_process_files__organization_id_run_id_step_id" ON "process_files" USING btree ("organization_id","run_id","step_id");--> statement-breakpoint
CREATE INDEX "ix_process_files__organization_id_uploaded_by" ON "process_files" USING btree ("organization_id","uploaded_by");
