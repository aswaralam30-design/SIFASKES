import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { assertForeignKeysEnabled } from './migrations';

export const BACKUP_BUNDLE_VERSION = 1;
export const MAX_BACKUP_RETENTION = 14;

/**
 * Parent-first topological order for all tables covered by backup/restore bundles.
 * Delete operations run in exact reverse order (children first); inserts run in forward order.
 */
export const BACKUP_TABLES_ORDER = [
  'roles',
  'users',
  'districts',
  'road_segment_sources',
  'road_segment_imports',
  'road_segments',
  'road_segment_history',
  'institutions',
  'locations',
  'schools',
  'facility_categories',
  'facility_subcategories',
  'facilities',
  'facility_history',
  'traffic_lights',
  'atcs_locations',
  'atcs_devices',
  'cctv_cameras',
  'zoss_locations',
  'zoss_facility_items',
  'conventional_pju',
  'conventional_pju_panels',
  'conventional_pju_lamps',
  'solar_pju',
  'solar_pju_panels',
  'solar_pju_batteries',
  'solar_pju_controllers',
  'solar_pju_lamps',
  'inspections',
  'damages',
  'damage_status_history',
  'maintenance_activities',
  'maintenance_details',
  'maintenance_schedules',
  'photos',
  'documents',
] as const;

export const ALLOWED_BACKUP_TABLES = new Set<string>(BACKUP_TABLES_ORDER);

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

export interface BackupFileEntry {
  bucket: 'photos' | 'documents';
  file_name: string;
  data_base64: string;
}

export interface BackupBundle {
  app: 'SIFASKES' | 'REKAP FASKESJAL';
  version: number;
  institution?: string;
  backup_code?: string;
  backup_type?: string;
  created_at?: string;
  created_by?: string;
  tables: Record<string, Array<Record<string, unknown>>>;
  files?: BackupFileEntry[];
}

export interface BackupSnapshotResult {
  backup_code: string;
  backup_type: string;
  file_name: string;
  file_path: string;
  file_size: number;
  bundle: BackupBundle;
}

export interface AutoBackupEnvConfig {
  enabled: boolean;
  time: string; // HH:MM
  retention: number; // 1..14
}

interface TableColumnMeta {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function getLocalDateStamp(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function normalizeColumnAffinity(declaredType: string): 'INTEGER' | 'REAL' | 'TEXT' {
  const upper = declaredType.toUpperCase();
  if (upper.includes('INT')) return 'INTEGER';
  if (upper.includes('REAL') || upper.includes('FLOA') || upper.includes('DOUB') || upper.includes('DEC') || upper.includes('NUM')) {
    return 'REAL';
  }
  return 'TEXT';
}

function validateAndCoerceColumnValue(
  table: string,
  col: TableColumnMeta,
  val: unknown
): string | number | null {
  if (val === undefined || val === null) {
    if (col.notnull === 1 && col.dflt_value === null) {
      throw new BackupValidationError(
        `Nilai pada kolom wajib '${table}.${col.name}' tidak boleh kosong (null).`
      );
    }
    return null;
  }

  if (typeof val === 'object' || typeof val === 'function' || typeof val === 'symbol') {
    throw new BackupValidationError(
      `Tipe nilai tidak valid pada '${table}.${col.name}': nilai bertipe kompleks tidak diizinkan.`
    );
  }

  const affinity = normalizeColumnAffinity(col.type || '');

  if (affinity === 'INTEGER') {
    if (typeof val === 'boolean') return val ? 1 : 0;
    if (typeof val === 'number') {
      if (!Number.isInteger(val)) {
        throw new BackupValidationError(
          `Tipe kolom '${table}.${col.name}' wajib INTEGER, ditemukan nilai desimal/non-integer.`
        );
      }
      return val;
    }
    if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) {
      const parsed = Number(val.trim());
      if (Number.isSafeInteger(parsed)) return parsed;
    }
    throw new BackupValidationError(
      `Tipe kolom '${table}.${col.name}' wajib INTEGER.`
    );
  }

  if (affinity === 'REAL') {
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        throw new BackupValidationError(`Tipe kolom '${table}.${col.name}' wajib angka REAL yang valid.`);
      }
      return val;
    }
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
    throw new BackupValidationError(`Tipe kolom '${table}.${col.name}' wajib numerik (REAL).`);
  }

  // TEXT
  if (typeof val !== 'string') {
    throw new BackupValidationError(`Tipe kolom '${table}.${col.name}' wajib teks (TEXT).`);
  }
  return val;
}

