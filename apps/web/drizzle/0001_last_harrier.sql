CREATE TABLE `connection_secrets` (
	`owner_id` text NOT NULL,
	`provider` text NOT NULL,
	`sealed` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `provider`)
);
