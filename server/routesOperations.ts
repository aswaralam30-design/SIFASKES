import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import {
  DB_FILE_PATH,
  getDb,
  STORAGE_BACKUPS_DIR,
  STORAGE_DOCS_DIR,
  STORAGE_PHOTOS_DIR,
} from './db';
import {
  createFileDownloadToken,
  FILE_TOKEN_MAX_TTL_SECONDS,
  loadFileDownloadUser,
  requireAuth,
  writeAuditLog,
  type AuthenticatedRequest,
} from './auth';
import {
  BackupValidationError,
  createBackupSnapshot,
  parseBackupEnvConfig,
  restoreBackupBundle,
} from './backupService';
import {
  detectServeMimeFromFile,
  inspectUploadedFileMagic,
  sanitizeDownloadFilename,
} from './fileValidation';
import { normalizeConditionStatus, normalizeOperationalStatus } from '../src/utils/inventoryValidation';

export const operationsRouter = Router();

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, STORAGE_DOCS_DIR);
  },
  filename: (_req, _file, cb) => {
    const uniqueName = `upload-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.tmp`;
    cb(null, uniqueName);
  },
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: { fileSize: 10 * 1024 * 1024 }, // maks 10 MB per file
});

// ======================== PEMERIKSAAN KONDISI ========================
operationsRouter.get('/inspections', requireAuth(), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT i.*, f.name AS facility_name, f.inventory_code,
              fc.name AS category_name, d.name AS district_name,
              rs.segment_name AS road_segment_name
       FROM inspections i
       INNER JOIN facilities f ON f.id = i.facility_id
       INNER JOIN facility_categories fc ON fc.id = f.category_id
       INNER JOIN districts d ON d.id = f.district_id
       LEFT JOIN road_segments rs ON rs.id = f.road_segment_id
       ORDER BY i.inspection_date DESC, i.id DESC`
    )
    .all();
  res.json({ inspections: rows });
});

operationsRouter.post(
  '/inspections',
  requireAuth(['super_admin', 'admin', 'teknisi']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const facilityId = Number(req.body?.facility_id);
    const inspectionDate = String(req.body?.inspection_date || new Date().toISOString().slice(0, 10));
    const physicalCondition = normalizeConditionStatus(String(req.body?.physical_condition || ''), 'Baik');
    const operationalStatus = normalizeOperationalStatus(String(req.body?.operational_status || ''), physicalCondition);
    const inspectorName = String(req.body?.inspector_name || req.user!.full_name).trim();

    if (!facilityId || !req.body?.physical_condition || !req.body?.operational_status) {
      res.status(400).json({ error: 'Fasilitas, kondisi fisik, dan status operasional wajib diisi.' });
      return;
    }

    const code = `INSP-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    const info = db
      .prepare(
        `INSERT INTO inspections (
          inspection_code, facility_id, inspection_date, inspector_id, inspector_name,
          physical_condition, technical_condition, operational_status,
          damage_type, damage_level, follow_up_recommendation, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        facilityId,
        inspectionDate,
        req.user!.id,
        inspectorName,
        physicalCondition,
        req.body?.technical_condition || null,
        operationalStatus,
        req.body?.damage_type || null,
        req.body?.damage_level || null,
        req.body?.follow_up_recommendation || null,
        req.body?.notes || null
      );

    // Sinkronkan kondisi fisik, status operasional & tanggal pemeriksaan terakhir fasilitas
    db.prepare(
      `UPDATE facilities SET
        condition_status = ?, operational_status = ?, last_inspection_date = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(physicalCondition, operationalStatus, inspectionDate, facilityId);

    db.prepare(
      `INSERT INTO facility_history (facility_id, event_type, summary, new_data_json, changed_by, changed_by_name)
       VALUES (?, 'Pemeriksaan Kondisi', ?, ?, ?, ?)`
    ).run(
      facilityId,
      `Pemeriksaan ${code}: Kondisi ${physicalCondition}, Operasional ${operationalStatus}`,
      JSON.stringify({ inspection_code: code, physical_condition: physicalCondition, operational_status: operationalStatus }),
      req.user!.id,
      inspectorName
    );

    writeAuditLog({
      user: req.user,
      activity_type: 'Tambah Pemeriksaan',
      entity_type: 'inspections',
      entity_id: Number(info.lastInsertRowid),
      summary: `Pemeriksaan ${code} pada fasilitas #${facilityId} (Kondisi: ${physicalCondition}, Operasional: ${operationalStatus})`,
      ip_address: req.ip,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid), inspection_code: code });
  }
);

