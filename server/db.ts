import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SULSEL_OFFICIAL_ROADS } from './sulselRoadsSeed';
import { SULSEL_OFFICIAL_APILL } from './apillSulselSeed';
import { generateSulselRoadGeometryJson } from '../src/utils/sulselRoadGeometry';
import { assertForeignKeysEnabled, runSchemaMigrations } from './migrations';

// Filesystem deployment Vercel bersifat read-only; hanya /tmp yang dapat ditulis (dan tidak permanen).
const STORAGE_ROOT = process.env.VERCEL ? '/tmp/sifaskes' : process.cwd();
const DATA_DIR = path.resolve(STORAGE_ROOT, 'data');
export const STORAGE_PHOTOS_DIR = path.resolve(STORAGE_ROOT, 'storage', 'photos');
export const STORAGE_DOCS_DIR = path.resolve(STORAGE_ROOT, 'storage', 'documents');
export const STORAGE_BACKUPS_DIR = path.resolve(STORAGE_ROOT, 'storage', 'backups');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(STORAGE_PHOTOS_DIR, { recursive: true });
fs.mkdirSync(STORAGE_DOCS_DIR, { recursive: true });
fs.mkdirSync(STORAGE_BACKUPS_DIR, { recursive: true });

export const DB_FILE_PATH = path.resolve(
  STORAGE_ROOT,
  process.env.DB_PATH || 'data/sifaskes.db'
);

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  dbInstance = new DatabaseSync(DB_FILE_PATH);
  assertForeignKeysEnabled(dbInstance);
  dbInstance.exec('PRAGMA journal_mode = WAL;');
  initSchemaAndReferenceData(dbInstance);
  assertForeignKeysEnabled(dbInstance);
  return dbInstance;
}

