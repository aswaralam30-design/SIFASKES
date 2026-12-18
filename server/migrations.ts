import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export interface MigrationContext {
  backupsDir: string;
  dbFilePath: string;
}

export interface SchemaMigration {
  version: number;
  name: string;
  usesTableRebuild?: boolean;
  run: (db: DatabaseSync, ctx: MigrationContext) => void;
}

export function getTableColumns(db: DatabaseSync, tableName: string): Set<string> {
  if (!/^[a-zA-Z0-9_]+$/.test(tableName)) {
    throw new Error(`Nama tabel tidak valid: ${tableName}`);
  }
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

export function assertForeignKeysEnabled(db: DatabaseSync): void {
  db.exec('PRAGMA foreign_keys = ON;');
  const row = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys?: number } | undefined;
  if (Number(row?.foreign_keys) !== 1) {
    throw new Error('PRAGMA foreign_keys wajib aktif (1) namun gagal diaktifkan pada koneksi SQLite.');
  }
}

export function createPreMigrationBackup(db: DatabaseSync, ctx: MigrationContext): string | null {
  try {
    const existingFacilities = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='facilities'")
      .get() as { name: string } | undefined;
    if (!existingFacilities) return null;
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM facilities').get() as { cnt: number };
    if (countRow.cnt === 0 && !fs.existsSync(ctx.dbFilePath)) return null;
    if (fs.existsSync(ctx.dbFilePath) && fs.statSync(ctx.dbFilePath).size > 0) {
      fs.mkdirSync(ctx.backupsDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupTarget = path.resolve(ctx.backupsDir, `pre-migration-${stamp}.db`);
      fs.copyFileSync(ctx.dbFilePath, backupTarget);
      return backupTarget;
    }
    return null;
  } catch {
    return null;
  }
}

export const SCHEMA_MIGRATIONS: ReadonlyArray<SchemaMigration> = [
  {
    version: 1,
    name: '001_users_photo_path',
    run: (db) => {
      const userCols = getTableColumns(db, 'users');
      if (userCols.size > 0 && !userCols.has('photo_path')) {
        db.exec('ALTER TABLE users ADD COLUMN photo_path TEXT;');
      }
    },
  },
  {
    version: 2,
    name: '002_traffic_lights_timing_columns',
    run: (db) => {
      const tlCols = getTableColumns(db, 'traffic_lights');
      if (tlCols.size === 0) return;
      if (!tlCols.has('intersection_type')) {
        db.exec("ALTER TABLE traffic_lights ADD COLUMN intersection_type TEXT DEFAULT 'Bersinyal';");
      }
      if (!tlCols.has('phase_count')) {
        db.exec('ALTER TABLE traffic_lights ADD COLUMN phase_count INTEGER;');
      }
      if (!tlCols.has('cycle_time_sec')) {
        db.exec('ALTER TABLE traffic_lights ADD COLUMN cycle_time_sec INTEGER;');
      }
      if (!tlCols.has('phase_durations_json')) {
        db.exec('ALTER TABLE traffic_lights ADD COLUMN phase_durations_json TEXT;');
      }
      if (!tlCols.has('timing_mode')) {
        db.exec('ALTER TABLE traffic_lights ADD COLUMN timing_mode TEXT;');
      }
    },
  },
  {
    version: 3,
    name: '003_cctv_apill_link',
    run: (db) => {
      const cctvCols = getTableColumns(db, 'cctv_cameras');
      if (cctvCols.size > 0 && !cctvCols.has('apill_facility_id')) {
        db.exec(
          'ALTER TABLE cctv_cameras ADD COLUMN apill_facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL;'
        );
      }
    },
  },
  {
    version: 4,
    name: '004_normalize_seed_labels_and_roles',
    run: (db) => {
      db.exec(
        "UPDATE road_segment_sources SET source_name = 'BBPJN Sulawesi Selatan' WHERE source_name LIKE '%ERBIS%';"
      );
      db.exec(
        "UPDATE road_segments SET source_name = 'BBPJN Sulawesi Selatan' WHERE source_name LIKE '%ERBIS%';"
      );
      db.exec(
        `UPDATE traffic_lights
         SET controller_type = 'OTONOM'
         WHERE UPPER(TRIM(COALESCE(controller_type, ''))) IN ('FLASH', 'FLASHING', 'KEDIP');`
      );
      db.exec(
        `UPDATE facilities
         SET technical_specs = REPLACE(technical_specs, 'Sistem Kontrol: FLASH', 'Sistem Kontrol: OTONOM')
         WHERE technical_specs LIKE '%Sistem Kontrol: FLASH%';`
      );
      db.exec(`
        UPDATE users
        SET role_id = (SELECT id FROM roles WHERE code = 'admin')
        WHERE role_id IN (SELECT id FROM roles WHERE code = 'operator')
          AND EXISTS (SELECT 1 FROM roles WHERE code = 'admin');
        DELETE FROM roles WHERE code = 'operator';
      `);
    },
  },
  {
    version: 5,
    name: '005_facilities_v2_columns_and_checks',
    usesTableRebuild: true,
    run: (db, ctx) => {
      const facCols = getTableColumns(db, 'facilities');
      if (facCols.size === 0) return;
      const facSchemaRow = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='facilities'")
        .get() as { sql?: string } | undefined;
      const schemaSql = facSchemaRow?.sql || '';

      const needsFacilityRebuild =
        !schemaSql.includes("'Hilang'") ||
        !schemaSql.includes("'Berfungsi Normal'") ||
        !facCols.has('subcategory_id') ||
        !facCols.has('operational_status') ||
        !facCols.has('province');

      if (!needsFacilityRebuild) return;

      createPreMigrationBackup(db, ctx);
      db.exec('PRAGMA foreign_keys = OFF;');
      db.exec('BEGIN TRANSACTION;');
      try {
        db.exec(`
          CREATE TABLE facilities_v2 (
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
        `);

        const colExpr = (name: string, fallbackSql: string) =>
          facCols.has(name) ? name : `${fallbackSql} AS ${name}`;

        db.exec(`
          INSERT INTO facilities_v2 (
            id, inventory_code, name, category_id, subcategory_id, location_id,
            province, district_id, subdistrict, road_segment_id, road_verification_status,
            sta, latitude, longitude, procurement_year, installation_year,
            unit_count, unit_label, brand_model, technical_specs,
            condition_status, operational_status, last_inspection_date, surveyor_name,
            asset_owner_id, managing_institution_id, maintenance_institution_id,
            bptd_authority_status, budget_source, asset_control_status,
            inventory_status, verification_status, verified_by, verified_at,
            duplicate_flag_note, notes, created_by, created_at, updated_at
          )
          SELECT
            id, inventory_code, name, category_id,
            ${colExpr('subcategory_id', 'NULL')},
            location_id,
            ${colExpr('province', "'Sulawesi Selatan'")},
            district_id,
            ${colExpr('subdistrict', 'NULL')},
            road_segment_id,
            ${colExpr('road_verification_status', "CASE WHEN road_segment_id IS NOT NULL THEN 'Terverifikasi' ELSE 'Belum Terverifikasi' END")},
            sta, latitude, longitude, procurement_year,
            ${colExpr('installation_year', 'NULL')},
            unit_count, unit_label,
            ${colExpr('brand_model', 'NULL')},
            ${colExpr('technical_specs', 'NULL')},
            CASE condition_status
              WHEN 'Rusak ringan' THEN 'Rusak Ringan'
              WHEN 'Rusak sedang' THEN 'Rusak Sedang'
              WHEN 'Rusak berat' THEN 'Rusak Berat'
              WHEN 'Tidak berfungsi' THEN 'Rusak Berat'
              WHEN 'Belum diperiksa' THEN 'Rusak Ringan'
              ELSE condition_status
            END AS condition_status,
            ${colExpr('operational_status', "CASE WHEN condition_status = 'Tidak berfungsi' THEN 'Tidak Berfungsi' WHEN condition_status = 'Belum diperiksa' THEN 'Belum Dioperasikan' ELSE 'Berfungsi Normal' END")},
            ${colExpr('last_inspection_date', 'NULL')},
            ${colExpr('surveyor_name', 'NULL')},
            asset_owner_id, managing_institution_id, maintenance_institution_id,
            bptd_authority_status, budget_source, asset_control_status,
            inventory_status, verification_status, verified_by, verified_at,
            ${colExpr('duplicate_flag_note', 'NULL')},
            notes, created_by, created_at, updated_at
          FROM facilities;
        `);

        db.exec('DROP TABLE facilities;');
        db.exec('ALTER TABLE facilities_v2 RENAME TO facilities;');
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      } finally {
        db.exec('PRAGMA foreign_keys = ON;');
      }
    },
  },
  {
    version: 6,
    name: '006_maintenance_condition_columns',
    run: (db) => {
      const maintCols = getTableColumns(db, 'maintenance_activities');
      if (maintCols.size === 0) return;
      if (!maintCols.has('condition_before')) {
        db.exec('ALTER TABLE maintenance_activities ADD COLUMN condition_before TEXT;');
      }
      if (!maintCols.has('damage_type')) {
        db.exec('ALTER TABLE maintenance_activities ADD COLUMN damage_type TEXT;');
      }
      if (!maintCols.has('condition_after')) {
        db.exec('ALTER TABLE maintenance_activities ADD COLUMN condition_after TEXT;');
      }
    },
  },
  {
    version: 7,
    name: '007_facility_history_v2',
    usesTableRebuild: true,
    run: (db, ctx) => {
      const histCols = getTableColumns(db, 'facility_history');
      if (histCols.size === 0) return;
      if (histCols.has('event_type') && histCols.has('summary') && histCols.has('created_at')) {
        return;
      }

      createPreMigrationBackup(db, ctx);
      db.exec('PRAGMA foreign_keys = OFF;');
      db.exec('BEGIN TRANSACTION;');
      try {
        db.exec(`
          CREATE TABLE facility_history_v2 (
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
        `);
        const eventExpr = histCols.has('event_type')
          ? 'event_type'
          : histCols.has('change_type')
            ? 'change_type'
            : "'UPDATE'";
        const summaryExpr = histCols.has('summary')
          ? 'summary'
          : histCols.has('notes')
            ? "COALESCE(notes, 'Perubahan data aset')"
            : "'Perubahan data aset'";
        const createdExpr = histCols.has('created_at')
          ? 'created_at'
          : histCols.has('changed_at')
            ? 'changed_at'
            : "datetime('now')";
        db.exec(`
          INSERT INTO facility_history_v2 (
            id, facility_id, event_type, summary, previous_data_json, new_data_json,
            changed_by, changed_by_name, created_at
          )
          SELECT
            id, facility_id, ${eventExpr}, ${summaryExpr}, previous_data_json, new_data_json,
            changed_by, changed_by_name, ${createdExpr}
          FROM facility_history;
        `);
        db.exec('DROP TABLE facility_history;');
        db.exec('ALTER TABLE facility_history_v2 RENAME TO facility_history;');
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      } finally {
        db.exec('PRAGMA foreign_keys = ON;');
      }
    },
  },
  {
    version: 8,
    name: '008_security_tables_and_indexes',
    run: (db) => {
      db.exec(`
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
        CREATE INDEX IF NOT EXISTS idx_fdt_expires ON file_download_tokens(expires_at);
      `);
    },
  },
];

export function runSchemaMigrations(db: DatabaseSync, ctx: MigrationContext): number[] {
  assertForeignKeysEnabled(db);

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => Number(r.version)));
  const newlyApplied: number[] = [];

  for (const migration of SCHEMA_MIGRATIONS) {
    if (applied.has(migration.version)) continue;

    if (migration.usesTableRebuild) {
      // Migration itself handles PRAGMA foreign_keys = OFF outside its transaction
      migration.run(db, ctx);
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        migration.version,
        migration.name
      );
    } else {
      db.exec('BEGIN IMMEDIATE;');
      try {
        migration.run(db, ctx);
        db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
          migration.version,
          migration.name
        );
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    }
    newlyApplied.push(migration.version);
  }

  assertForeignKeysEnabled(db);
  return newlyApplied;
}

export function getAppliedMigrations(
  db: DatabaseSync
): Array<{ version: number; name: string; applied_at: string }> {
  return db
    .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number; name: string; applied_at: string }>;
}
