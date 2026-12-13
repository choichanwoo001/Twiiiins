-- MySQL 8. Additive and repeatable migration for TWIIIINS Booking HQ & 3-tier role auth.
-- Safe to run multiple times without losing existing users, concerts, or contacts.

DELIMITER $$
DROP PROCEDURE IF EXISTS booking_add_column$$
CREATE PROCEDURE booking_add_column(
  IN table_name_arg VARCHAR(64),
  IN col_name_arg VARCHAR(64),
  IN col_def_arg TEXT
)
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name = table_name_arg
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = table_name_arg AND column_name = col_name_arg
  ) THEN
    SET @booking_ddl = CONCAT('ALTER TABLE `', table_name_arg, '` ADD COLUMN `', col_name_arg, '` ', col_def_arg);
    PREPARE booking_stmt FROM @booking_ddl;
    EXECUTE booking_stmt;
    DEALLOCATE PREPARE booking_stmt;
  END IF;
END$$
DELIMITER ;

-- 1. Extend existing users table; upgrade pre-existing admin accounts to SUPER_ADMIN when role column is first added.
SET @users_had_role := (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'role'
);

CALL booking_add_column('users', 'role', "VARCHAR(32) NOT NULL DEFAULT 'ADMIN'");
CALL booking_add_column('users', 'active', 'BOOLEAN NOT NULL DEFAULT TRUE');
CALL booking_add_column('users', 'last_login_at', 'TIMESTAMP NULL');

-- Only on initial migration (when role column did not exist yet), promote pre-existing accounts to SUPER_ADMIN.
SET @promote_sql := IF(@users_had_role = 0, "UPDATE `users` SET `role` = 'SUPER_ADMIN' WHERE `role` = 'ADMIN'", 'SELECT 1');
PREPARE promote_stmt FROM @promote_sql;
EXECUTE promote_stmt;
DEALLOCATE PREPARE promote_stmt;

-- 2. Extend existing admin_sessions for SUPER_ADMIN passwordless impersonation.
CALL booking_add_column('admin_sessions', 'impersonated_username', 'VARCHAR(100) NULL');

-- 3. Dedicated Booking HQ tables (completely isolated from public concerts / contacts).

CREATE TABLE IF NOT EXISTS `booking_days` (
  `date` DATE NOT NULL,
  `status` VARCHAR(40) NOT NULL DEFAULT 'Not specified',
  `availability` VARCHAR(80) NULL,
  `title` VARCHAR(255) NULL,
  `city` VARCHAR(160) NULL,
  `contact` VARCHAR(160) NULL,
  `notes` TEXT NULL,
  `festival` BOOLEAN NOT NULL DEFAULT FALSE,
  `private_event` BOOLEAN NOT NULL DEFAULT FALSE,
  `wedding` BOOLEAN NOT NULL DEFAULT FALSE,
  `fixed` BOOLEAN NOT NULL DEFAULT FALSE,
  `available` BOOLEAN NOT NULL DEFAULT FALSE,
  `version` BIGINT NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(100) NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`date`),
  INDEX `idx_booking_days_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_concerts` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `external_id` VARCHAR(80) NULL,
  `date` DATE NOT NULL,
  `end_date` DATE NULL,
  `title` VARCHAR(255) NOT NULL,
  `city` VARCHAR(160) NULL,
  `location_city` VARCHAR(120) NULL,
  `country` VARCHAR(80) NULL,
  `show_type` VARCHAR(80) NULL,
  `kind` VARCHAR(40) NOT NULL DEFAULT 'TWIIIINS',
  `notes` TEXT NULL,
  `needs_review` BOOLEAN NOT NULL DEFAULT FALSE,
  `version` BIGINT NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(100) NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_booking_concerts_date` (`date`),
  INDEX `idx_booking_concerts_kind` (`kind`),
  INDEX `idx_booking_concerts_external_id` (`external_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3.1 Additive columns on booking_concerts for Insights statistics (idempotent for existing DBs).
CALL booking_add_column('booking_concerts', 'location_city', 'VARCHAR(120) NULL');
CALL booking_add_column('booking_concerts', 'country', 'VARCHAR(80) NULL');
CALL booking_add_column('booking_concerts', 'show_type', 'VARCHAR(80) NULL');

DROP PROCEDURE booking_add_column;