export function resetDbConnection(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export const STANDARD_CATEGORIES: ReadonlyArray<{
  code: string;
  name: string;
  module_key: string;
  subcategories: ReadonlyArray<{ code: string; name: string }>;
}> = [
  {
    code: 'RAMBU',
    name: 'Rambu Lalu Lintas',
    module_key: 'general',
    subcategories: [
      { code: 'RAMBU_PERINGATAN', name: 'Rambu Peringatan' },
      { code: 'RAMBU_LARANGAN', name: 'Rambu Larangan' },
      { code: 'RAMBU_PERINTAH', name: 'Rambu Perintah' },
      { code: 'RAMBU_PETUNJUK', name: 'Rambu Petunjuk' },
      { code: 'RAMBU_TAMBAHAN', name: 'Papan Tambahan / RPPJ' },
      { code: 'RAMBU_ELEKTRONIK', name: 'Rambu Elektronik / VMS' },
    ],
  },
  {
    code: 'MARKA',
    name: 'Marka Jalan',
    module_key: 'general',
    subcategories: [
      { code: 'MARKA_MEMBUJUR', name: 'Marka Garis Membujur' },
      { code: 'MARKA_MELINTANG', name: 'Marka Melintang / Zebra Cross' },
      { code: 'MARKA_LAMBANG', name: 'Marka Lambang / Panah / Tulisan' },
      { code: 'MARKA_PAKU_JALAN', name: 'Paku Jalan / Road Stud' },
      { code: 'MARKA_ZONA', name: 'Marka Pengarah / Chevron' },
    ],
  },
  {
    code: 'APILL',
    name: 'Alat Pemberi Isyarat Lalu Lintas (APILL)',
    module_key: 'apill',
    subcategories: [
      { code: 'APILL_3_KAKI', name: 'APILL Simpang 3 Kaki' },
      { code: 'APILL_4_KAKI', name: 'APILL Simpang 4 Kaki' },
      { code: 'APILL_MULTI_KAKI', name: 'APILL Simpang >4 Kaki / Bundaran' },
      { code: 'APILL_PELICAN', name: 'Pelican Crossing (Penyeberangan Pejalan Kaki)' },
    ],
  },
  {
    code: 'PJU_PLN',
    name: 'PJU Konvensional',
    module_key: 'pju_conventional',
    subcategories: [
      { code: 'PJU_PLN_TUNGGAL', name: 'PJU Tiang Tunggal (PLN)' },
      { code: 'PJU_PLN_GANDA', name: 'PJU Tiang Ganda / Median (PLN)' },
      { code: 'PJU_PLN_HIGHMAST', name: 'PJU Tiang Tinggi / High Mast (PLN)' },
      { code: 'PJU_PLN_PANEL', name: 'Panel KWh Meter & Distribusi PJU PLN' },
    ],
  },
  {
    code: 'PJU_SOLAR',
    name: 'PJU Tenaga Surya',
    module_key: 'pju_solar',
    subcategories: [
      { code: 'PJU_SOLAR_ALL_IN_ONE', name: 'PJUTS All-in-One' },
      { code: 'PJU_SOLAR_TWO_IN_ONE', name: 'PJUTS Two-in-One' },
      { code: 'PJU_SOLAR_KONV', name: 'PJUTS Konvensional (Panel & Box Baterai Terpisah)' },
      { code: 'PJU_SOLAR_GANDA', name: 'PJUTS Tiang Ganda / Median' },
    ],
  },
  {
    code: 'WARNING_LIGHT_PLN',
    name: 'Warning Light Konvensional',
    module_key: 'general',
    subcategories: [
      { code: 'WL_PLN_1_ASPEK', name: 'Warning Light Konvensional 1 Aspek' },
      { code: 'WL_PLN_2_ASPEK', name: 'Warning Light Konvensional 2 Aspek' },
      { code: 'WL_PLN_TIANG_GANDA', name: 'Warning Light Konvensional Tiang Ganda / Cantilever' },
    ],
  },
  {
    code: 'WARNING_LIGHT_SOLAR',
    name: 'Warning Light Tenaga Surya',
    module_key: 'general',
    subcategories: [
      { code: 'WL_SOLAR_1_ASPEK', name: 'Warning Light Tenaga Surya 1 Aspek' },
      { code: 'WL_SOLAR_2_ASPEK', name: 'Warning Light Tenaga Surya 2 Aspek' },
      { code: 'WL_SOLAR_PORTABEL', name: 'Warning Light Tenaga Surya Portabel / Peringatan Dini' },
    ],
  },
  {
    code: 'GUARDRAIL',
    name: 'Alat Pengaman Pengguna Jalan',
    module_key: 'general',
    subcategories: [
      { code: 'PG_GUARDRAIL', name: 'Pagar Pengaman Jalan (Guardrail Baja)' },
      { code: 'PG_DELINEATOR', name: 'Delineator / Patok Pengarah Jalan' },
      { code: 'PG_PATOK_TIKUNGAN', name: 'Patok Tikungan / Reflektif' },
      { code: 'PG_CERMIN_TIKUNGAN', name: 'Cermin Tikungan (Convex Mirror)' },
      { code: 'PG_BARRIER', name: 'Traffic Barrier / Concrete Barrier / Crash Cushion' },
    ],
  },
  {
    code: 'ZOSS',
    name: 'Fasilitas Zona Selamat Sekolah (ZoSS)',
    module_key: 'zoss',
    subcategories: [
      { code: 'ZOSS_SD', name: 'ZoSS Kawasan SD / MI' },
      { code: 'ZOSS_SMP', name: 'ZoSS Kawasan SMP / MTs' },
      { code: 'ZOSS_SMA', name: 'ZoSS Kawasan SMA / SMK / MA' },
      { code: 'ZOSS_TERPADU', name: 'ZoSS Kawasan Pendidikan Terpadu' },
    ],
  },
  {
    code: 'CCTV',
    name: 'CCTV Lalu Lintas',
    module_key: 'cctv',
    subcategories: [
      { code: 'CCTV_PTZ', name: 'Kamera CCTV PTZ (Pan-Tilt-Zoom)' },
      { code: 'CCTV_FIXED', name: 'Kamera CCTV Fixed / Bullet / Dome' },
      { code: 'CCTV_ANALITIK', name: 'Kamera CCTV Analitik / ANPR' },
    ],
  },
  {
    code: 'LRK',
    name: 'Lokasi Rawan Kecelakaan (LRK)',
    module_key: 'general',
    subcategories: [
      { code: 'LRK_BLACKSPOT', name: 'Titik Blackspot Kecelakaan Lalu Lintas' },
      { code: 'LRK_TIKUNGAN', name: 'Segmen Tikungan Tajam / Jarak Pandang Terbatas' },
      { code: 'LRK_TANJAKAN', name: 'Segmen Tanjakan / Turunan Curam' },
      { code: 'LRK_KONFLIK', name: 'Simpang / Akses Rawan Konflik Lalu Lintas' },
    ],
  },
  {
    code: 'LAINNYA',
    name: 'Fasilitas Pendukung Keselamatan Jalan Lainnya',
    module_key: 'general',
    subcategories: [
      { code: 'LAIN_RUMBLE_STRIP', name: 'Pita Penggaduh (Rumble Strip)' },
      { code: 'LAIN_SPEED_HUMP', name: 'Pembatas Kecepatan (Speed Hump / Speed Bump)' },
      { code: 'LAIN_PAGAR_PEJALAN', name: 'Pagar Pengaman Pejalan Kaki' },
      { code: 'LAIN_LAINNYA', name: 'Perlengkapan Pendukung Keselamatan Lainnya' },
    ],
  },
];

export function initSchemaAndReferenceData(db: DatabaseSync): void {
  assertForeignKeysEnabled(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE CHECK(code IN ('super_admin', 'admin', 'teknisi')),
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      nip TEXT,
      email TEXT,
      phone TEXT,
      photo_path TEXT,
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS districts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK(type IN ('Kabupaten', 'Kota')),
      capital TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS road_segment_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_name TEXT NOT NULL DEFAULT 'BBPJN Sulawesi Selatan',
      source_type TEXT NOT NULL DEFAULT 'Ekspor Excel/CSV',
      document_number TEXT,
      data_year INTEGER,
      retrieval_date TEXT,
      api_endpoint TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS road_segment_imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id INTEGER NOT NULL REFERENCES road_segment_sources(id),
      file_name TEXT,
      document_number TEXT,
      data_year INTEGER,
      retrieval_date TEXT NOT NULL,
      total_rows INTEGER NOT NULL DEFAULT 0,
      inserted_rows INTEGER NOT NULL DEFAULT 0,
      updated_rows INTEGER NOT NULL DEFAULT 0,
      skipped_rows INTEGER NOT NULL DEFAULT 0,
      imported_by INTEGER NOT NULL REFERENCES users(id),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS road_segments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      segment_number TEXT NOT NULL UNIQUE,
      segment_name TEXT NOT NULL,
      district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL,
      district_name_raw TEXT,
      length_km REAL,
      start_point TEXT,
      end_point TEXT,
      sta_start TEXT,
      sta_end TEXT,
      geometry_json TEXT,
      admin_notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      source_id INTEGER NOT NULL REFERENCES road_segment_sources(id),
      import_id INTEGER REFERENCES road_segment_imports(id) ON DELETE SET NULL,
      source_name TEXT NOT NULL DEFAULT 'BBPJN Sulawesi Selatan',
      source_document_number TEXT,
      data_year INTEGER,
      retrieval_date TEXT,
      verification_status TEXT NOT NULL DEFAULT 'Menunggu Verifikasi' CHECK(verification_status IN ('Terverifikasi', 'Menunggu Verifikasi', 'Perlu Pembaruan')),
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS road_segment_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      road_segment_id INTEGER NOT NULL REFERENCES road_segments(id) ON DELETE CASCADE,
      change_type TEXT NOT NULL,
      previous_data_json TEXT,
      new_data_json TEXT,
      changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      changed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS institutions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('BPTD', 'BBPJN', 'Pemerintah Daerah', 'Instansi Lain')),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      district_id INTEGER NOT NULL REFERENCES districts(id),
      road_segment_id INTEGER REFERENCES road_segments(id) ON DELETE SET NULL,
      location_name TEXT NOT NULL,
      sta TEXT,
      latitude REAL,
      longitude REAL,
      address_detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schools (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      district_id INTEGER NOT NULL REFERENCES districts(id),
      school_name TEXT NOT NULL,
      education_level TEXT,
      npsn TEXT,
      address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS facility_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      module_key TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS facility_subcategories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES facility_categories(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES facility_categories(id),
      subcategory_id INTEGER REFERENCES facility_subcategories(id) ON DELETE SET NULL,
      location_id INTEGER NOT NULL REFERENCES locations(id),
      province TEXT NOT NULL DEFAULT 'Sulawesi Selatan',
      district_id INTEGER NOT NULL REFERENCES districts(id),
      subdistrict TEXT,
      road_segment_id INTEGER REFERENCES road_segments(id) ON DELETE SET NULL,
      road_verification_status TEXT NOT NULL DEFAULT 'Belum Terverifikasi',
      sta TEXT,
      latitude REAL,
      longitude REAL,
      procurement_year INTEGER,
      installation_year INTEGER,
      unit_count INTEGER NOT NULL DEFAULT 1,
      unit_label TEXT DEFAULT 'Unit',
      brand_model TEXT,
      technical_specs TEXT,
      condition_status TEXT NOT NULL DEFAULT 'Baik' CHECK(condition_status IN ('Baik', 'Rusak Ringan', 'Rusak Sedang', 'Rusak Berat', 'Hilang', 'Rusak ringan', 'Rusak sedang', 'Rusak berat', 'Tidak berfungsi', 'Belum diperiksa')),
      operational_status TEXT NOT NULL DEFAULT 'Berfungsi Normal' CHECK(operational_status IN ('Berfungsi Normal', 'Berfungsi Sebagian', 'Tidak Berfungsi', 'Dalam Perbaikan', 'Belum Dioperasikan')),
      last_inspection_date TEXT,
      surveyor_name TEXT,
      asset_owner_id INTEGER NOT NULL REFERENCES institutions(id),
      managing_institution_id INTEGER NOT NULL REFERENCES institutions(id),
      maintenance_institution_id INTEGER NOT NULL REFERENCES institutions(id),
      bptd_authority_status TEXT NOT NULL DEFAULT 'Kewenangan Penuh BPTD',
      budget_source TEXT,
      asset_control_status TEXT NOT NULL DEFAULT 'Aset Milik BPTD',
      inventory_status TEXT NOT NULL DEFAULT 'Terdata',
      verification_status TEXT NOT NULL DEFAULT 'Belum Diverifikasi',
      verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      verified_at TEXT,
      duplicate_flag_note TEXT,
      notes TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS facility_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      previous_data_json TEXT,
      new_data_json TEXT,
      changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      changed_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS traffic_lights (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facility_id INTEGER NOT NULL UNIQUE REFERENCES facilities(id) ON DELETE CASCADE,
      intersection_name TEXT NOT NULL,
      intersection_type TEXT DEFAULT 'Bersinyal',
      intersection_legs INTEGER,
      pole_count INTEGER,
      lamp_count INTEGER,
      controller_type TEXT,
      controller_brand_model TEXT,
      phase_count INTEGER,
      cycle_time_sec INTEGER,
      phase_durations_json TEXT,
      timing_mode TEXT,
      installation_year INTEGER,
      physical_condition TEXT,
      electrical_condition TEXT,
      network_condition TEXT,
      operational_status TEXT NOT NULL DEFAULT 'Belum Diperiksa'
    );

    CREATE TABLE IF NOT EXISTS atcs_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facility_id INTEGER NOT NULL UNIQUE REFERENCES facilities(id) ON DELETE CASCADE,
      location_name TEXT NOT NULL,
      intersection_legs INTEGER
    );

    CREATE TABLE IF NOT EXISTS atcs_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      atcs_location_id INTEGER NOT NULL REFERENCES atcs_locations(id) ON DELETE CASCADE,
      device_type TEXT NOT NULL,
      brand TEXT,
      model TEXT,
      serial_number TEXT,
      installation_year INTEGER,
      condition_status TEXT NOT NULL DEFAULT 'Belum diperiksa',
      operational_status TEXT,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS cctv_cameras (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      atcs_location_id INTEGER REFERENCES atcs_locations(id) ON DELETE SET NULL,
      apill_facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL,
      camera_name TEXT NOT NULL,
      ip_address TEXT,
      nvr_name TEXT,
      channel_number TEXT,
      rtsp_endpoint TEXT,
      connection_status TEXT NOT NULL DEFAULT 'Belum Terhubung / Offline',
      camera_condition TEXT NOT NULL DEFAULT 'Belum diperiksa',
      outage_history TEXT
    );

    CREATE TABLE IF NOT EXISTS zoss_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facility_id INTEGER NOT NULL UNIQUE REFERENCES facilities(id) ON DELETE CASCADE,
      school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      school_name TEXT NOT NULL,
      road_name TEXT NOT NULL,
      construction_year INTEGER
    );

    CREATE TABLE IF NOT EXISTS zoss_facility_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zoss_location_id INTEGER NOT NULL REFERENCES zoss_locations(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL,
      quantity INTEGER,
      unit TEXT,
      condition_status TEXT NOT NULL DEFAULT 'Belum diperiksa',
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS conventional_pju (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facility_id INTEGER NOT NULL UNIQUE REFERENCES facilities(id) ON DELETE CASCADE,
      pju_code TEXT NOT NULL UNIQUE,
      installation_year INTEGER,
      pole_count INTEGER,
      lit_road_length_m REAL,
      pole_spacing_m REAL,
      pole_height_m REAL,
      pole_type TEXT,
      pole_condition TEXT,
      operational_status TEXT NOT NULL DEFAULT 'Belum Diperiksa',
      power_source_condition TEXT,
      operating_hours_info TEXT,
      electricity_cost_info TEXT,
      last_inspection_date TEXT
    );

    CREATE TABLE IF NOT EXISTS conventional_pju_panels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conventional_pju_id INTEGER NOT NULL UNIQUE REFERENCES conventional_pju(id) ON DELETE CASCADE,
      pln_customer_id TEXT,
      installed_power_va INTEGER,
      nominal_voltage TEXT,
      phase_system TEXT,
      distribution_panel TEXT,
      mcb_type_capacity TEXT,
      cable_type_size TEXT,
      grounding_system TEXT,
      protection_system TEXT,
      control_system TEXT,
      panel_condition TEXT
    );

    CREATE TABLE IF NOT EXISTS conventional_pju_lamps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conventional_pju_id INTEGER NOT NULL UNIQUE REFERENCES conventional_pju(id) ON DELETE CASCADE,
      lamp_type TEXT,
      brand_type TEXT,
      lamp_power_watt REAL,
      lamps_per_pole INTEGER,
      armature_condition TEXT,
      driver_ballast_condition TEXT,
      reflector_cover_condition TEXT,
      lighting_status TEXT NOT NULL DEFAULT 'Belum Diperiksa'
    );

    CREATE TABLE IF NOT EXISTS solar_pju (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facility_id INTEGER NOT NULL UNIQUE REFERENCES facilities(id) ON DELETE CASCADE,
      pju_code TEXT NOT NULL UNIQUE,
      installation_year INTEGER,
      unit_count INTEGER,
      pole_spacing_m REAL,
      pole_height_m REAL,
      pole_type TEXT,
      pole_condition TEXT,
      operational_status TEXT NOT NULL DEFAULT 'Belum Diperiksa'
    );

    CREATE TABLE IF NOT EXISTS solar_pju_panels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solar_pju_id INTEGER NOT NULL UNIQUE REFERENCES solar_pju(id) ON DELETE CASCADE,
      panel_type TEXT,
      brand_model TEXT,
      capacity_wp REAL,
      panel_count INTEGER,
      voltage_current_info TEXT,
      orientation_direction TEXT,
      tilt_angle_deg REAL,
      surface_condition TEXT,
      cable_connector_condition TEXT,
      mounting_condition TEXT
    );

    CREATE TABLE IF NOT EXISTS solar_pju_batteries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solar_pju_id INTEGER NOT NULL UNIQUE REFERENCES solar_pju(id) ON DELETE CASCADE,
      battery_type TEXT,
      brand_model TEXT,
      voltage_v REAL,
      capacity_ah REAL,
      capacity_wh REAL,
      installation_year INTEGER,
      battery_condition TEXT,
      charging_status TEXT,
      terminal_condition TEXT,
      replacement_history TEXT
    );

    CREATE TABLE IF NOT EXISTS solar_pju_controllers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solar_pju_id INTEGER NOT NULL UNIQUE REFERENCES solar_pju(id) ON DELETE CASCADE,
      controller_type TEXT,
      brand_model TEXT,
      system_voltage_v REAL,
      current_capacity_a REAL,
      charging_status TEXT,
      controller_condition TEXT,
      fault_history TEXT
    );

    CREATE TABLE IF NOT EXISTS solar_pju_lamps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solar_pju_id INTEGER NOT NULL UNIQUE REFERENCES solar_pju(id) ON DELETE CASCADE,
      led_type TEXT,
      brand_model TEXT,
      lamp_power_watt REAL,
      lamp_count INTEGER,
      on_schedule TEXT,
      nightly_duration_hours REAL,
      auto_control_system TEXT,
      light_sensor TEXT,
      motion_sensor TEXT,
      battery_autonomy_hours REAL,
      lighting_status TEXT NOT NULL DEFAULT 'Belum Diperiksa'
    );

    CREATE TABLE IF NOT EXISTS inspections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inspection_code TEXT NOT NULL UNIQUE,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      inspection_date TEXT NOT NULL,
      inspector_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      inspector_name TEXT NOT NULL,
      physical_condition TEXT NOT NULL,
      technical_condition TEXT,
      operational_status TEXT NOT NULL,
      damage_type TEXT,
      damage_level TEXT,
      follow_up_recommendation TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS damages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_number TEXT NOT NULL UNIQUE,
      report_date TEXT NOT NULL,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      damage_location TEXT NOT NULL,
      damage_type TEXT,
      description TEXT NOT NULL,
      cause TEXT,
      priority TEXT NOT NULL DEFAULT 'Sedang' CHECK(priority IN ('Darurat', 'Tinggi', 'Sedang', 'Rendah')),
      handling_recommendation TEXT,
      follow_up_status TEXT NOT NULL DEFAULT 'Menunggu' CHECK(follow_up_status IN ('Menunggu', 'Dijadwalkan', 'Dalam proses', 'Selesai', 'Ditunda', 'Tidak dapat dilaksanakan')),
      reported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS damage_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      damage_id INTEGER NOT NULL REFERENCES damages(id) ON DELETE CASCADE,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      changed_by_name TEXT,
      notes TEXT,
      changed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS maintenance_activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_number TEXT NOT NULL UNIQUE,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      damage_id INTEGER REFERENCES damages(id) ON DELETE SET NULL,
      work_location TEXT NOT NULL,
      work_type TEXT NOT NULL,
      start_date TEXT,
      target_date TEXT,
      completion_date TEXT,
      technician_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      technician_name TEXT,
      condition_before TEXT,
      damage_type TEXT,
      condition_after TEXT,
      work_description TEXT NOT NULL,
      total_cost REAL,
      work_result TEXT,
      status TEXT NOT NULL DEFAULT 'Menunggu' CHECK(status IN ('Menunggu', 'Dijadwalkan', 'Dalam proses', 'Selesai', 'Ditunda', 'Tidak dapat dilaksanakan')),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS maintenance_details (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      maintenance_id INTEGER NOT NULL REFERENCES maintenance_activities(id) ON DELETE CASCADE,
      material_name TEXT NOT NULL,
      specification TEXT,
      quantity REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'Unit',
      unit_cost REAL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS maintenance_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      schedule_code TEXT NOT NULL UNIQUE,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      schedule_type TEXT NOT NULL,
      planned_date TEXT NOT NULL,
      due_date TEXT,
      assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'Terjadwal',
      notes TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      photo_category TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      caption TEXT,
      taken_date TEXT,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      uploader_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      document_date TEXT,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      uploader_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      username TEXT,
      activity_type TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      summary TEXT NOT NULL,
      details_json TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      backup_code TEXT NOT NULL UNIQUE,
      backup_type TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      storage_note TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seed_history (
      key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_rate_limits (
      rate_key TEXT PRIMARY KEY,
      failures_json TEXT NOT NULL DEFAULT '[]',
      blocked_until INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS file_download_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_path TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );
  `);

  // Numbered schema migrations tracked in schema_migrations (never loses existing inventory rows)
  runSchemaMigrations(db, {
    backupsDir: STORAGE_BACKUPS_DIR,
    dbFilePath: DB_FILE_PATH,
  });

  // Seed ONLY official reference tables (NO demo user accounts, NO fictitious operational data)
  const roles = [
    ['super_admin', 'Super Admin', 'Mengelola seluruh konfigurasi aplikasi, akun pengguna, master data, dan backup/pemulihan.'],
    ['admin', 'Admin', 'Mengelola data fasilitas keselamatan jalan, verifikasi data, laporan, jadwal pemeliharaan, dan analisis.'],
    ['teknisi', 'Teknisi', 'Melaksanakan pekerjaan pemeliharaan, perbaikan teknis, penggantian material, dan foto sebelum/sesudah.'],
  ];
  const insertRole = db.prepare('INSERT OR IGNORE INTO roles (code, name, description) VALUES (?, ?, ?)');
  for (const r of roles) insertRole.run(...r);

  const districts = [
    ['7301', 'Kabupaten Kepulauan Selayar', 'Kabupaten', 'Benteng'],
    ['7302', 'Kabupaten Bulukumba', 'Kabupaten', 'Ujung Bulu'],
    ['7303', 'Kabupaten Bantaeng', 'Kabupaten', 'Bantaeng'],
    ['7304', 'Kabupaten Jeneponto', 'Kabupaten', 'Bontosunggu'],
    ['7305', 'Kabupaten Takalar', 'Kabupaten', 'Pattallassang'],
    ['7306', 'Kabupaten Gowa', 'Kabupaten', 'Sungguminasa'],
    ['7307', 'Kabupaten Sinjai', 'Kabupaten', 'Sinjai'],
    ['7308', 'Kabupaten Maros', 'Kabupaten', 'Turikale'],
    ['7309', 'Kabupaten Pangkajene dan Kepulauan', 'Kabupaten', 'Pangkajene'],
    ['7310', 'Kabupaten Barru', 'Kabupaten', 'Barru'],
    ['7311', 'Kabupaten Bone', 'Kabupaten', 'Watampone'],
    ['7312', 'Kabupaten Soppeng', 'Kabupaten', 'Watansoppeng'],
    ['7313', 'Kabupaten Wajo', 'Kabupaten', 'Sengkang'],
    ['7314', 'Kabupaten Sidenreng Rappang', 'Kabupaten', 'Pangkajene Sidenreng'],
    ['7315', 'Kabupaten Pinrang', 'Kabupaten', 'Pinrang'],
    ['7316', 'Kabupaten Enrekang', 'Kabupaten', 'Enrekang'],
    ['7317', 'Kabupaten Luwu', 'Kabupaten', 'Belopa'],
    ['7318', 'Kabupaten Tana Toraja', 'Kabupaten', 'Makale'],
    ['7322', 'Kabupaten Luwu Utara', 'Kabupaten', 'Masamba'],
    ['7324', 'Kabupaten Luwu Timur', 'Kabupaten', 'Malili'],
    ['7326', 'Kabupaten Toraja Utara', 'Kabupaten', 'Rantepao'],
    ['7371', 'Kota Makassar', 'Kota', 'Makassar'],
    ['7372', 'Kota Parepare', 'Kota', 'Parepare'],
    ['7373', 'Kota Palopo', 'Kota', 'Palopo'],
  ];
  const insertDistrict = db.prepare('INSERT OR IGNORE INTO districts (code, name, type, capital) VALUES (?, ?, ?, ?)');
  for (const d of districts) insertDistrict.run(...d);

  seedAndNormalizeCategoriesAndSubcategories(db);

  const institutions = [
    ['BPTD_SULSEL', 'BPTD Kelas II Sulawesi Selatan', 'BPTD', 'Direktorat Jenderal Perhubungan Darat Kementerian Perhubungan'],
    ['BBPJN_SULSEL', 'BBPJN Sulawesi Selatan', 'BBPJN', 'Balai Besar Pelaksanaan Jalan Nasional Sulawesi Selatan'],
    ['DISHUB_PROV', 'Dinas Perhubungan Provinsi Sulawesi Selatan', 'Pemerintah Daerah', 'Perangkat Daerah Provinsi'],
    ['PEMDA_KABKOTA', 'Pemerintah Kabupaten / Kota', 'Pemerintah Daerah', 'Dinas Perhubungan / Pemerintah Daerah Setempat'],
    ['INSTANSI_LAIN', 'Instansi / Pihak Lainnya', 'Instansi Lain', 'Pengelola selain BPTD, BBPJN, dan Pemda'],
  ];
  const insertInst = db.prepare('INSERT OR IGNORE INTO institutions (code, name, category, notes) VALUES (?, ?, ?, ?)');
  for (const i of institutions) insertInst.run(...i);

  const srcCount = (db.prepare('SELECT COUNT(*) AS cnt FROM road_segment_sources').get() as { cnt: number }).cnt;
  if (srcCount === 0) {
    db.prepare(
      'INSERT INTO road_segment_sources (source_name, source_type, notes) VALUES (?, ?, ?)'
    ).run(
      'BBPJN Sulawesi Selatan',
      'Ekspor Excel/CSV',
      'Sumber utama data master ruas jalan nasional di wilayah Sulawesi Selatan.'
    );
  }

  // Seed 182 ruas jalan nasional resmi Provinsi Sulawesi Selatan (tanpa kolom kelas jalan)
  const defaultSource = db
    .prepare('SELECT id FROM road_segment_sources ORDER BY id ASC LIMIT 1')
    .get() as { id: number } | undefined;
  if (defaultSource) {
    const districtRows = db
      .prepare('SELECT id, code, name FROM districts')
      .all() as Array<{ id: number; code: string; name: string }>;
    const districtByCode = new Map(districtRows.map((d) => [d.code, d]));

    const insertRoad = db.prepare(`
      INSERT OR IGNORE INTO road_segments (
        segment_number, segment_name, district_id, district_name_raw, length_km,
        geometry_json, admin_notes, is_active, source_id, source_name, source_document_number,
        verification_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 'BBPJN Sulawesi Selatan', ?, 'Terverifikasi')
    `);

    SULSEL_OFFICIAL_ROADS.forEach((r, idx) => {
      const dist = r.district_code ? districtByCode.get(r.district_code) : undefined;
      insertRoad.run(
        r.segment_number,
        r.segment_name,
        dist?.id ?? null,
        dist?.name ?? null,
        r.length_km,
        generateSulselRoadGeometryJson(r, idx),
        `Fungsi Jalan: ${r.road_function}`,
        defaultSource.id,
        'Daftar Ruas Jalan Nasional Provinsi Sulawesi Selatan'
      );
    });
  }

  seedOfficialRoadGeometries(db);
  seedOfficialApillData(db);
}

function seedOfficialRoadGeometries(db: DatabaseSync): void {
  const seedKey = 'sulsel_road_geometries_v1';
  const alreadyApplied = db
    .prepare('SELECT key FROM seed_history WHERE key = ?')
    .get(seedKey) as { key: string } | undefined;
  if (alreadyApplied) return;

  const updateGeom = db.prepare(
    `UPDATE road_segments
     SET geometry_json = ?, updated_at = datetime('now')
     WHERE segment_number = ? AND (geometry_json IS NULL OR TRIM(geometry_json) = '')`
  );

  db.exec('BEGIN TRANSACTION;');
  try {
    SULSEL_OFFICIAL_ROADS.forEach((road, idx) => {
      updateGeom.run(generateSulselRoadGeometryJson(road, idx), road.segment_number);
    });
    db.prepare('INSERT OR IGNORE INTO seed_history (key) VALUES (?)').run(seedKey);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function seedOfficialApillData(db: DatabaseSync): void {
  const seedKey = 'apill_sulsel_2022_v1';
  const alreadyApplied = db
    .prepare('SELECT key FROM seed_history WHERE key = ?')
    .get(seedKey) as { key: string } | undefined;
  if (alreadyApplied) return;

  const apillCat = db
    .prepare("SELECT id FROM facility_categories WHERE code = 'APILL'")
    .get() as { id: number } | undefined;
  if (!apillCat) return;

  const subRows = db
    .prepare('SELECT id, code FROM facility_subcategories WHERE category_id = ?')
    .all(apillCat.id) as Array<{ id: number; code: string }>;
  const subByCode = new Map(subRows.map((s) => [s.code, s.id]));

  const districtRows = db
    .prepare('SELECT id, code, name FROM districts')
    .all() as Array<{ id: number; code: string; name: string }>;
  const districtByCode = new Map(districtRows.map((d) => [d.code, d]));

  const defaultInst = db
    .prepare("SELECT id FROM institutions WHERE code = 'BPTD_SULSEL' ORDER BY id ASC LIMIT 1")
    .get() as { id: number } | undefined;
  const fallbackInst = db
    .prepare('SELECT id FROM institutions ORDER BY id ASC LIMIT 1')
    .get() as { id: number } | undefined;
  const instId = defaultInst?.id ?? fallbackInst?.id ?? 1;

  const findByCode = db.prepare('SELECT id FROM facilities WHERE inventory_code = ?');
  const insertLocation = db.prepare(
    `INSERT INTO locations (district_id, road_segment_id, location_name, sta, latitude, longitude, address_detail)
     VALUES (?, NULL, ?, NULL, NULL, NULL, ?)`
  );
  const insertFacility = db.prepare(
    `INSERT INTO facilities (
      inventory_code, name, category_id, subcategory_id, location_id,
      province, district_id, subdistrict, road_segment_id, road_verification_status,
      sta, latitude, longitude, procurement_year, installation_year,
      unit_count, unit_label, brand_model, technical_specs,
      condition_status, operational_status, last_inspection_date, surveyor_name,
      asset_owner_id, managing_institution_id, maintenance_institution_id,
      bptd_authority_status, budget_source, asset_control_status,
      inventory_status, verification_status, notes
    ) VALUES (
      ?, ?, ?, ?, ?,
      'Sulawesi Selatan', ?, NULL, NULL, 'Belum Terverifikasi',
      NULL, NULL, NULL, ?, ?,
      1, 'Simpang', NULL, ?,
      'Baik', ?, NULL, 'Pendataan Provinsi Sulawesi Selatan',
      ?, ?, ?,
      'Kewenangan Bersama', 'APBN/APBD', 'Hanya Dipantau / Diinventarisasi BPTD',
      ?, ?, ?
    )`
  );
  const insertTrafficLight = db.prepare(
    `INSERT INTO traffic_lights (
      facility_id, intersection_name, intersection_type, intersection_legs,
      controller_type, installation_year, physical_condition, operational_status
    ) VALUES (?, ?, ?, ?, ?, ?, 'Baik', ?)`
  );
  const insertHistory = db.prepare(
    `INSERT INTO facility_history (facility_id, event_type, summary, new_data_json, changed_by_name)
     VALUES (?, 'Inventarisasi Awal', ?, ?, 'Impor Data Resmi Sulsel')`
  );

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const item of SULSEL_OFFICIAL_APILL) {
      if (findByCode.get(item.inventory_code)) continue;
      const dist = districtByCode.get(item.district_code);
      if (!dist) continue;

      const shortDist = dist.name
        .replace(/^Kabupaten\s+/i, 'Kab. ')
        .replace(/^Kota\s+/i, 'Kota ');
      const facilityName = `${item.intersection_name} (${shortDist})`;
      const subId = subByCode.get(item.subcategory_code) ?? null;
      const techSpecs = `Persimpangan ${item.intersection_type} · Sistem Kontrol: ${item.apill_system}`;
      const invStatus = item.incomplete_name ? 'Belum Lengkap' : 'Terdata';
      const verifStatus = item.incomplete_name ? 'Perlu Perbaikan Data' : 'Terverifikasi';
      const opStatus = 'Berfungsi Normal';

      const locRes = insertLocation.run(dist.id, item.intersection_name, item.notes || null);
      const locationId = Number(locRes.lastInsertRowid);

      const facRes = insertFacility.run(
        item.inventory_code,
        facilityName,
        apillCat.id,
        subId,
        locationId,
        dist.id,
        item.procurement_year,
        item.procurement_year,
        techSpecs,
        opStatus,
        instId,
        instId,
        instId,
        invStatus,
        verifStatus,
        item.notes || null
      );
      const facilityId = Number(facRes.lastInsertRowid);

      insertTrafficLight.run(
        facilityId,
        item.intersection_name,
        item.intersection_type,
        item.intersection_legs,
        item.apill_system,
        item.procurement_year,
        opStatus
      );

      insertHistory.run(
        facilityId,
        `Data awal APILL ${item.inventory_code} (${item.apill_system})`,
        JSON.stringify({
          inventory_code: item.inventory_code,
          intersection_name: item.intersection_name,
          apill_system: item.apill_system,
          procurement_year: item.procurement_year,
        })
      );
    }

    db.prepare('INSERT OR IGNORE INTO seed_history (key) VALUES (?)').run(seedKey);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}



function seedAndNormalizeCategoriesAndSubcategories(db: DatabaseSync): void {
  // Rename legacy WARNING_LIGHT -> WARNING_LIGHT_PLN cleanly if present
  const oldWl = db
    .prepare("SELECT id FROM facility_categories WHERE code = 'WARNING_LIGHT'")
    .get() as { id: number } | undefined;
  const newWlPln = db
    .prepare("SELECT id FROM facility_categories WHERE code = 'WARNING_LIGHT_PLN'")
    .get() as { id: number } | undefined;

  if (oldWl && !newWlPln) {
    db.prepare(
      "UPDATE facility_categories SET code = 'WARNING_LIGHT_PLN', name = 'Warning Light Konvensional' WHERE id = ?"
    ).run(oldWl.id);
  }

  // Upsert all 13 standard categories & subcategories
  const selectCat = db.prepare('SELECT id FROM facility_categories WHERE code = ?');
  const insertCat = db.prepare(
    'INSERT INTO facility_categories (code, name, module_key) VALUES (?, ?, ?)'
  );
  const updateCat = db.prepare(
    'UPDATE facility_categories SET name = ?, module_key = ? WHERE id = ?'
  );
  const insertSub = db.prepare(
    'INSERT OR IGNORE INTO facility_subcategories (category_id, code, name, sort_order) VALUES (?, ?, ?, ?)'
  );

  for (const cat of STANDARD_CATEGORIES) {
    let row = selectCat.get(cat.code) as { id: number } | undefined;
    let catId: number;
    if (!row) {
      const info = insertCat.run(cat.code, cat.name, cat.module_key);
      catId = Number(info.lastInsertRowid);
    } else {
      catId = row.id;
      updateCat.run(cat.name, cat.module_key, catId);
    }
    cat.subcategories.forEach((sub, idx) => {
      insertSub.run(catId, sub.code, sub.name, idx + 1);
    });
  }

  // Migrate legacy PAKU_JALAN -> MARKA (sub: MARKA_PAKU_JALAN) & CERMIN_TIKUNGAN -> GUARDRAIL (sub: PG_CERMIN_TIKUNGAN)
  const legacyMigrations: Array<{ oldCode: string; targetCatCode: string; targetSubCode: string }> = [
    { oldCode: 'PAKU_JALAN', targetCatCode: 'MARKA', targetSubCode: 'MARKA_PAKU_JALAN' },
    { oldCode: 'CERMIN_TIKUNGAN', targetCatCode: 'GUARDRAIL', targetSubCode: 'PG_CERMIN_TIKUNGAN' },
    { oldCode: 'WARNING_LIGHT', targetCatCode: 'WARNING_LIGHT_PLN', targetSubCode: 'WL_PLN_2_ASPEK' },
  ];

  for (const mig of legacyMigrations) {
    const oldRow = db
      .prepare('SELECT id FROM facility_categories WHERE code = ?')
      .get(mig.oldCode) as { id: number } | undefined;
    if (!oldRow) continue;
    const targetCat = db
      .prepare('SELECT id FROM facility_categories WHERE code = ?')
      .get(mig.targetCatCode) as { id: number } | undefined;
    const targetSub = db
      .prepare('SELECT id FROM facility_subcategories WHERE code = ?')
      .get(mig.targetSubCode) as { id: number } | undefined;
    if (targetCat) {
      db.prepare(
        'UPDATE facilities SET category_id = ?, subcategory_id = COALESCE(subcategory_id, ?) WHERE category_id = ?'
      ).run(targetCat.id, targetSub?.id ?? null, oldRow.id);
      db.prepare('DELETE FROM facility_categories WHERE id = ?').run(oldRow.id);
    }
  }

  // Remove standalone ATCS category when no facility references it (ATCS lives inside APILL system control)
  const legacyAtcsCat = db
    .prepare("SELECT id FROM facility_categories WHERE code = 'ATCS'")
    .get() as { id: number } | undefined;
  if (legacyAtcsCat) {
    const refCnt = (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM facilities WHERE category_id = ?')
        .get(legacyAtcsCat.id) as { cnt: number }
    ).cnt;
    if (refCnt === 0) {
      db.prepare('DELETE FROM facility_subcategories WHERE category_id = ?').run(legacyAtcsCat.id);
      db.prepare('DELETE FROM facility_categories WHERE id = ?').run(legacyAtcsCat.id);
    } else {
      db.prepare("UPDATE facility_categories SET module_key = 'general' WHERE id = ?").run(legacyAtcsCat.id);
    }
  }
}
