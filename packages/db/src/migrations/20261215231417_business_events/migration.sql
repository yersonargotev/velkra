CREATE TABLE `business_events` (
	`id` text PRIMARY KEY,
	`type` text NOT NULL,
	`domain` text NOT NULL,
	`payload` text NOT NULL,
	`corrects` text,
	`user_id` text NOT NULL,
	`device_id` text NOT NULL,
	`device_time` integer NOT NULL,
	`device_seq` integer NOT NULL,
	`authorized_by` text,
	`authorization_reason` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `business_events_device_seq` ON `business_events` (`device_id`,`device_seq`);--> statement-breakpoint
CREATE INDEX `business_events_type` ON `business_events` (`type`);