CREATE TABLE IF NOT EXISTS `booking_tour_windows` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `external_id` VARCHAR(80) NULL,
  `month_label` VARCHAR(60) NULL,
  `dates` VARCHAR(120) NOT NULL,
  `status` VARCHAR(60) NOT NULL DEFAULT 'Tour open',
  `occasion` VARCHAR(255) NULL,
  `area` VARCHAR(180) NULL,
  `action` TEXT NULL,
  `version` BIGINT NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(100) NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_booking_windows_external_id` (`external_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_wishes` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `external_id` VARCHAR(80) NULL,
  `priority` VARCHAR(32) NOT NULL DEFAULT 'Medium',
  `name` VARCHAR(255) NOT NULL,
  `category` VARCHAR(120) NULL,
  `city` VARCHAR(160) NULL,
  `window_label` VARCHAR(120) NULL,
  `person` VARCHAR(160) NULL,
  `email` VARCHAR(255) NULL,
  `stage` VARCHAR(120) NULL,
  `contacted` BOOLEAN NOT NULL DEFAULT FALSE,
  `booked` BOOLEAN NOT NULL DEFAULT FALSE,
  `notes` TEXT NULL,
  `link` VARCHAR(500) NULL,
  `version` BIGINT NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(100) NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_booking_wishes_priority` (`priority`),
  INDEX `idx_booking_wishes_external_id` (`external_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_festival_leads` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `external_id` VARCHAR(80) NULL,
  `name` VARCHAR(255) NOT NULL,
  `dates` VARCHAR(120) NULL,
  `deadline` VARCHAR(120) NULL,
  `stage` VARCHAR(120) NULL,
  `city` VARCHAR(160) NULL,
  `notes` TEXT NULL,
  `followup` VARCHAR(255) NULL,
  `link` VARCHAR(500) NULL,
  `version` BIGINT NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(100) NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_booking_leads_external_id` (`external_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_venues` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `external_id` VARCHAR(80) NULL,
  `year_label` VARCHAR(40) NULL,
  `name` VARCHAR(255) NOT NULL,
  `city` VARCHAR(160) NULL,
  `previous_date` VARCHAR(120) NULL,
  `window_label` VARCHAR(120) NULL,
  `outreach` TEXT NULL,
  `source` VARCHAR(255) NULL,
  `version` BIGINT NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(100) NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_booking_venues_external_id` (`external_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_contacts` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `external_id` VARCHAR(80) NULL,
  `organization` VARCHAR(255) NOT NULL,
  `city` VARCHAR(160) NULL,
  `person` VARCHAR(160) NULL,
  `role` VARCHAR(160) NULL,
  `email` VARCHAR(255) NULL,
  `phone` VARCHAR(120) NULL,
  `notes` TEXT NULL,
  `reference` VARCHAR(255) NULL,
  `version` BIGINT NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(100) NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_booking_contacts_external_id` (`external_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_audit_logs` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `occurred_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `actor_username` VARCHAR(100) NOT NULL,
  `effective_username` VARCHAR(100) NOT NULL,
  `action` VARCHAR(40) NOT NULL,
  `entity_type` VARCHAR(60) NOT NULL,
  `entity_id` VARCHAR(100) NULL,
  `before_json` LONGTEXT NULL,
  `after_json` LONGTEXT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_booking_audit_occurred_at` (`occurred_at`),
  INDEX `idx_booking_audit_actor` (`actor_username`),
  INDEX `idx_booking_audit_entity` (`entity_type`, `entity_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Shared booking writes lock this row, including changes to previously empty dates.
CREATE TABLE IF NOT EXISTS booking_schedule_lock (
  id INT PRIMARY KEY
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS booking_notifications (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  recipient_id BIGINT NOT NULL,
  author VARCHAR(255) NOT NULL,
  occurred_at TIMESTAMP(6) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  title VARCHAR(255),
  previous_date DATE,
  previous_end DATE,
  start_date DATE NOT NULL,
  end_date DATE,
  status VARCHAR(40),
  changed_days INT NOT NULL DEFAULT 0,
  seen BIT NOT NULL DEFAULT b'0',
  INDEX idx_booking_inbox (recipient_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-user OAuth grants are excluded from Booking HQ exports and restores.
CREATE TABLE IF NOT EXISTS booking_google_unconfirmed (
  subject_hash VARCHAR(64) PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS booking_google_calendars (
  user_id BIGINT PRIMARY KEY,
  subject_hash VARCHAR(64) NOT NULL UNIQUE,
  email VARCHAR(255),
  encrypted_token TEXT,
  calendar_id VARCHAR(255),
  first_day DATE,
  snapshot_hash VARCHAR(255),
  synced_at TIMESTAMP(6) NULL,
  failure VARCHAR(255),
  version BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
