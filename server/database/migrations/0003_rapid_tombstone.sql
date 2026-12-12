CREATE TABLE `auth_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`sessions_valid_after` text DEFAULT '1970-01-01T00:00:00.000Z' NOT NULL
);
--> statement-breakpoint
INSERT INTO `auth_state` (`id`, `sessions_valid_after`) VALUES (1, '1970-01-01T00:00:00.000Z');
