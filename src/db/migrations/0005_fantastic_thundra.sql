CREATE TABLE `run_audience_files` (
	`run_id` text PRIMARY KEY NOT NULL,
	`file_path` text NOT NULL,
	`row_count` integer NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_at` integer NOT NULL
);