export function validateBackupBundle(
  bundle: unknown,
  db: DatabaseSync
): {
  tables: string[];
  sanitizedRowsByTable: Map<string, { cols: string[]; rows: Array<Array<string | number | null>> }>;
  decodedFiles: Array<{ bucket: 'photos' | 'documents'; fileName: string; buffer: Buffer }>;
} {
  if (!isPlainObject(bundle)) {
    throw new BackupValidationError('Format file pemulihan tidak valid: objek bundle tidak ditemukan.');
  }

  if (bundle.app !== 'SIFASKES' && bundle.app !== 'REKAP FASKESJAL') {
    throw new BackupValidationError('Identitas aplikasi pada arsip pemulihan tidak dikenali.');
  }

  if (typeof bundle.version !== 'number' || !Number.isInteger(bundle.version) || bundle.version !== BACKUP_BUNDLE_VERSION) {
    throw new BackupValidationError(
      `Versi format arsip cadangan tidak valid atau tidak didukung (wajib versi ${BACKUP_BUNDLE_VERSION}).`
    );
  }

  if (!isPlainObject(bundle.tables)) {
    throw new BackupValidationError('Struktur tabel pada arsip pemulihan tidak valid.');
  }

  const providedTables = Object.keys(bundle.tables);
  if (providedTables.length === 0) {
    throw new BackupValidationError('Arsip pemulihan tidak berisi data tabel apa pun.');
  }

  for (const tableName of providedTables) {
    if (!ALLOWED_BACKUP_TABLES.has(tableName)) {
      throw new BackupValidationError(
        `Nama tabel '${tableName}' tidak terdaftar dalam skema cadangan SIFASKES yang diizinkan.`
      );
    }
  }

  const sanitizedRowsByTable = new Map<
    string,
    { cols: string[]; rows: Array<Array<string | number | null>> }
  >();

  for (const tableName of BACKUP_TABLES_ORDER) {
    if (!Object.prototype.hasOwnProperty.call(bundle.tables, tableName)) continue;
    const rawRows = (bundle.tables as Record<string, unknown>)[tableName];
    if (!Array.isArray(rawRows)) {
      throw new BackupValidationError(`Data tabel '${tableName}' harus berupa daftar baris (array).`);
    }

    const pragmaCols = db.prepare(`PRAGMA table_info(${tableName})`).all() as unknown as TableColumnMeta[];
    if (pragmaCols.length === 0) {
      throw new BackupValidationError(`Tabel '${tableName}' tidak ditemukan pada skema database aktif.`);
    }
    const colMap = new Map<string, TableColumnMeta>();
    for (const c of pragmaCols) {
      colMap.set(c.name, c);
    }

    if (rawRows.length === 0) {
      sanitizedRowsByTable.set(tableName, { cols: [], rows: [] });
      continue;
    }

    const firstRow = rawRows[0];
    if (!isPlainObject(firstRow)) {
      throw new BackupValidationError(`Baris ke-1 pada tabel '${tableName}' harus berupa objek.`);
    }

    // Collect union of validated column keys across rows for consistent prepared SQL per table
    const colSet = new Set<string>();
    for (let rIdx = 0; rIdx < rawRows.length; rIdx++) {
      const row = rawRows[rIdx];
      if (!isPlainObject(row)) {
        throw new BackupValidationError(
          `Baris ke-${rIdx + 1} pada tabel '${tableName}' tidak valid (bukan objek).`
        );
      }
      for (const key of Object.keys(row)) {
        if (!/^[a-zA-Z0-9_]+$/.test(key) || !colMap.has(key)) {
          throw new BackupValidationError(
            `Kolom '${key}' pada tabel '${tableName}' tidak dikenali dalam skema database.`
          );
        }
        colSet.add(key);
      }
    }

    const cols = Array.from(colSet);
    const convertedRows: Array<Array<string | number | null>> = [];

    for (const row of rawRows as Array<Record<string, unknown>>) {
      const tuple: Array<string | number | null> = [];
      for (const colName of cols) {
        const meta = colMap.get(colName)!;
        const rawVal = Object.prototype.hasOwnProperty.call(row, colName) ? row[colName] : null;
        tuple.push(validateAndCoerceColumnValue(tableName, meta, rawVal));
      }
      convertedRows.push(tuple);
    }

    sanitizedRowsByTable.set(tableName, { cols, rows: convertedRows });
  }

  const decodedFiles: Array<{ bucket: 'photos' | 'documents'; fileName: string; buffer: Buffer }> = [];
  if (bundle.files !== undefined) {
    if (!Array.isArray(bundle.files)) {
      throw new BackupValidationError('Daftar berkas (files) pada arsip pemulihan harus berupa array.');
    }
    for (let i = 0; i < bundle.files.length; i++) {
      const item = bundle.files[i];
      if (!isPlainObject(item)) {
        throw new BackupValidationError(`Entri berkas ke-${i + 1} pada arsip tidak valid.`);
      }
      const bucket = item.bucket;
      if (bucket !== 'photos' && bucket !== 'documents') {
        throw new BackupValidationError(
          `Bucket berkas tidak valid pada entri ke-${i + 1}: wajib 'photos' atau 'documents'.`
        );
      }
      const rawName = String(item.file_name ?? '');
      const safeName = path.basename(rawName);
      if (
        !rawName ||
        !safeName ||
        rawName !== safeName ||
        safeName === '.' ||
        safeName === '..' ||
        rawName.includes('/') ||
        rawName.includes('\\')
      ) {
        throw new BackupValidationError(`Nama berkas pada arsip ke-${i + 1} tidak aman atau tidak valid.`);
      }
      if (typeof item.data_base64 !== 'string') {
        throw new BackupValidationError(`Konten base64 berkas '${safeName}' tidak valid.`);
      }
      const cleanedB64 = item.data_base64.replace(/\s+/g, '');
      if (cleanedB64.length > 0 && !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanedB64)) {
        throw new BackupValidationError(`Data base64 untuk berkas '${safeName}' rusak atau tidak valid.`);
      }
      decodedFiles.push({
        bucket,
        fileName: safeName,
        buffer: Buffer.from(cleanedB64, 'base64'),
      });
    }
  }

  return {
    tables: providedTables,
    sanitizedRowsByTable,
    decodedFiles,
  };
}

