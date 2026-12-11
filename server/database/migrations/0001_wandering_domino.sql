CREATE TABLE `villa_images` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`villa_id` integer NOT NULL,
	`url` text NOT NULL,
	`alt` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`villa_id`) REFERENCES `villas`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `villa_images_villa_idx` ON `villa_images` (`villa_id`,`sort_order`);