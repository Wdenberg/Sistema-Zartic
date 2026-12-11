CREATE TABLE "legacy_id_map" (
	"organization_id" uuid NOT NULL,
	"entity" varchar(32) NOT NULL,
	"legacy_id" varchar(300) NOT NULL,
	"new_id" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_legacy_id_map" PRIMARY KEY("organization_id","entity","legacy_id"),
	CONSTRAINT "ck_legacy_id_map__entity" CHECK ("legacy_id_map"."entity" in ('organization','user','customer','operation','process_run','process_file','recruitment_selection'))
);
--> statement-breakpoint
ALTER TABLE "legacy_id_map" ADD CONSTRAINT "fk_legacy_id_map__organization_id" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;