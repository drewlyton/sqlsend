CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`connection_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`sql` text NOT NULL,
	`template_id` text NOT NULL,
	`column_mapping` text NOT NULL,
	`required_variables` text NOT NULL,
	`schedule` text,
	`enabled` integer DEFAULT true NOT NULL,
	`max_retries` integer DEFAULT 3 NOT NULL,
	`max_rows` integer DEFAULT 10000 NOT NULL,
	`timeout_seconds` integer DEFAULT 3600 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE TABLE `providers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`config` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
