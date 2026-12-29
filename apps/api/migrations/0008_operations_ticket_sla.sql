ALTER TABLE "operations" ADD COLUMN "stage" varchar(10);--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "first_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "sla_due" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "operations" ADD CONSTRAINT "ck_operations__stage" CHECK ("operations"."stage" in ('open','closed','cancelled'));