export function createBackupSnapshot(
  db: DatabaseSync,
  options: {
    backupType?: string;
    storageNote?: string;
    prefix?: string;
    createdById?: number | null;
    createdByUsername?: string;
    backupsDir: string;
    photosDir: string;
    docsDir: string;
    maxRetention?: number;
  }
): BackupSnapshotResult {
  const backupType = options.backupType || 'Paket Lengkap';
  const storageNote = options.storageNote || 'Disimpan ke media penyimpanan lokal/eksternal';
  const prefix = options.prefix || 'BKP';
  const datePart = getLocalDateStamp();
  const suffix = `${String(Date.now()).slice(-6)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const code = `${prefix}-${datePart}-${suffix}`;
  const fileName = `${code}.json`;

  const tablesPayload: Record<string, Array<Record<string, unknown>>> = {};
  for (const table of BACKUP_TABLES_ORDER) {
    tablesPayload[table] = db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
  }

  const filesPayload: BackupFileEntry[] = [];
  if (backupType !== 'Database') {
    for (const [bucket, dir] of [
      ['photos', options.photosDir],
      ['documents', options.docsDir],
    ] as const) {
      if (fs.existsSync(dir)) {
        for (const fn of fs.readdirSync(dir)) {
          const fp = path.resolve(dir, fn);
          if (fp.startsWith(dir + path.sep) && fs.statSync(fp).isFile()) {
            filesPayload.push({
              bucket,
              file_name: fn,
              data_base64: fs.readFileSync(fp).toString('base64'),
            });
          }
        }
      }
    }
  }

  const bundle: BackupBundle = {
    app: 'SIFASKES',
    version: BACKUP_BUNDLE_VERSION,
    institution: 'Kementerian Perhubungan - Ditjen Perhubungan Darat - BPTD Kelas II Sulawesi Selatan',
    backup_code: code,
    backup_type: backupType,
    created_at: new Date().toISOString(),
    created_by: options.createdByUsername || 'system',
    tables: tablesPayload,
    files: filesPayload,
  };

  fs.mkdirSync(options.backupsDir, { recursive: true });
  const jsonStr = JSON.stringify(bundle, null, 2);
  const outPath = path.resolve(options.backupsDir, fileName);
  fs.writeFileSync(outPath, jsonStr, 'utf8');
  const fileSize = Buffer.byteLength(jsonStr, 'utf8');

  db.prepare(
    `INSERT INTO backups (backup_code, backup_type, file_name, file_size, storage_note, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(code, backupType, fileName, fileSize, storageNote, options.createdById ?? null);

  if (options.maxRetention !== undefined) {
    enforceBackupRetention(options.backupsDir, options.maxRetention, db);
  }

  return {
    backup_code: code,
    backup_type: backupType,
    file_name: fileName,
    file_path: outPath,
    file_size: fileSize,
    bundle,
  };
}

export function restoreBackupBundle(
  db: DatabaseSync,
  bundle: unknown,
  options: {
    backupsDir: string;
    photosDir: string;
    docsDir: string;
    actorId?: number | null;
    actorUsername?: string;
    maxRetention?: number;
  }
): {
  restoredTables: string[];
  preRestoreBackup: BackupSnapshotResult;
  restoredFileCount: number;
} {
  assertForeignKeysEnabled(db);

  // 1. Validate complete bundle structure (version, table names, column names & types, file entries)
  //    BEFORE touching or deleting any data.
  const validated = validateBackupBundle(bundle, db);

  // 2. Create mandatory automatic pre-restore backup into storage/backups before any destructive step.
  const preRestoreBackup = createBackupSnapshot(db, {
    backupType: 'Paket Lengkap',
    storageNote: 'Cadangan otomatis sebelum pemulihan data',
    prefix: 'AUTO-PRERESTORE',
    createdById: options.actorId ?? null,
    createdByUsername: options.actorUsername || 'system',
    backupsDir: options.backupsDir,
    photosDir: options.photosDir,
    docsDir: options.docsDir,
    maxRetention: options.maxRetention ?? MAX_BACKUP_RETENTION,
  });

  // 3. Execute full restore atomically in a single DB transaction (BEGIN IMMEDIATE -> COMMIT / ROLLBACK).
  //    PRAGMA defer_foreign_keys = ON keeps FK verification active and validates all links on COMMIT.
  const tablesToProcess = BACKUP_TABLES_ORDER.filter((t) => validated.sanitizedRowsByTable.has(t));
  const deleteOrder = [...tablesToProcess].reverse();

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec('PRAGMA defer_foreign_keys = ON;');

    for (const table of deleteOrder) {
      db.prepare(`DELETE FROM ${table}`).run();
    }

    for (const table of tablesToProcess) {
      const entry = validated.sanitizedRowsByTable.get(table)!;
      if (entry.rows.length === 0 || entry.cols.length === 0) continue;
      const placeholders = entry.cols.map(() => '?').join(', ');
      const stmt = db.prepare(`INSERT INTO ${table} (${entry.cols.join(', ')}) VALUES (${placeholders})`);
      for (const rowValues of entry.rows) {
        stmt.run(...rowValues);
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    assertForeignKeysEnabled(db);
  }

  // 4. Write media files only after DB transaction has cleanly committed
  fs.mkdirSync(options.photosDir, { recursive: true });
  fs.mkdirSync(options.docsDir, { recursive: true });
  for (const fileEntry of validated.decodedFiles) {
    const targetDir = fileEntry.bucket === 'documents' ? options.docsDir : options.photosDir;
    const resolved = path.resolve(targetDir, fileEntry.fileName);
    if (!resolved.startsWith(targetDir + path.sep)) {
      throw new BackupValidationError(`Path tujuan berkas '${fileEntry.fileName}' tidak valid.`);
    }
    fs.writeFileSync(resolved, fileEntry.buffer);
  }

  return {
    restoredTables: tablesToProcess,
    preRestoreBackup,
    restoredFileCount: validated.decodedFiles.length,
  };
}

export function enforceBackupRetention(
  backupsDir: string,
  maxKeep = MAX_BACKUP_RETENTION,
  db?: DatabaseSync
): string[] {
  const clampedMax = Math.min(
    MAX_BACKUP_RETENTION,
    Math.max(1, Number.isFinite(maxKeep) ? Math.floor(maxKeep) : MAX_BACKUP_RETENTION)
  );
  if (!fs.existsSync(backupsDir)) return [];

  const candidates = fs
    .readdirSync(backupsDir)
    .filter((name) => /^(BKP|AUTO)-.*\.json$/i.test(name))
    .map((name) => {
      const fullPath = path.resolve(backupsDir, name);
      const stat = fs.statSync(fullPath);
      return { name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => {
      if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs;
      return b.name.localeCompare(a.name);
    });

  if (candidates.length <= clampedMax) return [];

  const toDelete = candidates.slice(clampedMax);
  const removedNames: string[] = [];
  for (const item of toDelete) {
    try {
      fs.unlinkSync(item.fullPath);
      removedNames.push(item.name);
      if (db) {
        db.prepare('DELETE FROM backups WHERE file_name = ?').run(item.name);
      }
    } catch {
      // Ignore individual cleanup error
    }
  }
  return removedNames;
}

export function parseBackupEnvConfig(env: NodeJS.ProcessEnv = process.env): AutoBackupEnvConfig {
  const enabled = String(env.AUTO_BACKUP_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
  const rawTime = String(env.AUTO_BACKUP_TIME ?? '02:00').trim();
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.test(rawTime) ? rawTime : '02:00';
  const rawRetention = Number(env.AUTO_BACKUP_RETENTION ?? MAX_BACKUP_RETENTION);
  const retention = Math.min(
    MAX_BACKUP_RETENTION,
    Math.max(1, Number.isFinite(rawRetention) ? Math.floor(rawRetention) : MAX_BACKUP_RETENTION)
  );
  return { enabled, time, retention };
}

export function runDailyAutoBackupIfDue(options: {
  db: DatabaseSync;
  backupsDir: string;
  photosDir: string;
  docsDir: string;
  scheduledTime?: string;
  retention?: number;
  now?: Date;
  forceIfMissingToday?: boolean;
}): BackupSnapshotResult | null {
  const now = options.now ?? new Date();
  const scheduledTime = options.scheduledTime || '02:00';
  const [schedH, schedM] = scheduledTime.split(':').map(Number);
  const scheduledMinutes = schedH * 60 + schedM;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  if (!options.forceIfMissingToday && currentMinutes < scheduledMinutes) {
    return null;
  }

  const todayPrefix = `AUTO-${getLocalDateStamp(now)}-`;
  fs.mkdirSync(options.backupsDir, { recursive: true });
  const existingFiles = fs.readdirSync(options.backupsDir);
  const alreadyRanToday = existingFiles.some(
    (name) => name.startsWith(todayPrefix) && name.endsWith('.json')
  );
  if (alreadyRanToday) {
    return null;
  }

  const retention = Math.min(
    MAX_BACKUP_RETENTION,
    Math.max(1, options.retention ?? MAX_BACKUP_RETENTION)
  );

  const snapshot = createBackupSnapshot(options.db, {
    backupType: 'Paket Lengkap',
    storageNote: `Cadangan otomatis harian terjadwal (${scheduledTime})`,
    prefix: 'AUTO',
    createdById: null,
    createdByUsername: 'scheduler',
    backupsDir: options.backupsDir,
    photosDir: options.photosDir,
    docsDir: options.docsDir,
    maxRetention: retention,
  });

  options.db
    .prepare(
      `INSERT INTO audit_logs (user_id, username, activity_type, entity_type, entity_id, summary)
       VALUES (NULL, 'scheduler', 'Backup Otomatis Harian', 'backups', ?, ?)`
    )
    .run(snapshot.backup_code, `Cadangan otomatis harian dibuat (${snapshot.file_name})`);

  return snapshot;
}

export function startDailyBackupScheduler(options: {
  getDb: () => DatabaseSync;
  backupsDir: string;
  photosDir: string;
  docsDir: string;
  config?: AutoBackupEnvConfig;
}): { stop: () => void } {
  const cfg = options.config ?? parseBackupEnvConfig();
  if (!cfg.enabled) {
    return { stop: () => undefined };
  }

  const tick = () => {
    try {
      const db = options.getDb();
      runDailyAutoBackupIfDue({
        db,
        backupsDir: options.backupsDir,
        photosDir: options.photosDir,
        docsDir: options.docsDir,
        scheduledTime: cfg.time,
        retention: cfg.retention,
      });
    } catch (err) {
      console.error('[AUTO-BACKUP] Gagal menjalankan cadangan harian:', (err as Error).message);
    }
  };

  const startupTimer = setTimeout(tick, 10_000);
  startupTimer.unref?.();
  const interval = setInterval(tick, 15 * 60 * 1000);
  interval.unref?.();

  return {
    stop: () => {
      clearTimeout(startupTimer);
      clearInterval(interval);
    },
  };
}
