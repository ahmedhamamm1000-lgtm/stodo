-- =============================================================================
-- موجة صوت — مخطط قاعدة بيانات MySQL الدائمة على InfinityFree
-- قم باستيراد هذا الملف عبر phpMyAdmin داخل قاعدة البيانات الخاصة بك.
-- =============================================================================

CREATE TABLE IF NOT EXISTS `media_files` (
  `id` VARCHAR(32) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `original_name` VARCHAR(512) NOT NULL,
  `filename` VARCHAR(255) NOT NULL,
  `size` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `mime_type` VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
  `media_type` ENUM('audio', 'video', 'image', 'document') NOT NULL DEFAULT 'audio',
  `uploaded_at` VARCHAR(64) NOT NULL,
  `source` ENUM('upload', 'url') NOT NULL DEFAULT 'upload',
  `source_url` TEXT NULL,
  `favorite` TINYINT(1) NOT NULL DEFAULT 0,
  `duration` INT UNSIGNED NULL,
  `notes` TEXT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_media_filename` (`filename`),
  KEY `idx_media_type` (`media_type`),
  KEY `idx_media_order` (`sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ai_memory` (
  `mem_key` VARCHAR(120) NOT NULL,
  `mem_value` LONGTEXT NOT NULL,
  `tags_json` TEXT NULL,
  `updated_at` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`mem_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `app_settings` (
  `setting_key` VARCHAR(100) NOT NULL,
  `setting_value` TEXT NOT NULL,
  `updated_at` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
