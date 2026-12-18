import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchemaAndReferenceData } from './db';
import {
  assertForeignKeysEnabled,
  getAppliedMigrations,
  runSchemaMigrations,
  SCHEMA_MIGRATIONS,
} from './migrations';
import {
  BACKUP_BUNDLE_VERSION,
  BackupValidationError,
  createBackupSnapshot,
  enforceBackupRetention,
  MAX_BACKUP_RETENTION,
  parseBackupEnvConfig,
  restoreBackupBundle,
  runDailyAutoBackupIfDue,
  validateBackupBundle,
} from './backupService';

function makeTempDirs(prefix: string) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const backupsDir = path.join(rootDir, 'backups');
  const photosDir = path.join(rootDir, 'photos');
  const docsDir = path.join(rootDir, 'documents');
  fs.mkdirSync(backupsDir, { recursive: true });
  fs.mkdirSync(photosDir, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });
  return { rootDir, backupsDir, photosDir, docsDir };
}

function createInitializedMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  initSchemaAndReferenceData(db);
  return db;
}

test('schema_migrations melacak seluruh migrasi bernomor dan PRAGMA foreign_keys tetap aktif', () => {
  const db = createInitializedMemoryDb();
  try {
    const fkRow = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys?: number };
    assert.equal(Number(fkRow.foreign_keys), 1);

    const applied = getAppliedMigrations(db);
    assert.equal(applied.length, SCHEMA_MIGRATIONS.length);
    assert.deepEqual(
      applied.map((m) => m.version),
      SCHEMA_MIGRATIONS.map((m) => m.version)
    );

    // Idempotent second run must apply zero new migrations
    const dirs = makeTempDirs('sifaskes-mig-idem-');
    try {
      const rerun = runSchemaMigrations(db, {
        backupsDir: dirs.backupsDir,
        dbFilePath: path.join(dirs.rootDir, 'dummy.db'),
      });
      assert.deepEqual(rerun, []);
    } finally {
      fs.rmSync(dirs.rootDir, { recursive: true, force: true });
    }
  } finally {
    db.close();
  }
});

