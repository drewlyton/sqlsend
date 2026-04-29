CREATE TABLE `run_result_files` (
	`run_id` text PRIMARY KEY NOT NULL,
	`file_path` text NOT NULL,
	`row_count` integer NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`status` text NOT NULL,
	`trigger` text NOT NULL,
	`row_count` integer,
	`send_attempted` integer DEFAULT 0 NOT NULL,
	`send_succeeded` integer DEFAULT 0 NOT NULL,
	`send_failed` integer DEFAULT 0 NOT NULL,
	`error` text,
	`started_at` integer,
	`completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
