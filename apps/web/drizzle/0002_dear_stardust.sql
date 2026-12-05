CREATE TABLE `sync_state` (
	`owner_id` text NOT NULL,
	`resource` text NOT NULL,
	`period` text NOT NULL,
	`status` text NOT NULL,
	`count` integer,
	`upstream_status` integer,
	`error_message` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `resource`, `period`)
);
