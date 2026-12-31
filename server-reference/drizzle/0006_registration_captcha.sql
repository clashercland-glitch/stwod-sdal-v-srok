CREATE TABLE `customer_registration_captcha` (
	`id` text PRIMARY KEY NOT NULL,
	`answer` integer NOT NULL,
	`scope` text NOT NULL,
	`expires_at` integer NOT NULL
);