operationsRouter.patch(
  '/inspections/:id',
  requireAuth(['super_admin', 'admin', 'teknisi']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM inspections WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Catatan pemeriksaan tidak ditemukan.' });
      return;
    }

    const inspectionDate = String(req.body?.inspection_date || existing.inspection_date);
    const physicalCondition = req.body?.physical_condition
      ? normalizeConditionStatus(String(req.body.physical_condition), 'Baik')
      : String(existing.physical_condition);
    const operationalStatus = req.body?.operational_status
      ? normalizeOperationalStatus(String(req.body.operational_status), physicalCondition)
      : String(existing.operational_status);

    db.prepare(
      `UPDATE inspections SET
        inspection_date = ?, inspector_name = ?, physical_condition = ?,
        technical_condition = ?, operational_status = ?, damage_type = ?,
        damage_level = ?, follow_up_recommendation = ?, notes = ?
       WHERE id = ?`
    ).run(
      inspectionDate,
      String(req.body?.inspector_name || existing.inspector_name).trim(),
      physicalCondition,
      req.body?.technical_condition !== undefined ? req.body.technical_condition || null : existing.technical_condition,
      operationalStatus,
      req.body?.damage_type !== undefined ? req.body.damage_type || null : existing.damage_type,
      req.body?.damage_level !== undefined ? req.body.damage_level || null : existing.damage_level,
      req.body?.follow_up_recommendation !== undefined
        ? req.body.follow_up_recommendation || null
        : existing.follow_up_recommendation,
      req.body?.notes !== undefined ? req.body.notes || null : existing.notes,
      id
    );

    const facId = Number(existing.facility_id);
    db.prepare(
      `UPDATE facilities SET condition_status = ?, operational_status = ?, last_inspection_date = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(physicalCondition, operationalStatus, inspectionDate, facId);

    writeAuditLog({
      user: req.user,
      activity_type: 'Perbarui Pemeriksaan',
      entity_type: 'inspections',
      entity_id: id,
      summary: `Memperbarui pemeriksaan ${existing.inspection_code}`,
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

operationsRouter.patch(
  '/damages/:id',
  requireAuth(['super_admin', 'admin', 'teknisi']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM damages WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Laporan kerusakan tidak ditemukan.' });
      return;
    }

    const damageLocation = String(req.body?.damage_location || existing.damage_location).trim();
    const description = String(req.body?.description || existing.description).trim();
    if (!damageLocation || !description) {
      res.status(400).json({ error: 'Lokasi dan uraian kerusakan wajib diisi.' });
      return;
    }

    db.prepare(
      `UPDATE damages SET
        report_date = ?, damage_location = ?, damage_type = ?, description = ?,
        cause = ?, priority = ?, handling_recommendation = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      String(req.body?.report_date || existing.report_date),
      damageLocation,
      req.body?.damage_type !== undefined ? req.body.damage_type || null : existing.damage_type,
      description,
      req.body?.cause !== undefined ? req.body.cause || null : existing.cause,
      String(req.body?.priority || existing.priority),
      req.body?.handling_recommendation !== undefined
        ? req.body.handling_recommendation || null
        : existing.handling_recommendation,
      id
    );

    writeAuditLog({
      user: req.user,
      activity_type: 'Perbarui Laporan Kerusakan',
      entity_type: 'damages',
      entity_id: id,
      summary: `Memperbarui laporan ${existing.report_number}`,
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

operationsRouter.delete(
  '/damages/:id',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT report_number FROM damages WHERE id = ?').get(id) as
      | { report_number: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Laporan kerusakan tidak ditemukan.' });
      return;
    }
    db.prepare('DELETE FROM damages WHERE id = ?').run(id);
    writeAuditLog({
      user: req.user,
      activity_type: 'Hapus Laporan Kerusakan',
      entity_type: 'damages',
      entity_id: id,
      summary: `Menghapus laporan ${existing.report_number}`,
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

operationsRouter.delete(
  '/inspections/:id',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT inspection_code FROM inspections WHERE id = ?').get(id) as
      | { inspection_code: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Catatan pemeriksaan tidak ditemukan.' });
      return;
    }
    db.prepare('DELETE FROM inspections WHERE id = ?').run(id);
    writeAuditLog({
      user: req.user,
      activity_type: 'Hapus Pemeriksaan',
      entity_type: 'inspections',
      entity_id: id,
      summary: `Menghapus pemeriksaan ${existing.inspection_code}`,
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

// ======================== KERUSAKAN & REKOMENDASI ========================
operationsRouter.get('/damages', requireAuth(), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT dm.*, f.name AS facility_name, f.inventory_code, f.district_id, f.road_segment_id,
              fc.code AS category_code, fc.name AS category_name, d.name AS district_name,
              rs.segment_name, u.full_name AS reported_by_name
       FROM damages dm
       INNER JOIN facilities f ON f.id = dm.facility_id
       INNER JOIN facility_categories fc ON fc.id = f.category_id
       INNER JOIN districts d ON d.id = f.district_id
       LEFT JOIN road_segments rs ON rs.id = f.road_segment_id
       LEFT JOIN users u ON u.id = dm.reported_by
       ORDER BY dm.report_date DESC, dm.id DESC`
    )
    .all();

  const history = db
    .prepare('SELECT * FROM damage_status_history ORDER BY changed_at DESC')
    .all();

  res.json({ damages: rows, history });
});

operationsRouter.post(
  '/damages',
  requireAuth(['super_admin', 'admin', 'teknisi']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const facilityId = Number(req.body?.facility_id);
    const reportDate = String(req.body?.report_date || new Date().toISOString().slice(0, 10));
    const damageLocation = String(req.body?.damage_location || '').trim();
    const description = String(req.body?.description || '').trim();
    const priority = String(req.body?.priority || 'Sedang');

    if (!facilityId || !damageLocation || !description) {
      res.status(400).json({ error: 'Fasilitas, lokasi kerusakan, dan uraian kerusakan wajib diisi.' });
      return;
    }

    const reportNumber = `KRK-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    const info = db
      .prepare(
        `INSERT INTO damages (
          report_number, report_date, facility_id, damage_location, damage_type,
          description, cause, priority, handling_recommendation, follow_up_status, reported_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu', ?)`
      )
      .run(
        reportNumber,
        reportDate,
        facilityId,
        damageLocation,
        req.body?.damage_type || null,
        description,
        req.body?.cause || null,
        priority,
        req.body?.handling_recommendation || null,
        req.user!.id
      );

    const damageId = Number(info.lastInsertRowid);
    db.prepare(
      `INSERT INTO damage_status_history (damage_id, previous_status, new_status, changed_by, changed_by_name, notes)
       VALUES (?, NULL, 'Menunggu', ?, ?, ?)`
    ).run(damageId, req.user!.id, req.user!.full_name, 'Laporan kerusakan dibuat');

    writeAuditLog({
      user: req.user,
      activity_type: 'Tambah Kerusakan',
      entity_type: 'damages',
      entity_id: damageId,
      summary: `Laporan kerusakan ${reportNumber} (${priority})`,
      ip_address: req.ip,
    });

    res.status(201).json({ id: damageId, report_number: reportNumber });
  }
);

operationsRouter.patch(
  '/damages/:id/status',
  requireAuth(['super_admin', 'admin', 'teknisi']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, report_number, follow_up_status FROM damages WHERE id = ?').get(id) as
      | { id: number; report_number: string; follow_up_status: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Laporan kerusakan tidak ditemukan.' });
      return;
    }

    const nextStatus = String(req.body?.follow_up_status || '').trim();
    if (!nextStatus) {
      res.status(400).json({ error: 'Status tindak lanjut wajib dipilih.' });
      return;
    }

    db.prepare("UPDATE damages SET follow_up_status = ?, updated_at = datetime('now') WHERE id = ?").run(
      nextStatus,
      id
    );
    db.prepare(
      `INSERT INTO damage_status_history (damage_id, previous_status, new_status, changed_by, changed_by_name, notes)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, existing.follow_up_status, nextStatus, req.user!.id, req.user!.full_name, req.body?.notes || null);

    writeAuditLog({
      user: req.user,
      activity_type: 'Ubah Status Kerusakan',
      entity_type: 'damages',
      entity_id: id,
      summary: `Status ${existing.report_number}: ${existing.follow_up_status} -> ${nextStatus}`,
      ip_address: req.ip,
    });

    res.json({ ok: true });
  }
);

// ======================== PERBAIKAN & PEMELIHARAAN ========================
operationsRouter.get('/maintenance', requireAuth(), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT m.*, f.name AS facility_name, f.inventory_code,
              fc.code AS category_code, fc.name AS category_name, d.name AS district_name,
              dm.report_number AS damage_report_number
       FROM maintenance_activities m
       INNER JOIN facilities f ON f.id = m.facility_id
       INNER JOIN facility_categories fc ON fc.id = f.category_id
       INNER JOIN districts d ON d.id = f.district_id
       LEFT JOIN damages dm ON dm.id = m.damage_id
       ORDER BY m.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const enriched = rows.map((m) => {
    m.details = db.prepare('SELECT * FROM maintenance_details WHERE maintenance_id = ?').all(Number(m.id));
    return m;
  });

  res.json({ maintenance: enriched });
});

operationsRouter.post(
  '/maintenance',
  requireAuth(['super_admin', 'admin', 'teknisi']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const facilityId = Number(req.body?.facility_id);
    const workLocation = String(req.body?.work_location || '').trim();
    const workType = String(req.body?.work_type || 'Perbaikan');
    const workDescription = String(req.body?.work_description || '').trim();

    if (!facilityId || !workLocation || !workDescription) {
      res.status(400).json({ error: 'Fasilitas, lokasi pekerjaan, dan uraian pekerjaan wajib diisi.' });
      return;
    }

    const workNumber = `PKJ-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    const status = String(req.body?.status || 'Menunggu');
    const conditionBefore = req.body?.condition_before
      ? normalizeConditionStatus(String(req.body.condition_before), 'Rusak Ringan')
      : null;
    const damageType = req.body?.damage_type ? String(req.body.damage_type).trim() : null;
    const conditionAfter = req.body?.condition_after
      ? normalizeConditionStatus(String(req.body.condition_after), 'Baik')
      : null;
    const totalCost =
      req.body?.total_cost !== undefined && req.body?.total_cost !== null && req.body?.total_cost !== ''
        ? Number(req.body.total_cost)
        : null;

    const info = db
      .prepare(
        `INSERT INTO maintenance_activities (
          work_number, facility_id, damage_id, work_location, work_type,
          start_date, target_date, completion_date, technician_id, technician_name,
          work_description, condition_before, damage_type, condition_after,
          total_cost, work_result, status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        workNumber,
        facilityId,
        req.body?.damage_id ? Number(req.body.damage_id) : null,
        workLocation,
        workType,
        req.body?.start_date || null,
        req.body?.target_date || null,
        req.body?.completion_date || null,
        req.body?.technician_id ? Number(req.body.technician_id) : req.user!.id,
        req.body?.technician_name || req.user!.full_name,
        workDescription,
        conditionBefore,
        damageType,
        conditionAfter,
        Number.isFinite(totalCost) ? totalCost : null,
        req.body?.work_result || null,
        status,
        req.user!.id
      );

    const maintId = Number(info.lastInsertRowid);
    const details = Array.isArray(req.body?.details) ? req.body.details : [];
    const insDet = db.prepare(
      `INSERT INTO maintenance_details (maintenance_id, material_name, specification, quantity, unit, unit_cost, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const det of details) {
      if (!det.material_name) continue;
      insDet.run(
        maintId,
        String(det.material_name).trim(),
        det.specification || null,
        Number(det.quantity || 1),
        det.unit || 'Unit',
        det.unit_cost !== undefined && det.unit_cost !== '' ? Number(det.unit_cost) : null,
        det.notes || null
      );
    }

    if (req.body?.damage_id && status) {
      db.prepare("UPDATE damages SET follow_up_status = ?, updated_at = datetime('now') WHERE id = ?").run(
        status,
        Number(req.body.damage_id)
      );
    }

    if (status === 'Dalam proses') {
      db.prepare("UPDATE facilities SET operational_status = 'Dalam Perbaikan', updated_at = datetime('now') WHERE id = ?").run(
        facilityId
      );
    } else if (status === 'Selesai') {
      const targetCond = conditionAfter || 'Baik';
      const targetOp = normalizeOperationalStatus(undefined, targetCond);
      db.prepare(
        "UPDATE facilities SET condition_status = ?, operational_status = ?, last_inspection_date = COALESCE(?, last_inspection_date), updated_at = datetime('now') WHERE id = ?"
      ).run(targetCond, targetOp, req.body?.completion_date || new Date().toISOString().slice(0, 10), facilityId);
    }

    db.prepare(
      `INSERT INTO facility_history (facility_id, event_type, summary, new_data_json, changed_by, changed_by_name)
       VALUES (?, 'Perbaikan & Pemeliharaan', ?, ?, ?, ?)`
    ).run(
      facilityId,
      `Pekerjaan ${workNumber} (${workType} - ${status})`,
      JSON.stringify({ work_number: workNumber, condition_before: conditionBefore, condition_after: conditionAfter, status }),
      req.user!.id,
      req.body?.technician_name || req.user!.full_name
    );

    writeAuditLog({
      user: req.user,
      activity_type: 'Tambah Pekerjaan Pemeliharaan',
      entity_type: 'maintenance_activities',
      entity_id: maintId,
      summary: `Pekerjaan ${workNumber} (${workType} - ${status})`,
      ip_address: req.ip,
    });

    res.status(201).json({ id: maintId, work_number: workNumber });
  }
);

operationsRouter.patch(
  '/maintenance/:id',
  requireAuth(['super_admin', 'admin', 'teknisi']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM maintenance_activities WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Data pekerjaan tidak ditemukan.' });
      return;
    }

    const nextStatus = String(req.body?.status || existing.status);
    const completionDate =
      nextStatus === 'Selesai'
        ? req.body?.completion_date || new Date().toISOString().slice(0, 10)
        : req.body?.completion_date || existing.completion_date;
    const conditionAfter = req.body?.condition_after
      ? normalizeConditionStatus(String(req.body.condition_after), 'Baik')
      : existing.condition_after
      ? String(existing.condition_after)
      : req.body?.mark_facility_good
      ? 'Baik'
      : null;

    const conditionBefore = req.body?.condition_before
      ? normalizeConditionStatus(String(req.body.condition_before), 'Rusak Ringan')
      : existing.condition_before
      ? String(existing.condition_before)
      : null;

    db.prepare(
      `UPDATE maintenance_activities SET
        work_location = COALESCE(?, work_location),
        work_type = COALESCE(?, work_type),
        start_date = COALESCE(?, start_date),
        target_date = COALESCE(?, target_date),
        technician_id = COALESCE(?, technician_id),
        technician_name = COALESCE(?, technician_name),
        work_description = COALESCE(?, work_description),
        condition_before = ?,
        damage_type = COALESCE(?, damage_type),
        status = ?, work_result = ?, completion_date = ?,
        condition_after = COALESCE(?, condition_after),
        total_cost = COALESCE(?, total_cost),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      req.body?.work_location ? String(req.body.work_location).trim() : null,
      req.body?.work_type ? String(req.body.work_type) : null,
      req.body?.start_date !== undefined ? req.body.start_date || null : null,
      req.body?.target_date !== undefined ? req.body.target_date || null : null,
      req.body?.technician_id ? Number(req.body.technician_id) : null,
      req.body?.technician_name ? String(req.body.technician_name).trim() : null,
      req.body?.work_description ? String(req.body.work_description).trim() : null,
      conditionBefore,
      req.body?.damage_type !== undefined ? req.body.damage_type || null : null,
      nextStatus,
      req.body?.work_result !== undefined ? req.body.work_result : existing.work_result,
      completionDate,
      conditionAfter,
      req.body?.total_cost !== undefined && req.body?.total_cost !== '' ? Number(req.body.total_cost) : null,
      id
    );

    if (Array.isArray(req.body?.new_materials)) {
      const insDet = db.prepare(
        `INSERT INTO maintenance_details (maintenance_id, material_name, specification, quantity, unit, unit_cost, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const det of req.body.new_materials) {
        if (!det.material_name) continue;
        insDet.run(
          id,
          String(det.material_name).trim(),
          det.specification || null,
          Number(det.quantity || 1),
          det.unit || 'Unit',
          det.unit_cost !== undefined && det.unit_cost !== '' ? Number(det.unit_cost) : null,
          det.notes || null
        );
      }
    }

    if (existing.damage_id) {
      db.prepare("UPDATE damages SET follow_up_status = ?, updated_at = datetime('now') WHERE id = ?").run(
        nextStatus,
        Number(existing.damage_id)
      );
    }

    const facilityId = Number(existing.facility_id);
    if (nextStatus === 'Dalam proses') {
      db.prepare("UPDATE facilities SET operational_status = 'Dalam Perbaikan', updated_at = datetime('now') WHERE id = ?").run(
        facilityId
      );
    } else if (nextStatus === 'Selesai') {
      const targetCond = conditionAfter || (req.body?.mark_facility_good ? 'Baik' : null);
      if (targetCond) {
        const targetOp = normalizeOperationalStatus(undefined, targetCond);
        db.prepare(
          "UPDATE facilities SET condition_status = ?, operational_status = ?, last_inspection_date = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(targetCond, targetOp, String(completionDate || new Date().toISOString().slice(0, 10)), facilityId);
      } else {
        db.prepare(
          "UPDATE facilities SET operational_status = 'Berfungsi Normal', last_inspection_date = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(String(completionDate || new Date().toISOString().slice(0, 10)), facilityId);
      }
    }

    db.prepare(
      `INSERT INTO facility_history (facility_id, event_type, summary, new_data_json, changed_by, changed_by_name)
       VALUES (?, 'Perbaikan & Pemeliharaan', ?, ?, ?, ?)`
    ).run(
      facilityId,
      `Pembaruan Pekerjaan ${existing.work_number}: status ${nextStatus}${conditionAfter ? ` (Kondisi akhir: ${conditionAfter})` : ''}`,
      JSON.stringify({ work_number: existing.work_number, status: nextStatus, condition_after: conditionAfter }),
      req.user!.id,
      req.user!.full_name
    );

    writeAuditLog({
      user: req.user,
      activity_type: 'Perbarui Status Pekerjaan',
      entity_type: 'maintenance_activities',
      entity_id: id,
      summary: `Pekerjaan ${existing.work_number} diperbarui menjadi '${nextStatus}'`,
      ip_address: req.ip,
    });

    res.json({ ok: true });
  }
);

operationsRouter.delete(
  '/maintenance/:id',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT work_number FROM maintenance_activities WHERE id = ?').get(id) as
      | { work_number: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Data pekerjaan tidak ditemukan.' });
      return;
    }
    db.prepare('DELETE FROM maintenance_activities WHERE id = ?').run(id);
    writeAuditLog({
      user: req.user,
      activity_type: 'Hapus Pekerjaan Pemeliharaan',
      entity_type: 'maintenance_activities',
      entity_id: id,
      summary: `Menghapus pekerjaan ${existing.work_number}`,
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

// ======================== JADWAL PEMELIHARAAN ========================
operationsRouter.get('/schedules', requireAuth(), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ms.*, f.name AS facility_name, f.inventory_code, d.name AS district_name,
              u.full_name AS assigned_name
       FROM maintenance_schedules ms
       INNER JOIN facilities f ON f.id = ms.facility_id
       INNER JOIN districts d ON d.id = f.district_id
       LEFT JOIN users u ON u.id = ms.assigned_to
       ORDER BY ms.planned_date ASC`
    )
    .all();
  res.json({ schedules: rows });
});

operationsRouter.post(
  '/schedules',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const facilityId = Number(req.body?.facility_id);
    const scheduleType = String(req.body?.schedule_type || 'Pemeriksaan Rutin');
    const plannedDate = String(req.body?.planned_date || '');

    if (!facilityId || !plannedDate) {
      res.status(400).json({ error: 'Fasilitas dan tanggal rencana wajib diisi.' });
      return;
    }

    const code = `JDW-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    const info = db
      .prepare(
        `INSERT INTO maintenance_schedules (
          schedule_code, facility_id, schedule_type, planned_date, due_date, assigned_to, status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, 'Terjadwal', ?, ?)`
      )
      .run(
        code,
        facilityId,
        scheduleType,
        plannedDate,
        req.body?.due_date || null,
        req.body?.assigned_to ? Number(req.body.assigned_to) : null,
        req.body?.notes || null,
        req.user!.id
      );

    writeAuditLog({
      user: req.user,
      activity_type: 'Tambah Jadwal Pemeliharaan',
      entity_type: 'maintenance_schedules',
      entity_id: Number(info.lastInsertRowid),
      summary: `Jadwal ${code} (${scheduleType} pada ${plannedDate})`,
      ip_address: req.ip,
    });

    res.status(201).json({ id: Number(info.lastInsertRowid), schedule_code: code });
  }
);

operationsRouter.patch(
  '/schedules/:id',
  requireAuth(['super_admin', 'admin', 'teknisi']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM maintenance_schedules WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Jadwal pemeliharaan tidak ditemukan.' });
      return;
    }
    const status = req.body?.status ? String(req.body.status).trim() : String(existing.status);
    const scheduleType = req.body?.schedule_type
      ? String(req.body.schedule_type)
      : String(existing.schedule_type);
    const plannedDate = req.body?.planned_date
      ? String(req.body.planned_date)
      : String(existing.planned_date);
    const dueDate =
      req.body?.due_date !== undefined
        ? req.body.due_date
          ? String(req.body.due_date)
          : null
        : (existing.due_date as string | null);
    const assignedTo =
      req.body?.assigned_to !== undefined
        ? req.body.assigned_to
          ? Number(req.body.assigned_to)
          : null
        : (existing.assigned_to as number | null);
    const notes =
      req.body?.notes !== undefined
        ? req.body.notes
          ? String(req.body.notes)
          : null
        : (existing.notes as string | null);

    db.prepare(
      `UPDATE maintenance_schedules SET
        schedule_type = ?, planned_date = ?, due_date = ?, assigned_to = ?, status = ?, notes = ?
       WHERE id = ?`
    ).run(scheduleType, plannedDate, dueDate, assignedTo, status, notes, id);
    writeAuditLog({
      user: req.user,
      activity_type: 'Ubah Jadwal Pemeliharaan',
      entity_type: 'maintenance_schedules',
      entity_id: id,
      summary: `Jadwal ${existing.schedule_code} diperbarui (status: ${status})`,
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

operationsRouter.delete(
  '/schedules/:id',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT schedule_code FROM maintenance_schedules WHERE id = ?').get(id) as
      | { schedule_code: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Jadwal pemeliharaan tidak ditemukan.' });
      return;
    }
    db.prepare('DELETE FROM maintenance_schedules WHERE id = ?').run(id);
    writeAuditLog({
      user: req.user,
      activity_type: 'Hapus Jadwal Pemeliharaan',
      entity_type: 'maintenance_schedules',
      entity_id: id,
      summary: `Menghapus jadwal ${existing.schedule_code}`,
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

// ======================== PENGELOLAAN FOTO & DOKUMEN ========================
operationsRouter.get('/media', requireAuth(), (_req, res) => {
  const db = getDb();
  const photos = db.prepare('SELECT * FROM photos ORDER BY created_at DESC').all();
  const documents = db.prepare('SELECT * FROM documents ORDER BY created_at DESC').all();
  res.json({ photos, documents });
});

operationsRouter.post(
  '/media/upload',
  requireAuth(),
  uploadMiddleware.single('file'),
  (req: AuthenticatedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'File unggahan tidak ditemukan.' });
      return;
    }

    const kind = req.body?.upload_kind === 'document' ? 'document' : 'photo';
    const isPhoto = kind === 'photo';
    const magic = inspectUploadedFileMagic(req.file.path, req.file.originalname, kind);

    if (!magic.valid) {
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      res.status(400).json({ error: magic.error });
      return;
    }

    const targetDir = isPhoto ? STORAGE_PHOTOS_DIR : STORAGE_DOCS_DIR;
    const finalFileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${magic.ext}`;
    const finalPath = path.resolve(targetDir, finalFileName);
    fs.renameSync(req.file.path, finalPath);

    const db = getDb();
    const entityType = String(req.body?.entity_type || 'facility');
    const entityId = Number(req.body?.entity_id || 1);
    const relativePath = isPhoto
      ? `/api/files/photos/${finalFileName}`
      : `/api/files/documents/${finalFileName}`;

    if (isPhoto) {
      const photoCategory = String(req.body?.photo_category || 'Kondisi Lapangan');
      const info = db
        .prepare(
          `INSERT INTO photos (
            entity_type, entity_id, photo_category, file_name, file_path, mime_type,
            file_size, caption, taken_date, uploaded_by, uploader_name
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          entityType,
          entityId,
          photoCategory,
          req.file.originalname,
          relativePath,
          magic.mime,
          req.file.size,
          req.body?.caption || null,
          req.body?.taken_date || new Date().toISOString().slice(0, 10),
          req.user!.id,
          req.user!.full_name
        );

      writeAuditLog({
        user: req.user,
        activity_type: 'Unggah Foto',
        entity_type: 'photos',
        entity_id: Number(info.lastInsertRowid),
        summary: `Mengunggah foto '${req.file.originalname}' (${photoCategory})`,
        ip_address: req.ip,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid), file_path: relativePath });
    } else {
      const title = String(req.body?.title || req.file.originalname).trim();
      const info = db
        .prepare(
          `INSERT INTO documents (
            entity_type, entity_id, title, file_name, file_path, mime_type,
            file_size, document_date, uploaded_by, uploader_name
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          entityType,
          entityId,
          title,
          req.file.originalname,
          relativePath,
          magic.mime,
          req.file.size,
          req.body?.document_date || new Date().toISOString().slice(0, 10),
          req.user!.id,
          req.user!.full_name
        );

      writeAuditLog({
        user: req.user,
        activity_type: 'Unggah Dokumen',
        entity_type: 'documents',
        entity_id: Number(info.lastInsertRowid),
        summary: `Mengunggah dokumen '${title}'`,
        ip_address: req.ip,
      });

      res.status(201).json({ id: Number(info.lastInsertRowid), file_path: relativePath });
    }
  }
);

operationsRouter.post('/files/token', requireAuth(), (req: AuthenticatedRequest, res) => {
  const rawPath = String(req.body?.file_path || '').trim();
  const cleanPath = rawPath.split('?')[0].split('#')[0];

  const fileMatch = cleanPath.match(/^\/api\/files\/(photos|documents)\/([^/]+)$/);
  const backupMatch = cleanPath.match(/^\/api\/backups\/download\/([^/]+)$/);

  let targetPath: string | null = null;
  let resolved: string | null = null;
  let baseDir: string | null = null;

  if (fileMatch) {
    const bucket = fileMatch[1] === 'documents' ? 'documents' : 'photos';
    baseDir = bucket === 'documents' ? STORAGE_DOCS_DIR : STORAGE_PHOTOS_DIR;
    const safeName = path.basename(decodeURIComponent(fileMatch[2]));
    resolved = path.resolve(baseDir, safeName);
    targetPath = `/api/files/${bucket}/${safeName}`;
  } else if (backupMatch) {
    if (req.user!.role !== 'super_admin') {
      res.status(403).json({ error: 'Hanya Super Admin yang dapat mengunduh berkas backup.' });
      return;
    }
    baseDir = STORAGE_BACKUPS_DIR;
    const safeName = path.basename(decodeURIComponent(backupMatch[1]));
    resolved = path.resolve(baseDir, safeName);
    targetPath = `/api/backups/download/${safeName}`;
  } else {
    res.status(400).json({ error: 'Path berkas tidak valid.' });
    return;
  }

  if (!baseDir || !resolved || !resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Berkas tidak ditemukan.' });
    return;
  }

  const issued = createFileDownloadToken(req.user!.id, targetPath, FILE_TOKEN_MAX_TTL_SECONDS);
  res.json({
    download_token: issued.token,
    expires_in: issued.expiresIn,
    url: `${targetPath}?ft=${encodeURIComponent(issued.token)}`,
  });
});

operationsRouter.get('/files/:bucket/:filename', (req, res) => {
  if (req.params.bucket !== 'photos' && req.params.bucket !== 'documents') {
    res.status(404).json({ error: 'Kategori berkas tidak ditemukan.' });
    return;
  }
  const bucket = req.params.bucket;
  const baseDir = bucket === 'documents' ? STORAGE_DOCS_DIR : STORAGE_PHOTOS_DIR;
  const safeName = path.basename(String(req.params.filename || ''));
  const expectedPath = `/api/files/${bucket}/${safeName}`;

  const authRes = loadFileDownloadUser(req, expectedPath);
  if (!authRes.user) {
    res.status(authRes.statusCode).json({
      error:
        authRes.statusCode === 403
          ? 'Anda tidak memiliki hak akses untuk berkas ini.'
          : 'Token akses berkas tidak valid atau sudah kedaluwarsa.',
    });
    return;
  }

  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Berkas tidak ditemukan.' });
    return;
  }

  const mime = detectServeMimeFromFile(resolved, bucket);
  if (!mime) {
    res.status(415).json({ error: 'Format berkas tersimpan tidak valid atau rusak.' });
    return;
  }

  const db = getDb();
  const metaRow =
    bucket === 'photos'
      ? (db.prepare('SELECT file_name FROM photos WHERE file_path = ? LIMIT 1').get(expectedPath) as
          | { file_name?: string }
          | undefined)
      : (db.prepare('SELECT file_name FROM documents WHERE file_path = ? LIMIT 1').get(expectedPath) as
          | { file_name?: string }
          | undefined);
  const downloadName = sanitizeDownloadFilename(metaRow?.file_name || safeName);

  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `${bucket === 'photos' ? 'inline' : 'attachment'}; filename="${downloadName}"`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(resolved);
});

// ======================== AUDIT LOGS & BACKUP/PEMULIHAN ========================
operationsRouter.get('/audit-logs', requireAuth(['super_admin', 'admin']), (_req, res) => {
  const db = getDb();
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300').all();
  res.json({ audit_logs: logs });
});

operationsRouter.post(
  '/audit-logs/export-event',
  requireAuth(),
  (req: AuthenticatedRequest, res) => {
    writeAuditLog({
      user: req.user,
      activity_type: 'Ekspor Laporan',
      entity_type: 'reports',
      entity_id: req.body?.report_type || 'laporan',
      summary: String(req.body?.summary || 'Mengekspor laporan'),
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

operationsRouter.get('/backups', requireAuth(['super_admin']), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT b.*, u.full_name AS created_by_name
       FROM backups b LEFT JOIN users u ON u.id = b.created_by
       ORDER BY b.created_at DESC`
    )
    .all();
  res.json({ backups: rows });
});

operationsRouter.post('/backups/create', requireAuth(['super_admin']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const backupType = String(req.body?.backup_type || 'Paket Lengkap');
  const storageNote = String(req.body?.storage_note || 'Disimpan ke media penyimpanan eksternal kantor');
  const cfg = parseBackupEnvConfig();

  const snapshot = createBackupSnapshot(db, {
    backupType,
    storageNote,
    prefix: 'BKP',
    createdById: req.user!.id,
    createdByUsername: req.user!.username,
    backupsDir: STORAGE_BACKUPS_DIR,
    photosDir: STORAGE_PHOTOS_DIR,
    docsDir: STORAGE_DOCS_DIR,
    maxRetention: cfg.retention,
  });

  writeAuditLog({
    user: req.user,
    activity_type: 'Backup Data',
    entity_type: 'backups',
    entity_id: snapshot.backup_code,
    summary: `Membuat backup '${backupType}' (${snapshot.backup_code})`,
    ip_address: req.ip,
  });

  res.status(201).json({
    backup_code: snapshot.backup_code,
    file_name: snapshot.file_name,
    file_size: snapshot.file_size,
    bundle: snapshot.bundle,
  });
});

operationsRouter.get('/backups/download/:fileName', (req, res) => {
  const safeName = path.basename(String(req.params.fileName || ''));
  const expectedPath = `/api/backups/download/${safeName}`;
  const authRes = loadFileDownloadUser(req, expectedPath, ['super_admin']);
  if (!authRes.user) {
    res.status(authRes.statusCode).json({
      error:
        authRes.statusCode === 403
          ? 'Hanya Super Admin yang dapat mengunduh berkas backup.'
          : 'Token akses berkas backup tidak valid atau sudah kedaluwarsa.',
    });
    return;
  }

  const resolved = path.resolve(STORAGE_BACKUPS_DIR, safeName);
  if (!resolved.startsWith(STORAGE_BACKUPS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Berkas backup tidak ditemukan.' });
    return;
  }
  const cleanName = sanitizeDownloadFilename(safeName);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${cleanName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(resolved);
});

operationsRouter.get('/backups/download-sqlite', requireAuth(['super_admin']), (req: AuthenticatedRequest, res) => {
  if (!fs.existsSync(DB_FILE_PATH)) {
    res.status(404).json({ error: 'Berkas database tidak ditemukan.' });
    return;
  }
  writeAuditLog({
    user: req.user,
    activity_type: 'Unduh Salinan Database',
    entity_type: 'backups',
    entity_id: 'sqlite',
    summary: 'Mengunduh salinan database untuk penyimpanan eksternal',
    ip_address: req.ip,
  });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.download(DB_FILE_PATH, `sifaskes_${new Date().toISOString().slice(0, 10)}.db`);
});

operationsRouter.post('/backups/restore', requireAuth(['super_admin']), (req: AuthenticatedRequest, res) => {
  const bundle = req.body?.bundle;
  const db = getDb();
  const cfg = parseBackupEnvConfig();

  try {
    const result = restoreBackupBundle(db, bundle, {
      backupsDir: STORAGE_BACKUPS_DIR,
      photosDir: STORAGE_PHOTOS_DIR,
      docsDir: STORAGE_DOCS_DIR,
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      maxRetention: cfg.retention,
    });

    writeAuditLog({
      user: req.user,
      activity_type: 'Pemulihan Data',
      entity_type: 'backups',
      entity_id: String((bundle as { backup_code?: string })?.backup_code || 'restore'),
      summary: `Pemulihan data dari arsip '${String((bundle as { backup_code?: string })?.backup_code || 'unggah manual')}' berhasil (pra-pemulihan: ${result.preRestoreBackup.backup_code})`,
      ip_address: req.ip,
    });

    res.json({
      ok: true,
      pre_restore_backup: result.preRestoreBackup.file_name,
      restored_tables: result.restoredTables.length,
      restored_files: result.restoredFileCount,
    });
  } catch (err) {
    if (err instanceof BackupValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: `Pemulihan gagal: ${(err as Error).message}` });
  }
});
