CREATE TABLE `record_reviews` (
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`record_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`payload` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `kind`, `record_id`)
);
--> statement-breakpoint
CREATE TABLE `report_notes` (
	`owner_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`payload` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `customer_id`, `start_date`, `end_date`)
);
