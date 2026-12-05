CREATE INDEX "ix_service_accounts__organization_id" ON "service_accounts" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "ix_operations__customer_id" ON "operations" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "ix_record_reviews__reviewed_by" ON "record_reviews" USING btree ("reviewed_by");--> statement-breakpoint
CREATE INDEX "ix_report_notes__customer_id" ON "report_notes" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "ix_process_files__uploaded_by" ON "process_files" USING btree ("uploaded_by");