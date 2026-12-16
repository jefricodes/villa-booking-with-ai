-- Normalize stored timestamps to ISO 8601 UTC and make ISO the column default.
CREATE TABLE `bookings_new` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`villa_id` integer NOT NULL,
	`guest_name` text NOT NULL,
	`guest_email` text NOT NULL,
	`guest_phone` text NOT NULL,
	`check_in` text NOT NULL,
	`check_out` text NOT NULL,
	`guests` integer DEFAULT 1 NOT NULL,
	`nights` integer NOT NULL,
	`total_price` integer NOT NULL,
	`status` text DEFAULT 'pending_payment' NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`payment_expires_at` text,
	`paid_at` text,
	FOREIGN KEY (`villa_id`) REFERENCES `villas`(`id`) ON UPDATE no action ON DELETE no action
);
INSERT INTO `bookings_new` (
	`id`, `code`, `villa_id`, `guest_name`, `guest_email`, `guest_phone`,
	`check_in`, `check_out`, `guests`, `nights`, `total_price`, `status`, `notes`,
	`created_at`, `payment_expires_at`, `paid_at`
)
SELECT
	`id`, `code`, `villa_id`, `guest_name`, `guest_email`, `guest_phone`,
	`check_in`, `check_out`, `guests`, `nights`, `total_price`, `status`, `notes`,
	CASE
		WHEN `created_at` LIKE '%Z' THEN `created_at`
		WHEN `created_at` LIKE '%T%' THEN `created_at` || 'Z'
		ELSE replace(`created_at`, ' ', 'T') || 'Z'
	END,
	CASE
		WHEN `payment_expires_at` IS NULL THEN NULL
		WHEN `payment_expires_at` LIKE '%Z' THEN `payment_expires_at`
		WHEN `payment_expires_at` LIKE '%T%' THEN `payment_expires_at` || 'Z'
		ELSE replace(`payment_expires_at`, ' ', 'T') || 'Z'
	END,
	CASE
		WHEN `paid_at` IS NULL THEN NULL
		WHEN `paid_at` LIKE '%Z' THEN `paid_at`
		WHEN `paid_at` LIKE '%T%' THEN `paid_at` || 'Z'
		ELSE replace(`paid_at`, ' ', 'T') || 'Z'
	END
FROM `bookings`;
DROP TABLE `bookings`;
ALTER TABLE `bookings_new` RENAME TO `bookings`;
CREATE UNIQUE INDEX `bookings_code_unique` ON `bookings` (`code`);
CREATE INDEX `bookings_villa_dates_idx` ON `bookings` (`villa_id`,`check_in`,`check_out`);
CREATE INDEX `bookings_status_idx` ON `bookings` (`status`);

CREATE TABLE `villa_images_new` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`villa_id` integer NOT NULL,
	`url` text NOT NULL,
	`alt` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`villa_id`) REFERENCES `villas`(`id`) ON UPDATE no action ON DELETE cascade
);
INSERT INTO `villa_images_new` (`id`, `villa_id`, `url`, `alt`, `sort_order`, `created_at`)
SELECT
	`id`, `villa_id`, `url`, `alt`, `sort_order`,
	CASE
		WHEN `created_at` LIKE '%Z' THEN `created_at`
		WHEN `created_at` LIKE '%T%' THEN `created_at` || 'Z'
		ELSE replace(`created_at`, ' ', 'T') || 'Z'
	END
FROM `villa_images`;
DROP TABLE `villa_images`;
ALTER TABLE `villa_images_new` RENAME TO `villa_images`;
CREATE INDEX `villa_images_villa_idx` ON `villa_images` (`villa_id`,`sort_order`);
