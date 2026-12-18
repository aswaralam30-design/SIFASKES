-- ============================================================================
-- SIFASKES - Skema Database Relasional MySQL / MariaDB (XAMPP)
-- Sistem Informasi Fasilitas Keselamatan Jalan
-- Kementerian Perhubungan - Direktorat Jenderal Perhubungan Darat
-- BPTD Kelas II Sulawesi Selatan
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `sifaskes`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `sifaskes`;

SET FOREIGN_KEY_CHECKS = 0;

-- 1. roles (Hanya 3 role resmi: super_admin, admin, teknisi)
CREATE TABLE IF NOT EXISTS `roles` (
  `id` TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` ENUM('super_admin', 'admin', 'teknisi') NOT NULL,
  `name` VARCHAR(64) NOT NULL,
  `description` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_roles_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. users (Tidak ada akun demo bawaan; dibuat melalui aktivasi awal Super Admin atau oleh Super Admin)
CREATE TABLE IF NOT EXISTS `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `role_id` TINYINT UNSIGNED NOT NULL,
  `username` VARCHAR(64) NOT NULL,
  `full_name` VARCHAR(120) NOT NULL,
  `nip` VARCHAR(32) NULL,
  `email` VARCHAR(120) NULL,
  `phone` VARCHAR(32) NULL,
  `photo_path` VARCHAR(255) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_login_at` DATETIME NULL,
  `created_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_username` (`username`),
  KEY `idx_users_role` (`role_id`),
  CONSTRAINT `fk_users_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. districts (24 Kabupaten/Kota Resmi di Provinsi Sulawesi Selatan)
CREATE TABLE IF NOT EXISTS `districts` (
  `id` SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(16) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `type` ENUM('Kabupaten', 'Kota') NOT NULL,
  `capital` VARCHAR(100) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_districts_code` (`code`),
  UNIQUE KEY `uq_districts_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. road_segment_sources
CREATE TABLE IF NOT EXISTS `road_segment_sources` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `source_name` VARCHAR(150) NOT NULL DEFAULT 'BBPJN Sulawesi Selatan',
  `source_type` ENUM('Ekspor Excel/CSV', 'Dokumen Resmi', 'Integrasi API Resmi') NOT NULL DEFAULT 'Ekspor Excel/CSV',
  `document_number` VARCHAR(120) NULL,
  `data_year` SMALLINT UNSIGNED NULL,
  `retrieval_date` DATE NULL,
  `api_endpoint` VARCHAR(255) NULL,
  `notes` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. road_segment_imports
CREATE TABLE IF NOT EXISTS `road_segment_imports` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `source_id` INT UNSIGNED NOT NULL,
  `file_name` VARCHAR(255) NULL,
  `document_number` VARCHAR(120) NULL,
  `data_year` SMALLINT UNSIGNED NULL,
  `retrieval_date` DATE NOT NULL,
  `total_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `inserted_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `updated_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `skipped_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `imported_by` INT UNSIGNED NOT NULL,
  `notes` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_rsi_source` FOREIGN KEY (`source_id`) REFERENCES `road_segment_sources` (`id`),
  CONSTRAINT `fk_rsi_user` FOREIGN KEY (`imported_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. road_segments (Master Ruas Jalan Nasional BBPJN Sulawesi Selatan)
CREATE TABLE IF NOT EXISTS `road_segments` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `segment_number` VARCHAR(64) NOT NULL,
  `segment_name` VARCHAR(200) NOT NULL,
  `district_id` SMALLINT UNSIGNED NULL,
  `district_name_raw` VARCHAR(150) NULL,
  `length_km` DECIMAL(10,3) NULL,
  `start_point` VARCHAR(150) NULL,
  `end_point` VARCHAR(150) NULL,
  `sta_start` VARCHAR(40) NULL,
  `sta_end` VARCHAR(40) NULL,
  `geometry_json` LONGTEXT NULL,
  `admin_notes` TEXT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `source_id` INT UNSIGNED NOT NULL,
  `import_id` INT UNSIGNED NULL,
  `source_name` VARCHAR(150) NOT NULL DEFAULT 'BBPJN Sulawesi Selatan',
  `source_document_number` VARCHAR(120) NULL,
  `data_year` SMALLINT UNSIGNED NULL,
  `retrieval_date` DATE NULL,
  `verification_status` ENUM('Terverifikasi', 'Menunggu Verifikasi', 'Perlu Pembaruan') NOT NULL DEFAULT 'Menunggu Verifikasi',
  `updated_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_road_segment_number` (`segment_number`),
  KEY `idx_road_district` (`district_id`),
  CONSTRAINT `fk_rs_district` FOREIGN KEY (`district_id`) REFERENCES `districts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_rs_source` FOREIGN KEY (`source_id`) REFERENCES `road_segment_sources` (`id`),
  CONSTRAINT `fk_rs_import` FOREIGN KEY (`import_id`) REFERENCES `road_segment_imports` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_rs_user` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Riwayat perubahan master ruas jalan
CREATE TABLE IF NOT EXISTS `road_segment_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `road_segment_id` INT UNSIGNED NOT NULL,
  `change_type` ENUM('Impor Awal', 'Pembaruan Data', 'Verifikasi', 'Nonaktif') NOT NULL,
  `previous_data_json` LONGTEXT NULL,
  `new_data_json` LONGTEXT NULL,
  `changed_by` INT UNSIGNED NULL,
  `changed_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_rsh_segment` FOREIGN KEY (`road_segment_id`) REFERENCES `road_segments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_rsh_user` FOREIGN KEY (`changed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. institutions (Kepemilikan, Pengelola, Penanggung Jawab Pemeliharaan)
CREATE TABLE IF NOT EXISTS `institutions` (
  `id` SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(150) NOT NULL,
  `category` ENUM('BPTD', 'BBPJN', 'Pemerintah Daerah', 'Instansi Lain') NOT NULL,
  `notes` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_institutions_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. locations
CREATE TABLE IF NOT EXISTS `locations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `district_id` SMALLINT UNSIGNED NOT NULL,
  `road_segment_id` INT UNSIGNED NULL,
  `location_name` VARCHAR(200) NOT NULL,
  `sta` VARCHAR(40) NULL,
  `latitude` DECIMAL(10,7) NULL,
  `longitude` DECIMAL(10,7) NULL,
  `address_detail` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_loc_district` (`district_id`),
  KEY `idx_loc_segment` (`road_segment_id`),
  CONSTRAINT `fk_loc_district` FOREIGN KEY (`district_id`) REFERENCES `districts` (`id`),
  CONSTRAINT `fk_loc_segment` FOREIGN KEY (`road_segment_id`) REFERENCES `road_segments` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. schools (Untuk ZoSS)
CREATE TABLE IF NOT EXISTS `schools` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `district_id` SMALLINT UNSIGNED NOT NULL,
  `school_name` VARCHAR(180) NOT NULL,
  `education_level` VARCHAR(32) NULL,
  `npsn` VARCHAR(32) NULL,
  `address` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_school_district` FOREIGN KEY (`district_id`) REFERENCES `districts` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. facility_categories (13 Kategori Baku Perlengkapan Keselamatan Jalan)
CREATE TABLE IF NOT EXISTS `facility_categories` (
  `id` SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(40) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `module_key` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_fac_cat_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10b. facility_subcategories (Subkategori Baku per Kategori)
CREATE TABLE IF NOT EXISTS `facility_subcategories` (
  `id` SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category_id` SMALLINT UNSIGNED NOT NULL,
  `code` VARCHAR(60) NOT NULL,
  `name` VARCHAR(140) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_fac_subcat_code` (`code`),
  KEY `idx_fac_subcat_cat` (`category_id`),
  CONSTRAINT `fk_fac_subcat_cat` FOREIGN KEY (`category_id`) REFERENCES `facility_categories` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. facilities (Tabel Induk Inventarisasi Fasilitas Keselamatan Jalan)
CREATE TABLE IF NOT EXISTS `facilities` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `inventory_code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(200) NOT NULL,
  `category_id` SMALLINT UNSIGNED NOT NULL,
  `subcategory_id` SMALLINT UNSIGNED NULL,
  `location_id` INT UNSIGNED NOT NULL,
  `province` VARCHAR(100) NOT NULL DEFAULT 'Sulawesi Selatan',
  `district_id` SMALLINT UNSIGNED NOT NULL,
  `subdistrict` VARCHAR(120) NULL,
  `road_segment_id` INT UNSIGNED NULL,
  `road_verification_status` ENUM('Terverifikasi', 'Belum Terverifikasi') NOT NULL DEFAULT 'Terverifikasi',
  `sta` VARCHAR(40) NULL,
  `latitude` DECIMAL(10,7) NULL,
  `longitude` DECIMAL(10,7) NULL,
  `procurement_year` SMALLINT UNSIGNED NULL,
  `installation_year` SMALLINT UNSIGNED NULL,
  `unit_count` INT UNSIGNED NOT NULL DEFAULT 1,
  `unit_label` VARCHAR(32) NULL DEFAULT 'Unit',
  `brand_model` VARCHAR(160) NULL,
  `technical_specs` TEXT NULL,
  `condition_status` ENUM('Baik', 'Rusak Ringan', 'Rusak Sedang', 'Rusak Berat', 'Hilang', 'Belum Disurvei', 'Rusak ringan', 'Rusak sedang', 'Rusak berat', 'Tidak berfungsi', 'Belum diperiksa') NOT NULL DEFAULT 'Baik',
  `operational_status` ENUM('Berfungsi Normal', 'Berfungsi Sebagian', 'Tidak Berfungsi', 'Dalam Perbaikan', 'Belum Dioperasikan') NOT NULL DEFAULT 'Berfungsi Normal',
  `last_inspection_date` DATE NULL,
  `surveyor_name` VARCHAR(120) NULL,
  `duplicate_flag_note` TEXT NULL,
  -- Atribut Kepemilikan dan Kewenangan
  `asset_owner_id` SMALLINT UNSIGNED NOT NULL,
  `managing_institution_id` SMALLINT UNSIGNED NOT NULL,
  `maintenance_institution_id` SMALLINT UNSIGNED NOT NULL,
  `bptd_authority_status` ENUM('Kewenangan Penuh BPTD', 'Kewenangan Bersama', 'Bukan Kewenangan BPTD / Pemantauan') NOT NULL DEFAULT 'Kewenangan Penuh BPTD',
  `budget_source` VARCHAR(120) NULL,
  `asset_control_status` ENUM('Aset Milik BPTD', 'Aset Milik BBPJN', 'Aset Milik Pemerintah Daerah', 'Aset Milik Instansi Lain', 'Hanya Dipantau / Diinventarisasi BPTD') NOT NULL DEFAULT 'Aset Milik BPTD',
  `inventory_status` ENUM('Terdata', 'Dalam Pemutakhiran', 'Belum Lengkap') NOT NULL DEFAULT 'Terdata',
  `verification_status` ENUM('Terverifikasi', 'Belum Diverifikasi', 'Perlu Verifikasi', 'Perlu Perbaikan Data') NOT NULL DEFAULT 'Belum Diverifikasi',
  `verified_by` INT UNSIGNED NULL,
  `verified_at` DATETIME NULL,
  `notes` TEXT NULL,
  `created_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_facilities_code` (`inventory_code`),
  KEY `idx_fac_cat` (`category_id`),
  KEY `idx_fac_subcat` (`subcategory_id`),
  KEY `idx_fac_dist` (`district_id`),
  KEY `idx_fac_road` (`road_segment_id`),
  CONSTRAINT `fk_fac_cat` FOREIGN KEY (`category_id`) REFERENCES `facility_categories` (`id`),
  CONSTRAINT `fk_fac_subcat` FOREIGN KEY (`subcategory_id`) REFERENCES `facility_subcategories` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_fac_loc` FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`),
  CONSTRAINT `fk_fac_dist` FOREIGN KEY (`district_id`) REFERENCES `districts` (`id`),
  CONSTRAINT `fk_fac_road` FOREIGN KEY (`road_segment_id`) REFERENCES `road_segments` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_fac_owner` FOREIGN KEY (`asset_owner_id`) REFERENCES `institutions` (`id`),
  CONSTRAINT `fk_fac_mgr` FOREIGN KEY (`managing_institution_id`) REFERENCES `institutions` (`id`),
  CONSTRAINT `fk_fac_maint` FOREIGN KEY (`maintenance_institution_id`) REFERENCES `institutions` (`id`),
  CONSTRAINT `fk_fac_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_fac_verifier` FOREIGN KEY (`verified_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11b. facility_history (Riwayat Perubahan, Pemeriksaan, dan Pemeliharaan Aset)
CREATE TABLE IF NOT EXISTS `facility_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_id` INT UNSIGNED NOT NULL,
  `event_type` VARCHAR(64) NOT NULL,
  `summary` VARCHAR(255) NOT NULL,
  `previous_data_json` LONGTEXT NULL,
  `new_data_json` LONGTEXT NULL,
  `changed_by` INT UNSIGNED NULL,
  `changed_by_name` VARCHAR(120) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_fh_fac` (`facility_id`),
  CONSTRAINT `fk_fh_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fh_user` FOREIGN KEY (`changed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. traffic_lights (Modul APILL)
CREATE TABLE IF NOT EXISTS `traffic_lights` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_id` INT UNSIGNED NOT NULL,
  `intersection_name` VARCHAR(180) NOT NULL,
  `intersection_type` VARCHAR(40) NULL DEFAULT 'Bersinyal',
  `intersection_legs` TINYINT UNSIGNED NULL,
  `pole_count` SMALLINT UNSIGNED NULL,
  `lamp_count` SMALLINT UNSIGNED NULL,
  `controller_type` VARCHAR(80) NULL,
  `controller_brand_model` VARCHAR(120) NULL,
  `phase_count` TINYINT UNSIGNED NULL,
  `cycle_time_sec` SMALLINT UNSIGNED NULL,
  `phase_durations_json` LONGTEXT NULL,
  `timing_mode` VARCHAR(64) NULL,
  `installation_year` SMALLINT UNSIGNED NULL,
  `physical_condition` VARCHAR(64) NULL,
  `electrical_condition` VARCHAR(64) NULL,
  `network_condition` VARCHAR(64) NULL,
  `operational_status` ENUM('Beroperasi Normal', 'Beroperasi Sebagian', 'Mati / Tidak Berfungsi', 'Belum Diperiksa') NOT NULL DEFAULT 'Belum Diperiksa',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_tl_facility` (`facility_id`),
  CONSTRAINT `fk_tl_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. atcs_locations
CREATE TABLE IF NOT EXISTS `atcs_locations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_id` INT UNSIGNED NOT NULL,
  `location_name` VARCHAR(180) NOT NULL,
  `intersection_legs` TINYINT UNSIGNED NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_atcs_loc_facility` (`facility_id`),
  CONSTRAINT `fk_atcs_loc_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. atcs_devices
CREATE TABLE IF NOT EXISTS `atcs_devices` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `atcs_location_id` INT UNSIGNED NOT NULL,
  `device_type` ENUM('Kamera PTZ', 'Kamera Fixed', 'CCTV', 'Controller Lampu Lalu Lintas', 'Network Switch', 'Router', 'Radio Komunikasi', 'Server', 'UPS', 'Monitor Video Wall', 'Perangkat Jaringan Lainnya') NOT NULL,
  `brand` VARCHAR(80) NULL,
  `model` VARCHAR(100) NULL,
  `serial_number` VARCHAR(100) NULL,
  `installation_year` SMALLINT UNSIGNED NULL,
  `condition_status` ENUM('Baik', 'Rusak ringan', 'Rusak sedang', 'Rusak berat', 'Tidak berfungsi', 'Belum diperiksa') NOT NULL DEFAULT 'Belum diperiksa',
  `operational_status` VARCHAR(64) NULL,
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_atcs_dev_loc` FOREIGN KEY (`atcs_location_id`) REFERENCES `atcs_locations` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 15. cctv_cameras (Status koneksi nyata, terhubung ke simpang APILL bersistem ATCS / SEMI ATCS)
CREATE TABLE IF NOT EXISTS `cctv_cameras` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_id` INT UNSIGNED NOT NULL,
  `atcs_location_id` INT UNSIGNED NULL,
  `apill_facility_id` INT UNSIGNED NULL,
  `camera_name` VARCHAR(150) NOT NULL,
  `ip_address` VARCHAR(45) NULL,
  `nvr_name` VARCHAR(100) NULL,
  `channel_number` VARCHAR(32) NULL,
  `rtsp_endpoint` VARCHAR(255) NULL,
  `connection_status` ENUM('Belum Terhubung / Offline', 'Terhubung (Terverifikasi Protokol)', 'Gangguan Koneksi') NOT NULL DEFAULT 'Belum Terhubung / Offline',
  `camera_condition` ENUM('Baik', 'Rusak ringan', 'Rusak sedang', 'Rusak berat', 'Tidak berfungsi', 'Belum diperiksa') NOT NULL DEFAULT 'Belum diperiksa',
  `outage_history` TEXT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_cctv_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cctv_atcs` FOREIGN KEY (`atcs_location_id`) REFERENCES `atcs_locations` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_cctv_apill` FOREIGN KEY (`apill_facility_id`) REFERENCES `facilities` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 16. zoss_locations
CREATE TABLE IF NOT EXISTS `zoss_locations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_id` INT UNSIGNED NOT NULL,
  `school_id` INT UNSIGNED NULL,
  `school_name` VARCHAR(180) NOT NULL,
  `road_name` VARCHAR(180) NOT NULL,
  `construction_year` SMALLINT UNSIGNED NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_zoss_facility` (`facility_id`),
  CONSTRAINT `fk_zoss_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_zoss_school` FOREIGN KEY (`school_id`) REFERENCES `schools` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `zoss_facility_items` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `zoss_location_id` INT UNSIGNED NOT NULL,
  `item_type` VARCHAR(100) NOT NULL,
  `quantity` INT UNSIGNED NULL,
  `unit` VARCHAR(32) NULL,
  `condition_status` ENUM('Baik', 'Rusak ringan', 'Rusak sedang', 'Rusak berat', 'Tidak berfungsi', 'Belum diperiksa') NOT NULL DEFAULT 'Belum diperiksa',
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_zoss_item_loc` FOREIGN KEY (`zoss_location_id`) REFERENCES `zoss_locations` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17. conventional_pju (PJU Konvensional PLN)
CREATE TABLE IF NOT EXISTS `conventional_pju` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_id` INT UNSIGNED NOT NULL,
  `pju_code` VARCHAR(64) NOT NULL,
  `installation_year` SMALLINT UNSIGNED NULL,
  `pole_count` INT UNSIGNED NULL,
  `lit_road_length_m` DECIMAL(10,2) NULL,
  `pole_spacing_m` DECIMAL(6,2) NULL,
  `pole_height_m` DECIMAL(5,2) NULL,
  `pole_type` VARCHAR(80) NULL,
  `pole_condition` VARCHAR(64) NULL,
  `operational_status` ENUM('Menyala Normal', 'Menyala Sebagian', 'Mati Total', 'Dalam Perbaikan', 'Belum Diperiksa') NOT NULL DEFAULT 'Belum Diperiksa',
  `power_source_condition` VARCHAR(64) NULL,
  `operating_hours_info` VARCHAR(100) NULL,
  `electricity_cost_info` VARCHAR(120) NULL,
  `last_inspection_date` DATE NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_conv_pju_facility` (`facility_id`),
  UNIQUE KEY `uq_conv_pju_code` (`pju_code`),
  CONSTRAINT `fk_cpju_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 18. conventional_pju_panels
CREATE TABLE IF NOT EXISTS `conventional_pju_panels` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `conventional_pju_id` INT UNSIGNED NOT NULL,
  `pln_customer_id` VARCHAR(64) NULL,
  `installed_power_va` INT UNSIGNED NULL,
  `nominal_voltage` VARCHAR(32) NULL,
  `phase_system` ENUM('1 Fasa', '3 Fasa', 'Belum Tersedia') NULL,
  `distribution_panel` VARCHAR(100) NULL,
  `mcb_type_capacity` VARCHAR(80) NULL,
  `cable_type_size` VARCHAR(80) NULL,
  `grounding_system` VARCHAR(80) NULL,
  `protection_system` VARCHAR(80) NULL,
  `control_system` ENUM('Timer', 'Photocell', 'Manual', 'Otomatis', 'Belum Tersedia') NULL,
  `panel_condition` VARCHAR(64) NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_cpjup_pju` FOREIGN KEY (`conventional_pju_id`) REFERENCES `conventional_pju` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 19. conventional_pju_lamps
CREATE TABLE IF NOT EXISTS `conventional_pju_lamps` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `conventional_pju_id` INT UNSIGNED NOT NULL,
  `lamp_type` ENUM('LED', 'SON-T', 'Mercury', 'Lainnya', 'Belum Tersedia') NULL,
  `brand_type` VARCHAR(120) NULL,
  `lamp_power_watt` DECIMAL(8,2) NULL,
  `lamps_per_pole` TINYINT UNSIGNED NULL,
  `armature_condition` VARCHAR(64) NULL,
  `driver_ballast_condition` VARCHAR(64) NULL,
  `reflector_cover_condition` VARCHAR(64) NULL,
  `lighting_status` ENUM('Menyala', 'Mati', 'Berkedip / Redup', 'Belum Diperiksa') NOT NULL DEFAULT 'Belum Diperiksa',
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_cpjul_pju` FOREIGN KEY (`conventional_pju_id`) REFERENCES `conventional_pju` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 20. solar_pju (PJU Tenaga Surya)
CREATE TABLE IF NOT EXISTS `solar_pju` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_id` INT UNSIGNED NOT NULL,
  `pju_code` VARCHAR(64) NOT NULL,
  `installation_year` SMALLINT UNSIGNED NULL,
  `unit_count` INT UNSIGNED NULL,
  `pole_spacing_m` DECIMAL(6,2) NULL,
  `pole_height_m` DECIMAL(5,2) NULL,
  `pole_type` VARCHAR(80) NULL,
  `pole_condition` VARCHAR(64) NULL,
  `operational_status` ENUM('Menyala Normal', 'Menyala Sebagian', 'Mati Total', 'Dalam Perbaikan', 'Belum Diperiksa') NOT NULL DEFAULT 'Belum Diperiksa',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_solar_pju_facility` (`facility_id`),
  UNIQUE KEY `uq_solar_pju_code` (`pju_code`),
  CONSTRAINT `fk_spju_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 21. solar_pju_panels
CREATE TABLE IF NOT EXISTS `solar_pju_panels` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `solar_pju_id` INT UNSIGNED NOT NULL,
  `panel_type` VARCHAR(80) NULL,
  `brand_model` VARCHAR(120) NULL,
  `capacity_wp` DECIMAL(8,2) NULL,
  `panel_count` SMALLINT UNSIGNED NULL,
  `voltage_current_info` VARCHAR(80) NULL,
  `orientation_direction` VARCHAR(64) NULL,
  `tilt_angle_deg` DECIMAL(5,2) NULL,
  `surface_condition` VARCHAR(64) NULL,
  `cable_connector_condition` VARCHAR(64) NULL,
  `mounting_condition` VARCHAR(64) NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_spjup_pju` FOREIGN KEY (`solar_pju_id`) REFERENCES `solar_pju` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 22. solar_pju_batteries
CREATE TABLE IF NOT EXISTS `solar_pju_batteries` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `solar_pju_id` INT UNSIGNED NOT NULL,
  `battery_type` ENUM('Lithium', 'LiFePO4', 'VRLA', 'GEL', 'Lainnya', 'Belum Tersedia') NULL,
  `brand_model` VARCHAR(120) NULL,
  `voltage_v` DECIMAL(6,2) NULL,
  `capacity_ah` DECIMAL(8,2) NULL,
  `capacity_wh` DECIMAL(10,2) NULL,
  `installation_year` SMALLINT UNSIGNED NULL,
  `battery_condition` VARCHAR(64) NULL,
  `charging_status` VARCHAR(64) NULL,
  `terminal_condition` VARCHAR(64) NULL,
  `replacement_history` TEXT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_spjub_pju` FOREIGN KEY (`solar_pju_id`) REFERENCES `solar_pju` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 23. solar_pju_controllers
CREATE TABLE IF NOT EXISTS `solar_pju_controllers` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `solar_pju_id` INT UNSIGNED NOT NULL,
  `controller_type` ENUM('MPPT', 'PWM', 'Lainnya', 'Belum Tersedia') NULL,
  `brand_model` VARCHAR(120) NULL,
  `system_voltage_v` DECIMAL(6,2) NULL,
  `current_capacity_a` DECIMAL(6,2) NULL,
  `charging_status` VARCHAR(64) NULL,
  `controller_condition` VARCHAR(64) NULL,
  `fault_history` TEXT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_spjuc_pju` FOREIGN KEY (`solar_pju_id`) REFERENCES `solar_pju` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 24. solar_pju_lamps
CREATE TABLE IF NOT EXISTS `solar_pju_lamps` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `solar_pju_id` INT UNSIGNED NOT NULL,
  `led_type` VARCHAR(80) NULL,
  `brand_model` VARCHAR(120) NULL,
  `lamp_power_watt` DECIMAL(8,2) NULL,
  `lamp_count` SMALLINT UNSIGNED NULL,
  `on_schedule` VARCHAR(64) NULL,
  `nightly_duration_hours` DECIMAL(5,2) NULL,
  `auto_control_system` VARCHAR(80) NULL,
  `light_sensor` VARCHAR(64) NULL,
  `motion_sensor` VARCHAR(64) NULL,
  `battery_autonomy_hours` DECIMAL(6,2) NULL,
  `lighting_status` ENUM('Menyala', 'Mati', 'Redup', 'Belum Diperiksa') NOT NULL DEFAULT 'Belum Diperiksa',
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_spjul_pju` FOREIGN KEY (`solar_pju_id`) REFERENCES `solar_pju` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 25. inspections
CREATE TABLE IF NOT EXISTS `inspections` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `inspection_code` VARCHAR(64) NOT NULL,
  `facility_id` INT UNSIGNED NOT NULL,
  `inspection_date` DATE NOT NULL,
  `inspector_id` INT UNSIGNED NULL,
  `inspector_name` VARCHAR(120) NOT NULL,
  `physical_condition` VARCHAR(64) NOT NULL,
  `technical_condition` VARCHAR(120) NULL,
  `operational_status` VARCHAR(80) NOT NULL,
  `damage_type` VARCHAR(150) NULL,
  `damage_level` VARCHAR(80) NULL,
  `follow_up_recommendation` TEXT NULL,
  `notes` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_inspection_code` (`inspection_code`),
  CONSTRAINT `fk_insp_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_insp_user` FOREIGN KEY (`inspector_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 26. damages
CREATE TABLE IF NOT EXISTS `damages` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `report_number` VARCHAR(64) NOT NULL,
  `report_date` DATE NOT NULL,
  `facility_id` INT UNSIGNED NOT NULL,
  `damage_location` VARCHAR(200) NOT NULL,
  `damage_type` VARCHAR(150) NULL,
  `description` TEXT NOT NULL,
  `cause` TEXT NULL,
  `priority` ENUM('Darurat', 'Tinggi', 'Sedang', 'Rendah') NOT NULL DEFAULT 'Sedang',
  `handling_recommendation` TEXT NULL,
  `follow_up_status` ENUM('Menunggu', 'Dijadwalkan', 'Dalam proses', 'Selesai', 'Ditunda', 'Tidak dapat dilaksanakan') NOT NULL DEFAULT 'Menunggu',
  `reported_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_damage_report_no` (`report_number`),
  CONSTRAINT `fk_dmg_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_dmg_user` FOREIGN KEY (`reported_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `damage_status_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `damage_id` INT UNSIGNED NOT NULL,
  `previous_status` VARCHAR(64) NULL,
  `new_status` VARCHAR(64) NOT NULL,
  `changed_by` INT UNSIGNED NULL,
  `changed_by_name` VARCHAR(120) NULL,
  `notes` TEXT NULL,
  `changed_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_dsh_damage` FOREIGN KEY (`damage_id`) REFERENCES `damages` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_dsh_user` FOREIGN KEY (`changed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 27. maintenance_activities
CREATE TABLE IF NOT EXISTS `maintenance_activities` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `work_number` VARCHAR(64) NOT NULL,
  `facility_id` INT UNSIGNED NOT NULL,
  `damage_id` INT UNSIGNED NULL,
  `work_location` VARCHAR(200) NOT NULL,
  `work_type` ENUM('Pemeriksaan Rutin', 'Pemeliharaan Berkala', 'Perbaikan', 'Penggantian Komponen') NOT NULL,
  `start_date` DATE NULL,
  `target_date` DATE NULL,
  `completion_date` DATE NULL,
  `technician_id` INT UNSIGNED NULL,
  `technician_name` VARCHAR(120) NULL,
  `work_description` TEXT NOT NULL,
  `condition_before` VARCHAR(64) NULL,
  `damage_type` VARCHAR(150) NULL,
  `condition_after` VARCHAR(64) NULL,
  `total_cost` DECIMAL(15,2) NULL,
  `work_result` TEXT NULL,
  `status` ENUM('Menunggu', 'Dijadwalkan', 'Dalam proses', 'Selesai', 'Ditunda', 'Tidak dapat dilaksanakan') NOT NULL DEFAULT 'Menunggu',
  `created_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_maint_work_no` (`work_number`),
  CONSTRAINT `fk_maint_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_maint_damage` FOREIGN KEY (`damage_id`) REFERENCES `damages` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_maint_tech` FOREIGN KEY (`technician_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_maint_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 28. maintenance_details (Material dan komponen yang digunakan)
CREATE TABLE IF NOT EXISTS `maintenance_details` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `maintenance_id` INT UNSIGNED NOT NULL,
  `material_name` VARCHAR(150) NOT NULL,
  `specification` VARCHAR(150) NULL,
  `quantity` DECIMAL(10,2) NOT NULL DEFAULT 1,
  `unit` VARCHAR(32) NOT NULL DEFAULT 'Unit',
  `unit_cost` DECIMAL(15,2) NULL,
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_md_maint` FOREIGN KEY (`maintenance_id`) REFERENCES `maintenance_activities` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 29. maintenance_schedules
CREATE TABLE IF NOT EXISTS `maintenance_schedules` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `schedule_code` VARCHAR(64) NOT NULL,
  `facility_id` INT UNSIGNED NOT NULL,
  `schedule_type` ENUM('Pemeriksaan Rutin', 'Pemeliharaan Berkala', 'Jadwal Perbaikan') NOT NULL,
  `planned_date` DATE NOT NULL,
  `due_date` DATE NULL,
  `assigned_to` INT UNSIGNED NULL,
  `status` ENUM('Terjadwal', 'Dalam proses', 'Selesai', 'Terlewati', 'Dibatalkan') NOT NULL DEFAULT 'Terjadwal',
  `notes` TEXT NULL,
  `created_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_sched_code` (`schedule_code`),
  CONSTRAINT `fk_sched_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sched_user` FOREIGN KEY (`assigned_to`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 30. photos
CREATE TABLE IF NOT EXISTS `photos` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `entity_type` ENUM('facility', 'inspection', 'damage', 'maintenance', 'zoss', 'pju') NOT NULL,
  `entity_id` INT UNSIGNED NOT NULL,
  `photo_category` ENUM('Kondisi Lapangan', 'Pemeriksaan', 'Kerusakan', 'Sebelum Perbaikan', 'Sesudah Perbaikan') NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `file_path` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(64) NOT NULL,
  `file_size` INT UNSIGNED NOT NULL,
  `caption` VARCHAR(255) NULL,
  `taken_date` DATE NULL,
  `uploaded_by` INT UNSIGNED NULL,
  `uploader_name` VARCHAR(120) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_photo_entity` (`entity_type`, `entity_id`),
  CONSTRAINT `fk_photo_user` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 31. documents
CREATE TABLE IF NOT EXISTS `documents` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `entity_type` VARCHAR(40) NOT NULL,
  `entity_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `file_path` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(100) NOT NULL,
  `file_size` INT UNSIGNED NOT NULL,
  `document_date` DATE NULL,
  `uploaded_by` INT UNSIGNED NULL,
  `uploader_name` VARCHAR(120) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_doc_user` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 32. audit_logs
CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NULL,
  `username` VARCHAR(64) NULL,
  `activity_type` VARCHAR(80) NOT NULL,
  `entity_type` VARCHAR(64) NULL,
  `entity_id` VARCHAR(64) NULL,
  `summary` VARCHAR(255) NOT NULL,
  `details_json` LONGTEXT NULL,
  `ip_address` VARCHAR(45) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_time` (`created_at`),
  CONSTRAINT `fk_audit_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 33. backups
CREATE TABLE IF NOT EXISTS `backups` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `backup_code` VARCHAR(64) NOT NULL,
  `backup_type` ENUM('Database', 'Foto & Dokumen', 'Paket Lengkap') NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `file_size` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `storage_note` VARCHAR(255) NULL,
  `created_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_backup_code` (`backup_code`),
  CONSTRAINT `fk_backup_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 34. login_rate_limits (Penyimpanan pembatas percobaan login per IP & username)
CREATE TABLE IF NOT EXISTS `login_rate_limits` (
  `rate_key` VARCHAR(128) NOT NULL,
  `failures_json` TEXT NOT NULL,
  `blocked_until` BIGINT NOT NULL DEFAULT 0,
  `updated_at` BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (`rate_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 35. file_download_tokens (Token sekali pakai berumur pendek <= 60 detik untuk unduhan file/foto)
CREATE TABLE IF NOT EXISTS `file_download_tokens` (
  `token_hash` CHAR(64) NOT NULL,
  `user_id` INT UNSIGNED NOT NULL,
  `target_path` VARCHAR(255) NOT NULL,
  `expires_at` BIGINT NOT NULL,
  `used_at` BIGINT NULL,
  PRIMARY KEY (`token_hash`),
  KEY `idx_fdt_expires` (`expires_at`),
  CONSTRAINT `fk_fdt_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 36. schema_migrations (Riwayat migrasi skema bernomor)
CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `version` INT UNSIGNED NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `applied_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- ============================================================================
-- DATA REFERENSI RESMI (TANPA DATA OPERASIONAL FIKTIF & TANPA AKUN DEMO)
-- ============================================================================

INSERT IGNORE INTO `roles` (`code`, `name`, `description`) VALUES
('super_admin', 'Super Admin', 'Mengelola seluruh konfigurasi aplikasi, akun pengguna, master data, dan backup/pemulihan.'),
('admin', 'Admin', 'Mengelola data fasilitas keselamatan jalan, verifikasi data, laporan, jadwal pemeliharaan, dan analisis.'),
('teknisi', 'Teknisi', 'Melaksanakan pekerjaan pemeliharaan, perbaikan teknis, penggantian material, dan foto sebelum/sesudah.');

INSERT IGNORE INTO `districts` (`code`, `name`, `type`, `capital`) VALUES
('7301', 'Kabupaten Kepulauan Selayar', 'Kabupaten', 'Benteng'),
('7302', 'Kabupaten Bulukumba', 'Kabupaten', 'Ujung Bulu'),
('7303', 'Kabupaten Bantaeng', 'Kabupaten', 'Bantaeng'),
('7304', 'Kabupaten Jeneponto', 'Kabupaten', 'Bontosunggu'),
('7305', 'Kabupaten Takalar', 'Kabupaten', 'Pattallassang'),
('7306', 'Kabupaten Gowa', 'Kabupaten', 'Sungguminasa'),
('7307', 'Kabupaten Sinjai', 'Kabupaten', 'Sinjai'),
('7308', 'Kabupaten Maros', 'Kabupaten', 'Turikale'),
('7309', 'Kabupaten Pangkajene dan Kepulauan', 'Kabupaten', 'Pangkajene'),
('7310', 'Kabupaten Barru', 'Kabupaten', 'Barru'),
('7311', 'Kabupaten Bone', 'Kabupaten', 'Watampone'),
('7312', 'Kabupaten Soppeng', 'Kabupaten', 'Watansoppeng'),
('7313', 'Kabupaten Wajo', 'Kabupaten', 'Sengkang'),
('7314', 'Kabupaten Sidenreng Rappang', 'Kabupaten', 'Pangkajene Sidenreng'),
('7315', 'Kabupaten Pinrang', 'Kabupaten', 'Pinrang'),
('7316', 'Kabupaten Enrekang', 'Kabupaten', 'Enrekang'),
('7317', 'Kabupaten Luwu', 'Kabupaten', 'Belopa'),
('7318', 'Kabupaten Tana Toraja', 'Kabupaten', 'Makale'),
('7322', 'Kabupaten Luwu Utara', 'Kabupaten', 'Masamba'),
('7324', 'Kabupaten Luwu Timur', 'Kabupaten', 'Malili'),
('7326', 'Kabupaten Toraja Utara', 'Kabupaten', 'Rantepao'),
('7371', 'Kota Makassar', 'Kota', 'Makassar'),
('7372', 'Kota Parepare', 'Kota', 'Parepare'),
('7373', 'Kota Palopo', 'Kota', 'Palopo');

INSERT IGNORE INTO `facility_categories` (`code`, `name`, `module_key`) VALUES
('RAMBU', 'Rambu Lalu Lintas', 'general'),
('MARKA', 'Marka Jalan', 'general'),
('APILL', 'Alat Pemberi Isyarat Lalu Lintas (APILL)', 'apill'),
('PJU_PLN', 'PJU Konvensional', 'pju_conventional'),
('PJU_SOLAR', 'PJU Tenaga Surya', 'pju_solar'),
('WARNING_LIGHT_PLN', 'Warning Light Konvensional', 'general'),
('WARNING_LIGHT_SOLAR', 'Warning Light Tenaga Surya', 'general'),
('GUARDRAIL', 'Alat Pengaman Pengguna Jalan', 'general'),
('ZOSS', 'Fasilitas Zona Selamat Sekolah (ZoSS)', 'zoss'),
('CCTV', 'CCTV Lalu Lintas', 'cctv'),
('LRK', 'Lokasi Rawan Kecelakaan (LRK)', 'general'),
('LAINNYA', 'Fasilitas Pendukung Keselamatan Jalan Lainnya', 'general');

INSERT IGNORE INTO `facility_subcategories` (`category_id`, `code`, `name`)
SELECT c.id, s.code, s.name
FROM (
  SELECT 'RAMBU' AS cat_code, 'RAMBU_PERINGATAN' AS code, 'Rambu Peringatan' AS name
  UNION ALL SELECT 'RAMBU', 'RAMBU_LARANGAN', 'Rambu Larangan'
  UNION ALL SELECT 'RAMBU', 'RAMBU_PERINTAH', 'Rambu Perintah'
  UNION ALL SELECT 'RAMBU', 'RAMBU_PETUNJUK', 'Rambu Petunjuk'
  UNION ALL SELECT 'RAMBU', 'RAMBU_TAMBAHAN', 'Papan Tambahan / RPPJ'
  UNION ALL SELECT 'RAMBU', 'RAMBU_ELEKTRONIK', 'Rambu Elektronik / VMS'
  UNION ALL SELECT 'MARKA', 'MARKA_MEMBUJUR', 'Marka Garis Membujur'
  UNION ALL SELECT 'MARKA', 'MARKA_MELINTANG', 'Marka Melintang / Zebra Cross'
  UNION ALL SELECT 'MARKA', 'MARKA_LAMBANG', 'Marka Lambang / Panah / Tulisan'
  UNION ALL SELECT 'MARKA', 'MARKA_PAKU_JALAN', 'Paku Jalan / Road Stud'
  UNION ALL SELECT 'MARKA', 'MARKA_ZONA', 'Marka Pengarah / Chevron'
  UNION ALL SELECT 'APILL', 'APILL_3_KAKI', 'APILL Simpang 3 Kaki'
  UNION ALL SELECT 'APILL', 'APILL_4_KAKI', 'APILL Simpang 4 Kaki'
  UNION ALL SELECT 'APILL', 'APILL_MULTI_KAKI', 'APILL Simpang >4 Kaki / Bundaran'
  UNION ALL SELECT 'APILL', 'APILL_PELICAN', 'Pelican Crossing (Penyeberangan Pejalan Kaki)'
  UNION ALL SELECT 'PJU_PLN', 'PJU_PLN_TUNGGAL', 'PJU Tiang Tunggal (PLN)'
  UNION ALL SELECT 'PJU_PLN', 'PJU_PLN_GANDA', 'PJU Tiang Ganda / Median (PLN)'
  UNION ALL SELECT 'PJU_PLN', 'PJU_PLN_HIGHMAST', 'PJU Tiang Tinggi / High Mast (PLN)'
  UNION ALL SELECT 'PJU_PLN', 'PJU_PLN_PANEL', 'Panel KWh Meter & Distribusi PJU PLN'
  UNION ALL SELECT 'PJU_SOLAR', 'PJU_SOLAR_ALL_IN_ONE', 'PJUTS All-in-One'
  UNION ALL SELECT 'PJU_SOLAR', 'PJU_SOLAR_TWO_IN_ONE', 'PJUTS Two-in-One'
  UNION ALL SELECT 'PJU_SOLAR', 'PJU_SOLAR_KONV', 'PJUTS Konvensional (Panel & Box Baterai Terpisah)'
  UNION ALL SELECT 'PJU_SOLAR', 'PJU_SOLAR_GANDA', 'PJUTS Tiang Ganda / Median'
  UNION ALL SELECT 'WARNING_LIGHT_PLN', 'WL_PLN_1_ASPEK', 'Warning Light Konvensional 1 Aspek'
  UNION ALL SELECT 'WARNING_LIGHT_PLN', 'WL_PLN_2_ASPEK', 'Warning Light Konvensional 2 Aspek'
  UNION ALL SELECT 'WARNING_LIGHT_PLN', 'WL_PLN_TIANG_GANDA', 'Warning Light Konvensional Tiang Ganda / Cantilever'
  UNION ALL SELECT 'WARNING_LIGHT_SOLAR', 'WL_SOLAR_1_ASPEK', 'Warning Light Tenaga Surya 1 Aspek'
  UNION ALL SELECT 'WARNING_LIGHT_SOLAR', 'WL_SOLAR_2_ASPEK', 'Warning Light Tenaga Surya 2 Aspek'
  UNION ALL SELECT 'WARNING_LIGHT_SOLAR', 'WL_SOLAR_PORTABEL', 'Warning Light Tenaga Surya Portabel / Peringatan Dini'
  UNION ALL SELECT 'GUARDRAIL', 'PG_GUARDRAIL', 'Pagar Pengaman Jalan (Guardrail Baja)'
  UNION ALL SELECT 'GUARDRAIL', 'PG_DELINEATOR', 'Delineator / Patok Pengarah Jalan'
  UNION ALL SELECT 'GUARDRAIL', 'PG_PATOK_TIKUNGAN', 'Patok Tikungan / Reflektif'
  UNION ALL SELECT 'GUARDRAIL', 'PG_CERMIN_TIKUNGAN', 'Cermin Tikungan (Convex Mirror)'
  UNION ALL SELECT 'GUARDRAIL', 'PG_BARRIER', 'Traffic Barrier / Concrete Barrier / Crash Cushion'
  UNION ALL SELECT 'ZOSS', 'ZOSS_SD', 'ZoSS Kawasan SD / MI'
  UNION ALL SELECT 'ZOSS', 'ZOSS_SMP', 'ZoSS Kawasan SMP / MTs'
  UNION ALL SELECT 'ZOSS', 'ZOSS_SMA', 'ZoSS Kawasan SMA / SMK / MA'
  UNION ALL SELECT 'ZOSS', 'ZOSS_TERPADU', 'ZoSS Kawasan Pendidikan Terpadu'
  UNION ALL SELECT 'CCTV', 'CCTV_PTZ', 'Kamera CCTV PTZ (Pan-Tilt-Zoom)'
  UNION ALL SELECT 'CCTV', 'CCTV_FIXED', 'Kamera CCTV Fixed / Bullet / Dome'
  UNION ALL SELECT 'CCTV', 'CCTV_ANALITIK', 'Kamera CCTV Analitik / ANPR'
  UNION ALL SELECT 'LRK', 'LRK_BLACKSPOT', 'Titik Blackspot Kecelakaan Lalu Lintas'
  UNION ALL SELECT 'LRK', 'LRK_TIKUNGAN', 'Segmen Tikungan Tajam / Jarak Pandang Terbatas'
  UNION ALL SELECT 'LRK', 'LRK_TANJAKAN', 'Segmen Tanjakan / Turunan Curam'
  UNION ALL SELECT 'LRK', 'LRK_KONFLIK', 'Simpang / Akses Rawan Konflik Lalu Lintas'
  UNION ALL SELECT 'LAINNYA', 'LAIN_RUMBLE_STRIP', 'Pita Penggaduh (Rumble Strip)'
  UNION ALL SELECT 'LAINNYA', 'LAIN_SPEED_HUMP', 'Pembatas Kecepatan (Speed Hump / Speed Bump)'
  UNION ALL SELECT 'LAINNYA', 'LAIN_PAGAR_PEJALAN', 'Pagar Pengaman Pejalan Kaki'
  UNION ALL SELECT 'LAINNYA', 'LAIN_LAINNYA', 'Perlengkapan Pendukung Keselamatan Lainnya'
) s
INNER JOIN `facility_categories` c ON c.code = s.cat_code;

INSERT IGNORE INTO `institutions` (`code`, `name`, `category`, `notes`) VALUES
('BPTD_SULSEL', 'BPTD Kelas II Sulawesi Selatan', 'BPTD', 'Direktorat Jenderal Perhubungan Darat Kementerian Perhubungan'),
('BBPJN_SULSEL', 'BBPJN Sulawesi Selatan', 'BBPJN', 'Balai Besar Pelaksanaan Jalan Nasional Sulawesi Selatan'),
('DISHUB_PROV', 'Dinas Perhubungan Provinsi Sulawesi Selatan', 'Pemerintah Daerah', 'Perangkat Daerah Provinsi'),
('PEMDA_KABKOTA', 'Pemerintah Kabupaten / Kota', 'Pemerintah Daerah', 'Dinas Perhubungan / Pemerintah Daerah Setempat'),
('INSTANSI_LAIN', 'Instansi / Pihak Lainnya', 'Instansi Lain', 'Pengelola selain BPTD, BBPJN, dan Pemda');

INSERT IGNORE INTO `road_segment_sources` (`source_name`, `source_type`, `notes`) VALUES
('BBPJN Sulawesi Selatan', 'Ekspor Excel/CSV', 'Sumber utama data master ruas jalan nasional di wilayah kerja Sulawesi Selatan.');

-- DATA 182 RUAS JALAN NASIONAL PROVINSI SULAWESI SELATAN (TANPA KELAS JALAN)
INSERT IGNORE INTO `road_segments` (`segment_number`, `segment_name`, `district_id`, `district_name_raw`, `length_km`, `admin_notes`, `is_active`, `source_id`, `source_name`, `source_document_number`, `verification_status`)
SELECT v.segment_number, v.segment_name, d.id, d.name, v.length_km, v.admin_notes, 1, s.id, 'BBPJN Sulawesi Selatan', 'Daftar Ruas Jalan Nasional Provinsi Sulawesi Selatan', 'Terverifikasi'
FROM (
  SELECT '001' AS segment_number, 'BTS. PROV. SULBAR - BTS. KOTA PINRANG' AS segment_name, NULL AS district_code, 43.43 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '001 11 K' AS segment_number, 'JLN. HASANUDDIN (PINRANG)' AS segment_name, '7315' AS district_code, 0.92 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '001 12 K' AS segment_number, 'JLN. A. YANI (PINRANG)' AS segment_name, '7315' AS district_code, 2.77 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '002' AS segment_number, 'BTS. KOTA PINRANG - BTS. KOTA PARE PARE' AS segment_name, NULL AS district_code, 20.09 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '002 11 K' AS segment_number, 'JLN. SUDIRMAN (PINRANG)' AS segment_name, '7315' AS district_code, 2.88 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '002 12 K' AS segment_number, 'JLN. ANDI ARSAD (PARE-PARE)' AS segment_name, '7372' AS district_code, 2.89 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '002 13 K' AS segment_number, 'JLN. LASINRANG (PARE-PARE)' AS segment_name, '7372' AS district_code, 0.86 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '002 14 K' AS segment_number, 'JLN. SULTAN HASANUDDIN (PARE-PARE)' AS segment_name, '7372' AS district_code, 0.67 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '002 15 K' AS segment_number, 'JLN. BASO DAENG PATOMPO (PARE-PARE)' AS segment_name, '7372' AS district_code, 0.10 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '003' AS segment_number, 'JLN. LINGKAR PARE-PARE' AS segment_name, '7372' AS district_code, 12.38 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '004' AS segment_number, 'BTS. KOTA PARE PARE - BTS. KOTABARRU' AS segment_name, NULL AS district_code, 44.26 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '004 11 K' AS segment_number, 'JLN. BAUMASSEPE (PARE-PARE)' AS segment_name, '7372' AS district_code, 6.56 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '005' AS segment_number, 'BTS. KOTA BARRU - PAKKAE' AS segment_name, '7310' AS district_code, 5.63 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '005 11 K' AS segment_number, 'JLN. HASANUDDIN (BARRU)' AS segment_name, '7310' AS district_code, 3.66 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '005 12 K' AS segment_number, 'JLN. BAUMASSEPE (BARRU)' AS segment_name, '7310' AS district_code, 2.60 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '005 13 K' AS segment_number, 'JLN. JEND. (PURN.) H. A. MATTALATTA (AKSES PEL. GARONGKONG)' AS segment_name, '7310' AS district_code, 2.21 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '006' AS segment_number, 'PAKKAE - BTS. KAB. PANGKEP' AS segment_name, NULL AS district_code, 8.81 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '007' AS segment_number, 'BTS. KAB. BARRU - BTS. KOTA PANGKAJENE K.' AS segment_name, NULL AS district_code, 31.84 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '007 11 K' AS segment_number, 'JLN. KEMAKMURAN (PANGKAJENE)' AS segment_name, '7309' AS district_code, 1.15 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '008' AS segment_number, 'BTS. KOTA PANGKAJENE K. - BTS. KAB. MAROS' AS segment_name, NULL AS district_code, 4.92 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '008 11 K' AS segment_number, 'JLN. HASANUDDIN (PANGKAJENE)' AS segment_name, '7309' AS district_code, 3.83 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '009' AS segment_number, 'BTS. KAB. PANGKEP - BTS. KOTA MAROS' AS segment_name, NULL AS district_code, 10.21 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '009 11 K' AS segment_number, 'JLN. SAMRATULANGI (MAROS)' AS segment_name, '7308' AS district_code, 3.49 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010' AS segment_number, 'BTS. KOTA MAROS - BTS. KOTA MAKASSAR' AS segment_name, NULL AS district_code, 4.81 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 11 K' AS segment_number, 'JLN. SUDIRMAN (MAROS)' AS segment_name, '7308' AS district_code, 5.00 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 12 K' AS segment_number, 'JLN. PERINTIS KEMERDEKAAN (MAKASSAR)' AS segment_name, '7371' AS district_code, 12.46 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 13 K' AS segment_number, 'JLN. URIP SUMOHARDJO (MAKASSAR)' AS segment_name, '7371' AS district_code, 4.93 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 14 K' AS segment_number, 'JLN. G. BAWAKARAENG (MAKASSAR)' AS segment_name, '7371' AS district_code, 0.70 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 15 K' AS segment_number, 'JLN. MESJID RAYA (MAKASSAR)' AS segment_name, '7371' AS district_code, 1.05 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 16 K' AS segment_number, 'JLN. BULU SARAUNG (MAKASSAR)' AS segment_name, '7371' AS district_code, 0.66 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 17 K' AS segment_number, 'JLN. A. YANI (MAKASSAR)' AS segment_name, '7371' AS district_code, 0.73 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 18 K' AS segment_number, 'JLN. RIBURANE (MAKASSAR)' AS segment_name, '7371' AS district_code, 0.25 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 19 K' AS segment_number, 'JLN. NUSANTARA (MAKASSAR)' AS segment_name, '7371' AS district_code, 1.94 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '010 1A K' AS segment_number, 'AKSES TERMINAL (TIPE A) DAYA (MAKASSAR)' AS segment_name, '7371' AS district_code, 0.55 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '011 11 K' AS segment_number, 'JLN. VETERAN UTARA (MAKASSAR)' AS segment_name, '7371' AS district_code, 0.45 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '011 13 K' AS segment_number, 'JLN. SULTAN ALAUDIN (MAKASSAR)' AS segment_name, '7371' AS district_code, 2.21 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '011 14 K' AS segment_number, 'JLN. A.P. PETTARANI (MAKASSAR)' AS segment_name, '7371' AS district_code, 4.30 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '011 16 K' AS segment_number, 'JLN. HASANUDIN (SUNGGUMINASA)' AS segment_name, '7306' AS district_code, 1.77 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '011 17 K' AS segment_number, 'JLN. ANDI MALONBASANG (SUNGGUMINASA)' AS segment_name, '7306' AS district_code, 0.81 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '011 18 K' AS segment_number, 'JLN. WAHID HASIM (SUNGGUMINASA)' AS segment_name, '7306' AS district_code, 1.14 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '011 19 K' AS segment_number, 'JLN. USMAN SALENGKE (SUNGGUMINASA)' AS segment_name, '7306' AS district_code, 0.95 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '012' AS segment_number, 'BTS. KOTA SUNGGUMINASA - BTS. KAB. TAKALAR' AS segment_name, NULL AS district_code, 18.27 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '014' AS segment_number, 'BTS. KAB. GOWA - BTS. KOTA TAKALAR' AS segment_name, NULL AS district_code, 5.99 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '014 11 K' AS segment_number, 'JLN. DIPONEGORO (TAKALAR)' AS segment_name, '7305' AS district_code, 1.44 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '014 12 K' AS segment_number, 'JLN. SUDIRMAN (TAKALAR)' AS segment_name, '7305' AS district_code, 2.24 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '014 13 K' AS segment_number, 'JLN. KEMAKMURAN (TAKALAR)' AS segment_name, '7305' AS district_code, 0.42 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '015 1' AS segment_number, 'BTS. KOTA TAKALAR - BTS. KAB. TAKALAR/BTS. KAB. JENEPONTO' AS segment_name, NULL AS district_code, 11.44 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '015 2' AS segment_number, 'BTS. KAB. TAKALAR/BTS. KAB. JENEPONTO - BTS. KOTA JENEPONTO' AS segment_name, NULL AS district_code, 34.27 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '015 11 K' AS segment_number, 'JLN. A. YANI (TAKALAR)' AS segment_name, '7305' AS district_code, 1.80 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '015 12 K' AS segment_number, 'JLN. LANTO DAENG PASEWANG (JENEPONTO)' AS segment_name, '7304' AS district_code, 4.48 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '015 14 K' AS segment_number, 'JLN. PELITA (JENEPONTO)' AS segment_name, '7304' AS district_code, 1.12 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '016 1' AS segment_number, 'BTS. KOTA JENEPONTO - BTS. KAB. JENEPONTO/BTS. KAB. BANTAENG' AS segment_name, NULL AS district_code, 20.27 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '016 2' AS segment_number, 'BTS. KAB. JENEPONTO/BTS. KAB. BANTAENG - BTS. KOTA BANTAENG' AS segment_name, NULL AS district_code, 5.07 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '016 11 K' AS segment_number, 'JLN. PAHLAWAN (JENEPONTO)' AS segment_name, '7304' AS district_code, 2.72 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '016 13 K' AS segment_number, 'JLN. PAHLAWAN (BANTAENG)' AS segment_name, '7303' AS district_code, 2.01 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '016 14 K' AS segment_number, 'JLN. RAYA LAMTO (BANTAENG)' AS segment_name, '7303' AS district_code, 1.20 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '016 15 K' AS segment_number, 'JLN. DR. SAMRATULANGI (BANTAENG)' AS segment_name, '7303' AS district_code, 1.65 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '017 1' AS segment_number, 'BTS. KOTA BANTAENG - BTS. KAB. BANTAENG/BTS. KAB. BULUKUMBA' AS segment_name, NULL AS district_code, 16.41 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '017 2' AS segment_number, 'BTS. KAB. BANTAENG/BTS. KAB. BULUKUMBA - BTS. KOTA BULUKUMBA' AS segment_name, NULL AS district_code, 9.35 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '017 22 K' AS segment_number, 'JLN. MANNAPPIANG (BANTAENG)' AS segment_name, '7303' AS district_code, 1.06 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '017 23 K' AS segment_number, 'JLN. SULTAN HASANUDDIN (BULUKUMBA)' AS segment_name, '7302' AS district_code, 1.29 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '017 24 K' AS segment_number, 'JLN. SOEKARNO (BULUKUMBA)' AS segment_name, '7302' AS district_code, 0.20 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '017 25 K' AS segment_number, 'JLN. MOH. HATTA (BULUKUMBA)' AS segment_name, '7302' AS district_code, 0.60 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '017 26 K' AS segment_number, 'JLN. SULTAN DAENG RAJA (BULUKUMBA)' AS segment_name, '7302' AS district_code, 0.18 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '017 27 K' AS segment_number, 'JLN. SUDIRMAN (BULUKUMBA)' AS segment_name, '7302' AS district_code, 0.85 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '018 1' AS segment_number, 'BTS. KOTA BULUKUMBA - TANETE' AS segment_name, NULL AS district_code, 25.29 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '018 2' AS segment_number, 'TANETE - BTS. KAB. SINJAI' AS segment_name, NULL AS district_code, 6.72 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '018 12 K' AS segment_number, 'JLN. BUNG TOMO (BULUKUMBA)' AS segment_name, '7302' AS district_code, 0.37 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '018 13 K' AS segment_number, 'JLN. JEND. A. YANI (BULUKUMBA)' AS segment_name, '7302' AS district_code, 0.78 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '018 14 K' AS segment_number, 'JLN. KUSUMA BANGSA (BULUKUMBA)' AS segment_name, '7302' AS district_code, 1.40 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '018 15 K' AS segment_number, 'JLN. PAHLAWAN (BULUKUMBA)' AS segment_name, '7302' AS district_code, 2.16 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '019' AS segment_number, 'BTS. KAB. SINJAI - TONDONG' AS segment_name, '7307' AS district_code, 24.72 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '020' AS segment_number, 'TONDONG - BTS. KOTA SINJAI' AS segment_name, '7307' AS district_code, 2.85 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '020 11 K' AS segment_number, 'JLN. PERSATUAN RAYA (SINJAI)' AS segment_name, '7307' AS district_code, 5.14 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '021' AS segment_number, 'BTS. KAB. SINJAI - BAJO' AS segment_name, NULL AS district_code, 0.63 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '021 11 K' AS segment_number, 'JLN. A. PETTARANI (SINJAI)' AS segment_name, '7307' AS district_code, 0.69 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '021 12 K' AS segment_number, 'JLN. PETTA PUNGGAWAE (SINJAI)' AS segment_name, '7307' AS district_code, 2.40 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '022' AS segment_number, 'BAJO - ARASOE (KM. 260)' AS segment_name, '7311' AS district_code, 35.38 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '023' AS segment_number, 'ARASOE (KM. 260) - BTS. KOTA WATAMPONE' AS segment_name, '7311' AS district_code, 31.89 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '023 11 K' AS segment_number, 'JLN. GATOT SUBROTO (WATAMPONE)' AS segment_name, '7311' AS district_code, 4.72 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '024' AS segment_number, 'WATAMPONE - PELABUHAN BAJOE' AS segment_name, '7311' AS district_code, 0.10 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '024 12 K' AS segment_number, 'JLN. YOS SUDARSO (WATAMPONE)' AS segment_name, '7311' AS district_code, 2.75 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '025' AS segment_number, 'BTS. KOTA WATAMPONE - POMPANUA' AS segment_name, '7311' AS district_code, 42.36 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '025 12 K' AS segment_number, 'JLN. URIP SUMOHARJO (WATAMPONE)' AS segment_name, '7311' AS district_code, 4.02 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '026 1' AS segment_number, 'POMPANUA - BTS. KAB. WAJO/BTS. KAB. BONE' AS segment_name, NULL AS district_code, 1.17 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '026 2' AS segment_number, 'BTS. KAB. WAJO/BTS. KAB. BONE - ULUGALUNG (TAMPANGENG)' AS segment_name, NULL AS district_code, 12.84 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '027' AS segment_number, 'JLN. BOSOWA UTARA (SENGKANG) (ULUGALUNG/TAMPANGENG - BTS. KOTA SENGKANG)' AS segment_name, '7313' AS district_code, 2.22 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '027 12 K' AS segment_number, 'JLN. SULTAN HASNUDDIN (SENGKANG)' AS segment_name, '7313' AS district_code, 1.49 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '027 13 K' AS segment_number, 'JLN. MONGINSIDI (SENGKANG)' AS segment_name, '7313' AS district_code, 0.60 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '027 14 K' AS segment_number, 'JLN. AP. PETTARANI (SENGKANG)' AS segment_name, '7313' AS district_code, 0.63 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '027 15 K' AS segment_number, 'JLN. A. TANDJUNG (SENGKANG)' AS segment_name, '7313' AS district_code, 0.37 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '027 16 K' AS segment_number, 'JLN. PALLAWA RUKKA (SENGKANG)' AS segment_name, '7313' AS district_code, 0.39 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '027 17 K' AS segment_number, 'JLN. MESJID RAYA (SENGKANG)' AS segment_name, '7313' AS district_code, 0.30 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '027 18 K' AS segment_number, 'JLN. PUANG RI MAGGALANTUNG (SENGKANG)' AS segment_name, '7313' AS district_code, 0.21 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '028' AS segment_number, 'BTS. KOTA SENGKANG - IMPA IMPA' AS segment_name, '7313' AS district_code, 0.24 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '028 11 K' AS segment_number, 'JLN. SUDIRMAN (SENGKANG)' AS segment_name, '7313' AS district_code, 0.67 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '028 12 K' AS segment_number, 'JLN. ANDI NINNONG (SENGKANG)' AS segment_name, '7313' AS district_code, 0.99 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '028 13 K' AS segment_number, 'JLN. SUPRATMAN (SENGKANG)' AS segment_name, '7313' AS district_code, 0.60 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '028 14 K' AS segment_number, 'JLN. BUDI UTOMO (SENGKANG)' AS segment_name, '7313' AS district_code, 1.15 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '028 16 K' AS segment_number, 'JLN. JEND. ACHMAD YANI (SENGKANG)' AS segment_name, '7313' AS district_code, 0.53 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '028 17 K' AS segment_number, 'JLN. MALINGKAAN (SENGKANG)' AS segment_name, '7313' AS district_code, 1.72 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '029' AS segment_number, 'IMPA IMPA - TARUMPAKKAE' AS segment_name, '7313' AS district_code, 28.48 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '030' AS segment_number, 'TARUMPAKKAE - BTS. KAB. LUWU/BTS. KAB. WAJO' AS segment_name, NULL AS district_code, 51.23 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '031' AS segment_number, 'BTS. KAB. WAJO/BTS. KAB. LUWU - BTS. KOTA BELOPA' AS segment_name, NULL AS district_code, 32.80 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '031 11 K' AS segment_number, 'JLN. TOPOKA (BELOPA)' AS segment_name, '7317' AS district_code, 7.57 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '032' AS segment_number, 'BTS. KOTA BELOPA - BTS. KOTA PALOPO' AS segment_name, NULL AS district_code, 41.22 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '032 11 K' AS segment_number, 'JLN. JENDERAL SUDIRMAN (PALOPO)' AS segment_name, '7373' AS district_code, 7.39 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '032 12 K' AS segment_number, 'JLN. ANDI DJEMMA (PALOPO)' AS segment_name, '7373' AS district_code, 2.33 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '033' AS segment_number, 'BTS. KOTA PALOPO - BTS. KAB. LUWU UTARA' AS segment_name, NULL AS district_code, 31.23 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '033 11 K' AS segment_number, 'JLN. HASANUDDIN (PALOPO)' AS segment_name, '7373' AS district_code, 0.29 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '033 12 K' AS segment_number, 'JLN. SAMRATULANGI (PALOPO)' AS segment_name, '7373' AS district_code, 3.38 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '034' AS segment_number, 'BTS. KAB. LUWU - MASAMBA' AS segment_name, NULL AS district_code, 29.45 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '035' AS segment_number, 'MASAMBA - BTS. KAB. LUWU TIMUR' AS segment_name, NULL AS district_code, 41.35 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '036' AS segment_number, 'BTS. KAB. LUWU UTARA - WOTU' AS segment_name, NULL AS district_code, 23.62 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '037' AS segment_number, 'WOTU - TARENGGE' AS segment_name, '7324' AS district_code, 3.71 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '038' AS segment_number, 'TARENGGE - BTS. KOTA MALILI' AS segment_name, '7324' AS district_code, 38.37 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '038 11 K' AS segment_number, 'JLN. POROS MALILI' AS segment_name, '7324' AS district_code, 3.21 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '038 12 K' AS segment_number, 'JLN. SAMRATULANGI (MALILI)' AS segment_name, '7324' AS district_code, 2.18 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '039' AS segment_number, 'MALILI - BTS. PROV. SULTRA' AS segment_name, '7324' AS district_code, 32.59 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '040' AS segment_number, 'KAYULANGI (KM.550) - BTS. PROV. SULTENG' AS segment_name, '7324' AS district_code, 39.88 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '041' AS segment_number, 'KAYULANGI (KM.550) - TARENGGE' AS segment_name, '7324' AS district_code, 28.84 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '042' AS segment_number, 'JALAN POROS PALOPO - PALOPO (KM 348)' AS segment_name, NULL AS district_code, 18.16 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '042 11 K' AS segment_number, 'JLN. JENDERAL AHMAD YANI (PALOPO)' AS segment_name, '7373' AS district_code, 0.56 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '042 12 K' AS segment_number, 'JLN. VETERAN (PALOPO)' AS segment_name, '7373' AS district_code, 0.64 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '042 13 K' AS segment_number, 'JLN. LASAKTIA RADJA (PALOPO)' AS segment_name, '7373' AS district_code, 1.49 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 1' AS segment_number, 'PALOPO (KM 348) - BTS. KOTA PALOPO' AS segment_name, NULL AS district_code, 16.70 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 2' AS segment_number, 'BTS. KAB. TORAJA UTARA/ BTS. KOTA PALOPO - BTS. KOTA RANTEPAO' AS segment_name, NULL AS district_code, 22.20 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 3' AS segment_number, 'JLN. DIPONEGORO (RANTEPAO)' AS segment_name, '7326' AS district_code, 1.15 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 4' AS segment_number, 'JLN. AHMAD YANI (RANTEPAO)' AS segment_name, '7326' AS district_code, 0.68 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 5' AS segment_number, 'JLN. PONGTIKU (RANTEPAO)' AS segment_name, '7326' AS district_code, 1.15 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 6' AS segment_number, 'BTS. KOTA RANTEPAO - BTS. KAB. TATOR/ BTS. KAB. TORAJA UTARA' AS segment_name, NULL AS district_code, 6.30 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 7' AS segment_number, 'BTS. KAB. TATOR/ BTS. KAB. TORAJA UTARA - BTS. KOTA MAKALE' AS segment_name, NULL AS district_code, 6.07 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 11 K' AS segment_number, 'JLN. PONTIKU (MAKALE)' AS segment_name, '7318' AS district_code, 2.88 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '043 12 K' AS segment_number, 'JLN. NUSANTARA (MAKALE)' AS segment_name, '7318' AS district_code, 1.15 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '044' AS segment_number, 'SE''SENG - BTS. PROV. SULBAR' AS segment_name, NULL AS district_code, 24.50 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '045' AS segment_number, 'MAKALE - SE''SENG' AS segment_name, NULL AS district_code, 28.60 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '046' AS segment_number, 'BTS. KOTA MAKALE - BTS. KAB. ENREKANG' AS segment_name, NULL AS district_code, 29.74 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '046 11 K' AS segment_number, 'JLN. MERDEKA (MAKALE)' AS segment_name, '7318' AS district_code, 0.32 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '046 12 K' AS segment_number, 'JLN. HASANUDDIN (ENREKANG)' AS segment_name, '7316' AS district_code, 1.70 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '047' AS segment_number, 'BTS. KAB. TATOR - ENREKANG' AS segment_name, NULL AS district_code, 43.42 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '048' AS segment_number, 'ENREKANG - BTS. KAB. SIDRAP' AS segment_name, NULL AS district_code, 37.19 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '048 11 K' AS segment_number, 'JLN. COKROAMINOTO (ENREKANG)' AS segment_name, '7316' AS district_code, 0.36 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '048 12 K' AS segment_number, 'JLN. SUDIRMAN (ENREKANG)' AS segment_name, '7316' AS district_code, 3.08 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '049' AS segment_number, 'BTS. KAB. ENREKANG - RAPPANG' AS segment_name, NULL AS district_code, 7.88 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '050' AS segment_number, 'RAPPANG - BANGKAE' AS segment_name, NULL AS district_code, 11.74 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '051' AS segment_number, 'BANGKAE - BTS. KOTA PARE PARE' AS segment_name, NULL AS district_code, 13.46 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '051 11 K' AS segment_number, 'JLN. A. YANI (PARE-PARE)' AS segment_name, '7372' AS district_code, 7.31 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '051 12 K' AS segment_number, 'JLN. KARAENG BURANE (PARE-PARE)' AS segment_name, '7372' AS district_code, 0.38 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '052' AS segment_number, 'BANGKAE - PANGKAJENE SIDRAP' AS segment_name, NULL AS district_code, 3.62 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '052 11 K' AS segment_number, 'JLN. SUDIRMAN (SIDENRENG)' AS segment_name, '7314' AS district_code, 3.80 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '053' AS segment_number, 'PANGKAJENE SIDRAP - KALOLA (BTS. KAB. WAJO)' AS segment_name, NULL AS district_code, 27.68 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '053 11 K' AS segment_number, 'JLN. HASANUDDIN (SIDENRENG)' AS segment_name, '7314' AS district_code, 0.49 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '054' AS segment_number, 'KALOLA (BTS. KAB. PANGKAJENE S.) - ANABANUA' AS segment_name, NULL AS district_code, 6.38 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '055' AS segment_number, 'ANABANUA - TARUMPAKKAE' AS segment_name, '7313' AS district_code, 17.22 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '056' AS segment_number, 'BTS. KOTA MAROS - BTS. KAB. BONE' AS segment_name, NULL AS district_code, 62.25 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '056 11 K' AS segment_number, 'JLN. LANTO DAENG PASEWANG (MAROS)' AS segment_name, '7308' AS district_code, 0.36 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '056 12 K' AS segment_number, 'JLN. A. YANI (MAROS)' AS segment_name, '7308' AS district_code, 0.26 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '056 13 K' AS segment_number, 'JLN. SULTAN HASANUDDIN (MAROS)' AS segment_name, '7308' AS district_code, 0.48 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '056 14 K' AS segment_number, 'JLN. MAKMUR DAENG SITAKKA (MAROS)' AS segment_name, '7308' AS district_code, 2.36 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '057' AS segment_number, 'BTS KAB. MAROS - UJUNG LAMURU' AS segment_name, NULL AS district_code, 24.22 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '058' AS segment_number, 'UJUNG LAMURU - BTS. KOTA WATAMPONE (VIA TARETA)' AS segment_name, NULL AS district_code, 64.14 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '058 31 K' AS segment_number, 'JLN. MT. HARYONO (WATAMPONE)' AS segment_name, '7311' AS district_code, 7.46 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '059 1' AS segment_number, 'BTS. KOTA BULUKUMBA - TANABERU' AS segment_name, '7302' AS district_code, 17.27 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '059 2' AS segment_number, 'TANABERU - BIRA' AS segment_name, '7302' AS district_code, 16.78 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '059 11 K' AS segment_number, 'JLN. DATO TIRO (BULUKUMBA)' AS segment_name, '7302' AS district_code, 5.26 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '060' AS segment_number, 'PATORI - BTS. KOTA BENTENG' AS segment_name, '7301' AS district_code, 46.90 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '060 11 K' AS segment_number, 'JLN. VETERAN (BENTENG)' AS segment_name, '7301' AS district_code, 0.50 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '060 12 K' AS segment_number, 'JLN. SUDIRMAN (BENTENG)' AS segment_name, '7301' AS district_code, 0.98 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '060 13 K' AS segment_number, 'JLN. TANAH DOANG (MARTADINATA BENTENG)' AS segment_name, '7301' AS district_code, 0.20 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '060 14 K' AS segment_number, 'JLN. PENGHIBUR (BENTENG)' AS segment_name, '7301' AS district_code, 0.40 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '060 15 K' AS segment_number, 'JLN. PAHLAWAN (BENTENG)' AS segment_name, '7301' AS district_code, 1.90 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '061 1' AS segment_number, 'BTS. KOTA BENTENG - TONGKE-TONGKE' AS segment_name, '7301' AS district_code, 37.18 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '061 2' AS segment_number, 'TONGKE-TONGKE - APATANA' AS segment_name, '7301' AS district_code, 11.60 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '061 11 K' AS segment_number, 'JLN. HASANUDIN (BENTENG)' AS segment_name, '7301' AS district_code, 0.40 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '061 15 K' AS segment_number, 'JLN. DR. SUDIRO HUSODO (BENTENG)' AS segment_name, '7301' AS district_code, 0.40 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '061 16 K' AS segment_number, 'JLN. A. PETTARANI (BENTENG)' AS segment_name, '7301' AS district_code, 0.60 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '062' AS segment_number, 'TONGKE-TONGKE - PEL. PATUMBUKANG' AS segment_name, '7301' AS district_code, 4.10 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '063 11 K' AS segment_number, 'JLN. WAHIDIN SUDIROHUSODO (WATAMPONE)' AS segment_name, '7311' AS district_code, 2.52 AS length_km, 'Fungsi Jalan: JKP-1' AS admin_notes
  UNION ALL SELECT '063 17 K' AS segment_number, 'JLN. ANDI CELLENG (WATAMPONE)' AS segment_name, '7311' AS district_code, 2.09 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '063 18 K' AS segment_number, 'JLN. K.H. ABDUL HAMID (WATAMPONE)' AS segment_name, '7311' AS district_code, 2.55 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '063 19 K' AS segment_number, 'JLN. LAPAWAWOI KR. SIGERI (WATAMPONE)' AS segment_name, '7311' AS district_code, 2.27 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
  UNION ALL SELECT '063 1A K' AS segment_number, 'JLN. HOS COKROAMINOTO (WATAMPONE)' AS segment_name, '7311' AS district_code, 1.36 AS length_km, 'Fungsi Jalan: JAP' AS admin_notes
) AS v
CROSS JOIN (SELECT id FROM `road_segment_sources` ORDER BY id ASC LIMIT 1) AS s
LEFT JOIN `districts` AS d ON d.code = v.district_code;