test('runSchemaMigrations memigrasikan skema lama tanpa kehilangan data lama dan menghapus peran operator', () => {
  const dirs = makeTempDirs('sifaskes-mig-legacy-');
  const dbPath = path.join(dirs.rootDir, 'legacy.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(`
      CREATE TABLE roles (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT);
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role_id INTEGER NOT NULL REFERENCES roles(id),
        username TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE districts (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL, capital TEXT);
      CREATE TABLE road_segment_sources (id INTEGER PRIMARY KEY AUTOINCREMENT, source_name TEXT NOT NULL);
      CREATE TABLE road_segments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        segment_number TEXT NOT NULL UNIQUE,
        segment_name TEXT NOT NULL,
        source_id INTEGER NOT NULL REFERENCES road_segment_sources(id),
        source_name TEXT NOT NULL DEFAULT 'ERBIS'
      );
      CREATE TABLE institutions (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
      CREATE TABLE locations (id INTEGER PRIMARY KEY AUTOINCREMENT, location_name TEXT NOT NULL);
      CREATE TABLE facility_categories (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
      CREATE TABLE facility_subcategories (id INTEGER PRIMARY KEY AUTOINCREMENT, category_id INTEGER NOT NULL REFERENCES facility_categories(id), code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
      CREATE TABLE facilities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        inventory_code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category_id INTEGER NOT NULL REFERENCES facility_categories(id),
        location_id INTEGER NOT NULL REFERENCES locations(id),
        district_id INTEGER NOT NULL REFERENCES districts(id),
        road_segment_id INTEGER REFERENCES road_segments(id),
        sta TEXT,
        latitude REAL,
        longitude REAL,
        procurement_year INTEGER,
        unit_count INTEGER NOT NULL DEFAULT 1,
        unit_label TEXT DEFAULT 'Unit',
        technical_specs TEXT,
        condition_status TEXT NOT NULL DEFAULT 'Baik' CHECK(condition_status IN ('Baik', 'Rusak ringan', 'Tidak berfungsi')),
        asset_owner_id INTEGER NOT NULL REFERENCES institutions(id),
        managing_institution_id INTEGER NOT NULL REFERENCES institutions(id),
        maintenance_institution_id INTEGER NOT NULL REFERENCES institutions(id),
        bptd_authority_status TEXT NOT NULL DEFAULT 'Kewenangan Penuh BPTD',
        budget_source TEXT,
        asset_control_status TEXT NOT NULL DEFAULT 'Aset Milik BPTD',
        inventory_status TEXT NOT NULL DEFAULT 'Terdata',
        verification_status TEXT NOT NULL DEFAULT 'Belum Diverifikasi',
        verified_by INTEGER,
        verified_at TEXT,
        notes TEXT,
        created_by INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE traffic_lights (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        facility_id INTEGER NOT NULL UNIQUE REFERENCES facilities(id) ON DELETE CASCADE,
        controller_type TEXT
      );
      CREATE TABLE cctv_cameras (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        facility_id INTEGER NOT NULL UNIQUE REFERENCES facilities(id) ON DELETE CASCADE,
        camera_name TEXT
      );
      CREATE TABLE maintenance_activities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
        work_type TEXT
      );
      CREATE TABLE facility_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
        change_type TEXT NOT NULL,
        notes TEXT,
        previous_data_json TEXT,
        new_data_json TEXT,
        changed_by INTEGER,
        changed_by_name TEXT,
        changed_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    db.exec(`
      INSERT INTO roles (code, name) VALUES ('super_admin', 'Super Admin'), ('admin', 'Admin'), ('operator', 'Operator');
      INSERT INTO users (role_id, username, full_name, password_hash) VALUES (3, 'op_lama', 'Pengguna Operator Lama', 'hash');
      INSERT INTO districts (code, name, type, capital) VALUES ('7371', 'Kota Makassar', 'Kota', 'Makassar');
      INSERT INTO road_segment_sources (source_name) VALUES ('Data ERBIS BBPJN');
      INSERT INTO road_segments (segment_number, segment_name, source_id, source_name) VALUES ('001', 'Jl. Perintis Kemerdekaan', 1, 'ERBIS');
      INSERT INTO institutions (code, name) VALUES ('BPTD_SULSEL', 'BPTD Kelas II Sulsel');
      INSERT INTO locations (location_name) VALUES ('Simpang Daya');
      INSERT INTO facility_categories (code, name) VALUES ('APILL', 'APILL');
      INSERT INTO facilities (
        inventory_code, name, category_id, location_id, district_id, road_segment_id,
        technical_specs, condition_status, asset_owner_id, managing_institution_id, maintenance_institution_id
      ) VALUES (
        'APILL-LEGACY-01', 'Simpang Daya Lama', 1, 1, 1, 1,
        'Sistem Kontrol: FLASH', 'Tidak berfungsi', 1, 1, 1
      );
      INSERT INTO traffic_lights (facility_id, controller_type) VALUES (1, 'FLASH');
      INSERT INTO facility_history (facility_id, change_type, notes) VALUES (1, 'CREATE', 'Riwayat awal');
    `);

    const appliedVersions = runSchemaMigrations(db, {
      backupsDir: dirs.backupsDir,
      dbFilePath: dbPath,
    });

    assert.deepEqual(
      appliedVersions,
      SCHEMA_MIGRATIONS.map((m) => m.version)
    );
    assertForeignKeysEnabled(db);

    const operatorRole = db.prepare("SELECT id FROM roles WHERE code = 'operator'").get();
    assert.equal(operatorRole, undefined);

    const migratedUser = db
      .prepare("SELECT u.username, r.code AS role_code FROM users u JOIN roles r ON r.id = u.role_id WHERE u.username = 'op_lama'")
      .get() as { username: string; role_code: string };
    assert.equal(migratedUser.role_code, 'admin');

    const migratedFac = db
      .prepare('SELECT inventory_code, condition_status, operational_status, province, technical_specs FROM facilities WHERE id = 1')
      .get() as {
      inventory_code: string;
      condition_status: string;
      operational_status: string;
      province: string;
      technical_specs: string;
    };
    assert.equal(migratedFac.inventory_code, 'APILL-LEGACY-01');
    assert.equal(migratedFac.condition_status, 'Rusak Berat');
    assert.equal(migratedFac.operational_status, 'Tidak Berfungsi');
    assert.equal(migratedFac.province, 'Sulawesi Selatan');
    assert.ok(migratedFac.technical_specs.includes('Sistem Kontrol: OTONOM'));

    const tlRow = db.prepare('SELECT controller_type, phase_count, cycle_time_sec FROM traffic_lights WHERE facility_id = 1').get() as {
      controller_type: string;
      phase_count: number | null;
      cycle_time_sec: number | null;
    };
    assert.equal(tlRow.controller_type, 'OTONOM');
    assert.equal(tlRow.phase_count, null);

    const histRow = db.prepare('SELECT event_type, summary FROM facility_history WHERE facility_id = 1').get() as {
      event_type: string;
      summary: string;
    };
    assert.equal(histRow.event_type, 'CREATE');
    assert.equal(histRow.summary, 'Riwayat awal');
  } finally {
    db.close();
    fs.rmSync(dirs.rootDir, { recursive: true, force: true });
  }
});

test('validateBackupBundle menolak versi, tabel, tipe kolom, atau path file tidak valid tanpa mengubah database', () => {
  const db = createInitializedMemoryDb();
  const dirs = makeTempDirs('sifaskes-val-');
  try {
    const validSnap = createBackupSnapshot(db, {
      backupType: 'Database',
      backupsDir: dirs.backupsDir,
      photosDir: dirs.photosDir,
      docsDir: dirs.docsDir,
    });
    const baseBundle = validSnap.bundle;

    // 1. Versi salah
    assert.throws(
      () => validateBackupBundle({ ...baseBundle, version: 99 }, db),
      BackupValidationError
    );

    // 2. Identitas app salah
    assert.throws(
      () => validateBackupBundle({ ...baseBundle, app: 'APP_LAIN' }, db),
      BackupValidationError
    );

    // 3. Nama tabel tidak diizinkan
    assert.throws(
      () =>
        validateBackupBundle(
          {
            ...baseBundle,
            tables: { ...baseBundle.tables, evil_table: [{ id: 1 }] },
          },
          db
        ),
      BackupValidationError
    );

    // 4. Nama kolom tidak ada di skema
    assert.throws(
      () =>
        validateBackupBundle(
          {
            ...baseBundle,
            tables: {
              ...baseBundle.tables,
              roles: [{ id: 1, code: 'super_admin', name: 'Super Admin', kolom_palsu: 'x' }],
            },
          },
          db
        ),
      BackupValidationError
    );

    // 5. Tipe kolom salah (INTEGER diberi string huruf)
    assert.throws(
      () =>
        validateBackupBundle(
          {
            ...baseBundle,
            tables: {
              ...baseBundle.tables,
              roles: [{ id: 'bukan_angka', code: 'super_admin', name: 'Super Admin' }],
            },
          },
          db
        ),
      BackupValidationError
    );

    // 6. Path traversal di files[]
    assert.throws(
      () =>
        validateBackupBundle(
          {
            ...baseBundle,
            files: [{ bucket: 'photos', file_name: '../rahasia.png', data_base64: 'AAAA' }],
          },
          db
        ),
      BackupValidationError
    );

    // 7. Bucket file tidak valid
    assert.throws(
      () =>
        validateBackupBundle(
          {
            ...baseBundle,
            files: [{ bucket: 'system', file_name: 'x.png', data_base64: 'AAAA' }],
          },
          db
        ),
      BackupValidationError
    );

    // Pastikan seluruh data tetap utuh
    const facCount = (db.prepare('SELECT COUNT(*) AS cnt FROM facilities').get() as { cnt: number }).cnt;
    assert.ok(facCount >= 95);
  } finally {
    db.close();
    fs.rmSync(dirs.rootDir, { recursive: true, force: true });
  }
});

test('restoreBackupBundle melakukan ROLLBACK penuh ketika gagal di tengah transaksi dan membuat cadangan pra-pemulihan', () => {
  const db = createInitializedMemoryDb();
  const dirs = makeTempDirs('sifaskes-restore-tx-');
  try {
    // Tambahkan pengguna & tanda pengenal pada fasilitas pertama sebagai baseline sebelum restore gagal
    db.prepare(
      "INSERT INTO users (role_id, username, full_name, password_hash) VALUES ((SELECT id FROM roles WHERE code='super_admin'), 'admin_uji', 'Admin Uji', 'hash_uji')"
    ).run();
    const initialFacCount = (db.prepare('SELECT COUNT(*) AS cnt FROM facilities').get() as { cnt: number }).cnt;
    const firstFacility = db
      .prepare('SELECT id, inventory_code, name FROM facilities ORDER BY id ASC LIMIT 1')
      .get() as { id: number; inventory_code: string; name: string };
    db.prepare("UPDATE facilities SET notes = 'CATATAN_SEBELUM_RESTORE_GAGAL' WHERE id = ?").run(firstFacility.id);

    const goodSnap = createBackupSnapshot(db, {
      backupType: 'Paket Lengkap',
      backupsDir: dirs.backupsDir,
      photosDir: dirs.photosDir,
      docsDir: dirs.docsDir,
      createdByUsername: 'admin_uji',
    });

    // Buat bundle yang lolos validasi struktur (version=1, nama kolom & tipe valid),
    // tetapi gagal saat eksekusi transaksi karena district_id=999999 melanggar FOREIGN KEY pada COMMIT
    const badBundle = structuredClone(goodSnap.bundle);
    badBundle.tables.facilities = [
      {
        ...badBundle.tables.facilities[0],
        district_id: 999999,
        notes: 'TIDAK_BOLEH_TERSIMPAN',
      },
    ];
    // Hapus child tables agar kegagalan murni datang dari FK district_id fasilitas pada COMMIT
    badBundle.tables.traffic_lights = [];
    badBundle.tables.facility_history = [];
    badBundle.tables.inspections = [];
    badBundle.tables.damages = [];
    badBundle.tables.maintenance_activities = [];
    badBundle.tables.maintenance_schedules = [];
    badBundle.tables.photos = [];
    badBundle.tables.documents = [];

    assert.throws(() => {
      restoreBackupBundle(db, badBundle, {
        backupsDir: dirs.backupsDir,
        photosDir: dirs.photosDir,
        docsDir: dirs.docsDir,
        actorUsername: 'admin_uji',
      });
    });

    // Verifikasi: ROLLBACK mengembalikan seluruh data asli tanpa perubahan apa pun
    const afterFailFacCount = (db.prepare('SELECT COUNT(*) AS cnt FROM facilities').get() as { cnt: number }).cnt;
    assert.equal(afterFailFacCount, initialFacCount);

    const preservedFirst = db
      .prepare('SELECT inventory_code, notes FROM facilities WHERE id = ?')
      .get(firstFacility.id) as { inventory_code: string; notes: string };
    assert.equal(preservedFirst.inventory_code, firstFacility.inventory_code);
    assert.equal(preservedFirst.notes, 'CATATAN_SEBELUM_RESTORE_GAGAL');

    const preservedUser = db
      .prepare("SELECT username FROM users WHERE username = 'admin_uji'")
      .get() as { username: string } | undefined;
    assert.equal(preservedUser?.username, 'admin_uji');

    // Verifikasi pre-restore backup otomatis dibuat sebelum transaksi dimulai
    const backupFiles = fs.readdirSync(dirs.backupsDir);
    assert.ok(backupFiles.some((f) => f.startsWith('AUTO-PRERESTORE-') && f.endsWith('.json')));
    assertForeignKeysEnabled(db);

    // Sekarang uji restore sukses dari goodSnap setelah mengubah state sementara
    db.prepare("UPDATE facilities SET notes = 'DIUBAH_SEMENTARA' WHERE id = ?").run(firstFacility.id);
    const restoreOk = restoreBackupBundle(db, goodSnap.bundle, {
      backupsDir: dirs.backupsDir,
      photosDir: dirs.photosDir,
      docsDir: dirs.docsDir,
      actorUsername: 'admin_uji',
    });
    assert.equal(restoreOk.restoredTables.length > 0, true);
    assert.equal(restoreOk.preRestoreBackup.backup_code.startsWith('AUTO-PRERESTORE-'), true);

    const restoredFirst = db
      .prepare('SELECT notes FROM facilities WHERE id = ?')
      .get(firstFacility.id) as { notes: string };
    assert.equal(restoredFirst.notes, 'CATATAN_SEBELUM_RESTORE_GAGAL');
    assert.equal(BACKUP_BUNDLE_VERSION, 1);
  } finally {
    db.close();
    fs.rmSync(dirs.rootDir, { recursive: true, force: true });
  }
});

test('enforceBackupRetention & scheduler harian menjaga maksimal 14 cadangan terakhir', () => {
  const db = createInitializedMemoryDb();
  const dirs = makeTempDirs('sifaskes-retention-');
  try {
    const parsedExcess = parseBackupEnvConfig({
      AUTO_BACKUP_ENABLED: 'true',
      AUTO_BACKUP_TIME: '03:30',
      AUTO_BACKUP_RETENTION: '50',
    });
    assert.equal(parsedExcess.enabled, true);
    assert.equal(parsedExcess.time, '03:30');
    assert.equal(parsedExcess.retention, MAX_BACKUP_RETENTION);

    // Buat 18 file cadangan berturut-turut dengan retention = 14
    for (let i = 0; i < 18; i++) {
      const snap = createBackupSnapshot(db, {
        backupType: 'Database',
        prefix: 'BKP',
        backupsDir: dirs.backupsDir,
        photosDir: dirs.photosDir,
        docsDir: dirs.docsDir,
        maxRetention: parsedExcess.retention,
      });
      // Bedakan mtime agar urutan penghapusan deterministik
      const ts = new Date(Date.now() - (18 - i) * 60_000);
      fs.utimesSync(snap.file_path, ts, ts);
      enforceBackupRetention(dirs.backupsDir, MAX_BACKUP_RETENTION, db);
    }

    const remainingFiles = fs
      .readdirSync(dirs.backupsDir)
      .filter((f) => /^(BKP|AUTO)-.*\.json$/i.test(f));
    assert.equal(remainingFiles.length, MAX_BACKUP_RETENTION);

    // Uji scheduler harian: sebelum jam jadwal -> null; saat atau sesudah jam jadwal -> dibuat 1 kali
    const morningBefore = new Date(2026, 11, 13, 1, 0, 0);
    const notYet = runDailyAutoBackupIfDue({
      db,
      backupsDir: dirs.backupsDir,
      photosDir: dirs.photosDir,
      docsDir: dirs.docsDir,
      scheduledTime: '02:00',
      retention: MAX_BACKUP_RETENTION,
      now: morningBefore,
    });
    assert.equal(notYet, null);

    const afterSchedule = new Date(2026, 11, 13, 4, 15, 0);
    const createdAuto = runDailyAutoBackupIfDue({
      db,
      backupsDir: dirs.backupsDir,
      photosDir: dirs.photosDir,
      docsDir: dirs.docsDir,
      scheduledTime: '02:00',
      retention: MAX_BACKUP_RETENTION,
      now: afterSchedule,
    });
    assert.ok(createdAuto);
    assert.ok(createdAuto.file_name.startsWith('AUTO-'));

    // Panggilan kedua di hari yang sama dilewati
    const secondSameDay = runDailyAutoBackupIfDue({
      db,
      backupsDir: dirs.backupsDir,
      photosDir: dirs.photosDir,
      docsDir: dirs.docsDir,
      scheduledTime: '02:00',
      retention: MAX_BACKUP_RETENTION,
      now: afterSchedule,
    });
    assert.equal(secondSameDay, null);

    // Pastikan total tetap <= 14 setelah cadangan otomatis ditambahkan
    const finalFiles = fs
      .readdirSync(dirs.backupsDir)
      .filter((f) => /^(BKP|AUTO)-.*\.json$/i.test(f));
    assert.equal(finalFiles.length, MAX_BACKUP_RETENTION);
  } finally {
    db.close();
    fs.rmSync(dirs.rootDir, { recursive: true, force: true });
  }
});
