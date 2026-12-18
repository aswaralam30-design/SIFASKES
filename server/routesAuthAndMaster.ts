import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import { getDb, STORAGE_PHOTOS_DIR } from './db';
import {
  ALLOWED_ROLES,
  createAuthToken,
  hashPassword,
  isBootstrapTokenConfigured,
  loadUserFromRequest,
  requireAuth,
  verifyBootstrapToken,
  verifyPassword,
  writeAuditLog,
  type AuthenticatedRequest,
} from './auth';
import { inspectUploadedFileMagic } from './fileValidation';
import { loginRateLimiter } from './rateLimiter';

export const authAndMasterRouter = Router();

const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, STORAGE_PHOTOS_DIR),
    filename: (_req, _file, cb) => {
      cb(null, `avatar-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.tmp`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// Status aktivasi awal & user aktif
authAndMasterRouter.get('/auth/status', (req, res) => {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  const user = loadUserFromRequest(req);
  res.json({
    needsBootstrap: countRow.cnt === 0,
    bootstrapConfigured: isBootstrapTokenConfigured(),
    user,
  });
});

// Aktivasi awal Super Admin (hanya berlaku satu kali saat tabel users masih kosong)
authAndMasterRouter.post('/auth/bootstrap', (req, res) => {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (countRow.cnt > 0) {
    res.status(403).json({ error: 'Aktivasi awal Super Admin sudah terkunci karena akun telah tersedia.' });
    return;
  }

  const submittedToken = req.body?.bootstrap_token ?? req.headers['x-bootstrap-token'];
  const tokenCheck = verifyBootstrapToken(submittedToken);
  if (!tokenCheck.configured) {
    res.status(503).json({
      error:
        'Aktivasi Super Admin dinonaktifkan karena variabel BOOTSTRAP_TOKEN belum dikonfigurasi pada server.',
    });
    return;
  }
  if (!tokenCheck.valid) {
    writeAuditLog({
      activity_type: 'Aktivasi Super Admin Ditolak',
      entity_type: 'users',
      summary: 'Percobaan aktivasi awal Super Admin gagal karena BOOTSTRAP_TOKEN tidak sesuai',
      ip_address: req.ip,
    });
    res.status(403).json({
      error: 'Token aktivasi awal (BOOTSTRAP_TOKEN) tidak valid.',
    });
    return;
  }

  const username = String(req.body?.username || '').trim();
  const fullName = String(req.body?.full_name || '').trim();
  const password = String(req.body?.password || '');
  const email = req.body?.email ? String(req.body.email).trim() : null;
  const nip = req.body?.nip ? String(req.body.nip).trim() : null;

  if (username.length < 4 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
    res.status(400).json({ error: 'Username minimal 4 karakter (huruf, angka, titik, atau garis bawah).' });
    return;
  }
  if (fullName.length < 3) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi minimal 3 karakter.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Kata sandi Super Admin minimal 8 karakter.' });
    return;
  }

  const roleRow = db.prepare("SELECT id FROM roles WHERE code = 'super_admin'").get() as { id: number } | undefined;
  if (!roleRow) {
    res.status(500).json({ error: 'Referensi peran Super Admin tidak ditemukan.' });
    return;
  }

  const passwordHash = hashPassword(password);
  const info = db
    .prepare(
      `INSERT INTO users (role_id, username, full_name, nip, email, password_hash, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    )
    .run(roleRow.id, username, fullName, nip, email, passwordHash);

  const userId = Number(info.lastInsertRowid);
  const token = createAuthToken(userId, 'super_admin');
  const user = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.nip, u.email, u.phone, u.photo_path, r.code AS role
       FROM users u INNER JOIN roles r ON r.id = u.role_id WHERE u.id = ?`
    )
    .get(userId) as Record<string, unknown>;

  writeAuditLog({
    user: {
      id: userId,
      username,
      full_name: fullName,
      nip,
      email,
      phone: null,
      photo_path: null,
      role: 'super_admin',
    },
    activity_type: 'Aktivasi Super Admin',
    entity_type: 'users',
    entity_id: userId,
    summary: `Akun Super Admin awal '${username}' diaktifkan`,
    ip_address: req.ip,
  });

  res.status(201).json({ token, user });
});

// Login resmi
authAndMasterRouter.post('/auth/login', (req, res) => {
  const db = getDb();
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!username || !password) {
    res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
    return;
  }

  const rateCheck = loginRateLimiter.check(req.ip, username);
  if (!rateCheck.allowed) {
    const minutes = Math.max(1, Math.ceil(rateCheck.retryAfterSec / 60));
    res.status(429).json({
      error: `Terlalu banyak percobaan masuk gagal. Silakan coba lagi dalam ${minutes} menit.`,
    });
    return;
  }

  const row = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.nip, u.email, u.phone, u.photo_path, u.password_hash, u.is_active, r.code AS role
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       WHERE u.username = ?`
    )
    .get(username) as
    | {
        id: number;
        username: string;
        full_name: string;
        nip: string | null;
        email: string | null;
        phone: string | null;
        photo_path: string | null;
        password_hash: string;
        is_active: number;
        role: string;
      }
    | undefined;

  if (!row || !row.is_active || !verifyPassword(password, row.password_hash)) {
    const failRes = loginRateLimiter.recordFailure(req.ip, username);
    if (failRes.blocked) {
      res.status(429).json({
        error: 'Terlalu banyak percobaan masuk gagal. Akun/sesi dikunci sementara selama 15 menit.',
      });
      return;
    }
    res.status(401).json({
      error: `Username atau kata sandi tidak sesuai, atau akun tidak aktif. (Sisa percobaan: ${failRes.remainingAttempts})`,
    });
    return;
  }

  if (!(ALLOWED_ROLES as readonly string[]).includes(row.role)) {
    res.status(403).json({ error: 'Peran akun tidak valid.' });
    return;
  }

  loginRateLimiter.reset(req.ip, username);
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(row.id);
  const role = row.role as (typeof ALLOWED_ROLES)[number];
  const token = createAuthToken(row.id, role);
  const user = {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    nip: row.nip,
    email: row.email,
    phone: row.phone,
    photo_path: row.photo_path ?? null,
    role,
  };

  writeAuditLog({
    user,
    activity_type: 'Login',
    entity_type: 'users',
    entity_id: row.id,
    summary: `Login pengguna '${row.username}' (${role})`,
    ip_address: req.ip,
  });

  res.json({ token, user });
});

authAndMasterRouter.post('/auth/change-password', requireAuth(), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: 'Kata sandi saat ini dan kata sandi baru wajib diisi.' });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
    return;
  }
  if (currentPassword === newPassword) {
    res.status(400).json({ error: 'Kata sandi baru harus berbeda dari kata sandi saat ini.' });
    return;
  }

  const row = db
    .prepare('SELECT id, username, password_hash FROM users WHERE id = ? AND is_active = 1')
    .get(req.user!.id) as { id: number; username: string; password_hash: string } | undefined;

  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(401).json({ error: 'Kata sandi saat ini tidak sesuai.' });
    return;
  }

  const nextHash = hashPassword(newPassword);
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(nextHash, row.id);

  writeAuditLog({
    user: req.user,
    activity_type: 'Ubah Kata Sandi',
    entity_type: 'users',
    entity_id: row.id,
    summary: `Pengguna '${row.username}' memperbarui kata sandi akun secara mandiri`,
    ip_address: req.ip,
  });

  res.json({ ok: true });
});

authAndMasterRouter.post('/auth/logout', requireAuth(), (req: AuthenticatedRequest, res) => {
  writeAuditLog({
    user: req.user,
    activity_type: 'Logout',
    entity_type: 'users',
    entity_id: req.user?.id,
    summary: `Logout pengguna '${req.user?.username}'`,
    ip_address: req.ip,
  });
  res.json({ ok: true });
});

// Manajemen Pengguna (Hanya Super Admin untuk mutasi; Admin dapat membaca daftar teknisi/petugas)
authAndMasterRouter.get('/users', requireAuth(), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.nip, u.email, u.phone, u.photo_path, u.is_active, u.last_login_at, u.created_at,
              r.code AS role, r.name AS role_name
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       ORDER BY u.id ASC`
    )
    .all();
  res.json({ users: rows });
});

authAndMasterRouter.post('/users', requireAuth(['super_admin']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const username = String(req.body?.username || '').trim();
  const fullName = String(req.body?.full_name || '').trim();
  const password = String(req.body?.password || '');
  const roleCode = String(req.body?.role || '').trim();
  const nip = req.body?.nip ? String(req.body.nip).trim() : null;
  const email = req.body?.email ? String(req.body.email).trim() : null;
  const phone = req.body?.phone ? String(req.body.phone).trim() : null;

  if (!(ALLOWED_ROLES as readonly string[]).includes(roleCode)) {
    res.status(400).json({ error: 'Peran tidak valid. Hanya super_admin, admin, atau teknisi yang diizinkan.' });
    return;
  }
  if (username.length < 4 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
    res.status(400).json({ error: 'Username minimal 4 karakter (huruf, angka, titik, atau garis bawah).' });
    return;
  }
  if (fullName.length < 3) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi minimal 3 karakter.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Kata sandi wajib minimal 8 karakter.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    res.status(409).json({ error: `Username '${username}' sudah digunakan.` });
    return;
  }

  const roleRow = db.prepare('SELECT id FROM roles WHERE code = ?').get(roleCode) as { id: number };
  const info = db
    .prepare(
      `INSERT INTO users (role_id, username, full_name, nip, email, phone, password_hash, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(roleRow.id, username, fullName, nip, email, phone, hashPassword(password), req.user!.id);

  const newId = Number(info.lastInsertRowid);
  writeAuditLog({
    user: req.user,
    activity_type: 'Tambah Pengguna',
    entity_type: 'users',
    entity_id: newId,
    summary: `Membuat akun '${username}' dengan peran ${roleCode}`,
    ip_address: req.ip,
  });

  res.status(201).json({ id: newId });
});

authAndMasterRouter.patch('/users/:id', requireAuth(['super_admin']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    res.status(400).json({ error: 'ID pengguna tidak valid.' });
    return;
  }

  const existing = db.prepare('SELECT id, username FROM users WHERE id = ?').get(targetId) as
    | { id: number; username: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const fullName = String(req.body?.full_name || '').trim();
  const roleCode = String(req.body?.role || '').trim();
  const isActive = req.body?.is_active === 0 || req.body?.is_active === false ? 0 : 1;
  const nip = req.body?.nip ? String(req.body.nip).trim() : null;
  const email = req.body?.email ? String(req.body.email).trim() : null;
  const phone = req.body?.phone ? String(req.body.phone).trim() : null;
  const newPassword = req.body?.password ? String(req.body.password) : '';

  if (!(ALLOWED_ROLES as readonly string[]).includes(roleCode)) {
    res.status(400).json({ error: 'Peran pengguna tidak valid.' });
    return;
  }
  if (fullName.length < 3) {
    res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
    return;
  }
  if (targetId === req.user!.id && isActive === 0) {
    res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' });
    return;
  }

  const roleRow = db.prepare('SELECT id FROM roles WHERE code = ?').get(roleCode) as { id: number };
  db.prepare(
    `UPDATE users SET role_id = ?, full_name = ?, nip = ?, email = ?, phone = ?, is_active = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(roleRow.id, fullName, nip, email, phone, isActive, targetId);

  if (newPassword) {
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), targetId);
  }

  writeAuditLog({
    user: req.user,
    activity_type: 'Ubah Pengguna',
    entity_type: 'users',
    entity_id: targetId,
    summary: `Memperbarui akun '${existing.username}' (peran: ${roleCode}, aktif: ${isActive})`,
    ip_address: req.ip,
  });

  res.json({ ok: true });
});

authAndMasterRouter.post(
  '/users/:id/photo',
  requireAuth(),
  avatarUpload.single('file'),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'ID pengguna tidak valid.' });
      return;
    }

    if (req.user!.role !== 'super_admin' && req.user!.id !== targetId) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(403).json({ error: 'Hanya Super Admin atau pemilik akun yang dapat mengubah foto pengguna.' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Berkas foto pengguna tidak ditemukan.' });
      return;
    }

    const magic = inspectUploadedFileMagic(req.file.path, req.file.originalname, 'photo');
    if (!magic.valid) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(400).json({ error: magic.error });
      return;
    }

    const existing = db.prepare('SELECT id, username, photo_path FROM users WHERE id = ?').get(targetId) as
      | { id: number; username: string; photo_path: string | null }
      | undefined;
    if (!existing) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    const finalFilename = `avatar-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${magic.ext}`;
    const finalPath = path.resolve(STORAGE_PHOTOS_DIR, finalFilename);
    fs.renameSync(req.file.path, finalPath);

    const relativePath = `/api/files/photos/${finalFilename}`;
    db.prepare("UPDATE users SET photo_path = ?, updated_at = datetime('now') WHERE id = ?").run(
      relativePath,
      targetId
    );

    if (existing.photo_path && existing.photo_path.startsWith('/api/files/photos/')) {
      const oldName = path.basename(existing.photo_path);
      const oldResolved = path.resolve(STORAGE_PHOTOS_DIR, oldName);
      if (oldResolved.startsWith(STORAGE_PHOTOS_DIR + path.sep) && fs.existsSync(oldResolved)) {
        try {
          fs.unlinkSync(oldResolved);
        } catch {
          // ignore cleanup failure
        }
      }
    }

    writeAuditLog({
      user: req.user,
      activity_type: 'Unggah Foto Profil',
      entity_type: 'users',
      entity_id: targetId,
      summary: `Memperbarui foto profil akun '${existing.username}'`,
      ip_address: req.ip,
    });

    res.status(201).json({ photo_path: relativePath });
  }
);

authAndMasterRouter.delete('/users/:id/photo', requireAuth(['super_admin']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    res.status(400).json({ error: 'ID pengguna tidak valid.' });
    return;
  }

  const existing = db.prepare('SELECT id, username, photo_path FROM users WHERE id = ?').get(targetId) as
    | { id: number; username: string; photo_path: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  db.prepare("UPDATE users SET photo_path = NULL, updated_at = datetime('now') WHERE id = ?").run(targetId);

  if (existing.photo_path && existing.photo_path.startsWith('/api/files/photos/')) {
    const oldName = path.basename(existing.photo_path);
    const oldResolved = path.resolve(STORAGE_PHOTOS_DIR, oldName);
    if (oldResolved.startsWith(STORAGE_PHOTOS_DIR + path.sep) && fs.existsSync(oldResolved)) {
      try {
        fs.unlinkSync(oldResolved);
      } catch {
        // ignore cleanup failure
      }
    }
  }

  writeAuditLog({
    user: req.user,
    activity_type: 'Hapus Foto Profil',
    entity_type: 'users',
    entity_id: targetId,
    summary: `Menghapus foto profil akun '${existing.username}'`,
    ip_address: req.ip,
  });

  res.json({ ok: true });
});

// Referensi Master: 4 Role, 24 Kabupaten/Kota, Instansi, Kategori & Subkategori Fasilitas
authAndMasterRouter.get('/reference', requireAuth(), (_req, res) => {
  const db = getDb();
  const roles = db.prepare('SELECT id, code, name, description FROM roles ORDER BY id ASC').all();
  const districts = db.prepare('SELECT id, code, name, type, capital FROM districts ORDER BY name ASC').all();
  const institutions = db.prepare('SELECT id, code, name, category, notes FROM institutions ORDER BY id ASC').all();
  const categories = db.prepare('SELECT id, code, name, module_key FROM facility_categories ORDER BY id ASC').all();
  const subcategories = db
    .prepare(
      `SELECT fs.id, fs.category_id, fc.code AS category_code, fs.code, fs.name
       FROM facility_subcategories fs
       INNER JOIN facility_categories fc ON fc.id = fs.category_id
       ORDER BY fs.category_id ASC, fs.id ASC`
    )
    .all();
  res.json({ roles, districts, institutions, categories, subcategories });
});

// Master Data Ruas Jalan Nasional (Sumber: BBPJN Sulawesi Selatan)
authAndMasterRouter.get('/road-segments', requireAuth(), (_req, res) => {
  const db = getDb();
  const segments = db
    .prepare(
      `SELECT rs.*, d.name AS district_name, u.full_name AS updated_by_name
       FROM road_segments rs
       LEFT JOIN districts d ON d.id = rs.district_id
       LEFT JOIN users u ON u.id = rs.updated_by
       ORDER BY rs.segment_number ASC`
    )
    .all();

  const imports = db
    .prepare(
      `SELECT rsi.*, u.full_name AS imported_by_name, rss.source_name
       FROM road_segment_imports rsi
       INNER JOIN road_segment_sources rss ON rss.id = rsi.source_id
       INNER JOIN users u ON u.id = rsi.imported_by
       ORDER BY rsi.created_at DESC
       LIMIT 50`
    )
    .all();

  const history = db
    .prepare(
      `SELECT rsh.*, rs.segment_number, rs.segment_name, u.full_name AS changed_by_name
       FROM road_segment_history rsh
       INNER JOIN road_segments rs ON rs.id = rsh.road_segment_id
       LEFT JOIN users u ON u.id = rsh.changed_by
       ORDER BY rsh.changed_at DESC
       LIMIT 100`
    )
    .all();

  res.json({ road_segments: segments, imports, history });
});

// Tambah manual berdasarkan dokumen resmi BBPJN Sulawesi Selatan
authAndMasterRouter.post(
  '/road-segments',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const segmentNumber = String(req.body?.segment_number || '').trim();
    const segmentName = String(req.body?.segment_name || '').trim();
    const districtId = req.body?.district_id ? Number(req.body.district_id) : null;
    const lengthKm =
      req.body?.length_km !== undefined && req.body?.length_km !== null && req.body?.length_km !== ''
        ? Number(req.body.length_km)
        : null;
    const retrievalDate = String(req.body?.retrieval_date || new Date().toISOString().slice(0, 10));
    const dataYear = req.body?.data_year ? Number(req.body.data_year) : new Date().getFullYear();
    const documentNumber = req.body?.source_document_number ? String(req.body.source_document_number).trim() : null;

    if (!segmentNumber || !segmentName) {
      res.status(400).json({ error: 'Nomor ruas dan nama ruas jalan nasional wajib diisi.' });
      return;
    }
    if (lengthKm !== null && (!Number.isFinite(lengthKm) || lengthKm < 0)) {
      res.status(400).json({ error: 'Panjang ruas harus bernilai numerik positif atau dikosongkan.' });
      return;
    }

    const dup = db.prepare('SELECT id FROM road_segments WHERE segment_number = ?').get(segmentNumber);
    if (dup) {
      res.status(409).json({ error: `Nomor ruas '${segmentNumber}' sudah tercatat di daftar ruas jalan nasional.` });
      return;
    }

    const sourceRow = db.prepare('SELECT id FROM road_segment_sources LIMIT 1').get() as { id: number };
    let districtNameRaw: string | null = null;
    if (districtId) {
      const dist = db.prepare('SELECT name FROM districts WHERE id = ?').get(districtId) as { name: string } | undefined;
      districtNameRaw = dist?.name ?? null;
    }

    const info = db
      .prepare(
        `INSERT INTO road_segments (
          segment_number, segment_name, district_id, district_name_raw, length_km,
          start_point, end_point, sta_start, sta_end, geometry_json, admin_notes,
          is_active, source_id, source_name, source_document_number, data_year,
          retrieval_date, verification_status, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        segmentNumber,
        segmentName,
        districtId,
        districtNameRaw,
        lengthKm,
        req.body?.start_point ? String(req.body.start_point).trim() : null,
        req.body?.end_point ? String(req.body.end_point).trim() : null,
        req.body?.sta_start ? String(req.body.sta_start).trim() : null,
        req.body?.sta_end ? String(req.body.sta_end).trim() : null,
        req.body?.geometry_json ? String(req.body.geometry_json).trim() : null,
        req.body?.admin_notes ? String(req.body.admin_notes).trim() : null,
        req.body?.is_active === 0 ? 0 : 1,
        sourceRow.id,
        'BBPJN Sulawesi Selatan',
        documentNumber,
        dataYear,
        retrievalDate,
        req.body?.verification_status || 'Menunggu Verifikasi',
        req.user!.id
      );

    const segId = Number(info.lastInsertRowid);
    db.prepare(
      `INSERT INTO road_segment_history (road_segment_id, change_type, new_data_json, changed_by)
       VALUES (?, 'Impor Awal', ?, ?)`
    ).run(segId, JSON.stringify({ segmentNumber, segmentName, documentNumber }), req.user!.id);

    writeAuditLog({
      user: req.user,
      activity_type: 'Tambah Ruas Jalan Nasional',
      entity_type: 'road_segments',
      entity_id: segId,
      summary: `Menambah ruas jalan nasional '${segmentNumber} - ${segmentName}'`,
      ip_address: req.ip,
    });

    res.status(201).json({ id: segId });
  }
);

// Impor batch dari file ekspor Excel/CSV / Google Spreadsheet Ruas Jalan Nasional Sulsel
authAndMasterRouter.post(
  '/road-segments/import',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const fileName = String(req.body?.file_name || 'ruas_jalan_nasional.csv').trim();
    const documentNumber = req.body?.document_number ? String(req.body.document_number).trim() : null;
    const dataYear = req.body?.data_year ? Number(req.body.data_year) : new Date().getFullYear();
    const retrievalDate = String(req.body?.retrieval_date || new Date().toISOString().slice(0, 10));
    const updateDuplicates = Boolean(req.body?.update_duplicates);

    if (rows.length === 0) {
      res.status(400).json({ error: 'Tidak ada baris data ruas jalan nasional untuk diimpor.' });
      return;
    }

    const sourceRow = db.prepare('SELECT id FROM road_segment_sources LIMIT 1').get() as { id: number };
    const districts = db.prepare('SELECT id, name FROM districts').all() as Array<{ id: number; name: string }>;

    const matchDistrictId = (rawName: string): number | null => {
      if (!rawName) return null;
      const clean = rawName.toLowerCase().replace(/kabupaten|kab\.|kota/g, '').trim();
      for (const d of districts) {
        const dClean = d.name.toLowerCase().replace(/kabupaten|kota/g, '').trim();
        if (d.name.toLowerCase() === rawName.toLowerCase() || (clean && dClean.includes(clean))) {
          return d.id;
        }
      }
      return null;
    };

    const importInfo = db
      .prepare(
        `INSERT INTO road_segment_imports (
          source_id, file_name, document_number, data_year, retrieval_date,
          total_rows, inserted_rows, updated_rows, skipped_rows, imported_by
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?)`
      )
      .run(sourceRow.id, fileName, documentNumber, dataYear, retrievalDate, rows.length, req.user!.id);

    const importId = Number(importInfo.lastInsertRowid);
    let inserted = 0;
    let updated = 0;
    let skipped = 0;

    for (const r of rows) {
      const segNum = String(r.segment_number || '').trim();
      const segName = String(r.segment_name || '').trim();
      if (!segNum || !segName) {
        skipped += 1;
        continue;
      }

      const distRaw = r.district_name_raw ? String(r.district_name_raw).trim() : null;
      const distId = distRaw ? matchDistrictId(distRaw) : null;
      const lengthKm =
        r.length_km !== null && r.length_km !== undefined && r.length_km !== ''
          ? Number(r.length_km)
          : null;

      const existing = db
        .prepare('SELECT * FROM road_segments WHERE segment_number = ?')
        .get(segNum) as Record<string, unknown> | undefined;

      if (existing) {
        if (!updateDuplicates) {
          skipped += 1;
          continue;
        }
        db.prepare(
          `UPDATE road_segments SET
            segment_name = ?, district_id = ?, district_name_raw = ?, length_km = ?,
            start_point = ?, end_point = ?, sta_start = ?, sta_end = ?, geometry_json = ?,
            admin_notes = ?, is_active = ?, import_id = ?, source_document_number = ?,
            data_year = ?, retrieval_date = ?, updated_by = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          segName,
          distId,
          distRaw,
          lengthKm !== null && Number.isFinite(lengthKm) ? lengthKm : null,
          r.start_point ? String(r.start_point) : null,
          r.end_point ? String(r.end_point) : null,
          r.sta_start ? String(r.sta_start) : null,
          r.sta_end ? String(r.sta_end) : null,
          r.geometry_json ? String(r.geometry_json) : null,
          r.admin_notes ? String(r.admin_notes) : null,
          r.is_active === 0 ? 0 : 1,
          importId,
          documentNumber,
          dataYear,
          retrievalDate,
          req.user!.id,
          Number(existing.id)
        );
        db.prepare(
          `INSERT INTO road_segment_history (road_segment_id, change_type, previous_data_json, new_data_json, changed_by)
           VALUES (?, 'Pembaruan Data', ?, ?, ?)`
        ).run(Number(existing.id), JSON.stringify(existing), JSON.stringify(r), req.user!.id);
        updated += 1;
      } else {
        const resIns = db
          .prepare(
            `INSERT INTO road_segments (
              segment_number, segment_name, district_id, district_name_raw, length_km,
              start_point, end_point, sta_start, sta_end, geometry_json, admin_notes,
              is_active, source_id, import_id, source_name, source_document_number,
              data_year, retrieval_date, verification_status, updated_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu Verifikasi', ?)`
          )
          .run(
            segNum,
            segName,
            distId,
            distRaw,
            lengthKm !== null && Number.isFinite(lengthKm) ? lengthKm : null,
            r.start_point ? String(r.start_point) : null,
            r.end_point ? String(r.end_point) : null,
            r.sta_start ? String(r.sta_start) : null,
            r.sta_end ? String(r.sta_end) : null,
            r.geometry_json ? String(r.geometry_json) : null,
            r.admin_notes ? String(r.admin_notes) : null,
            r.is_active === 0 ? 0 : 1,
            sourceRow.id,
            importId,
            'BBPJN Sulawesi Selatan',
            documentNumber,
            dataYear,
            retrievalDate,
            req.user!.id
          );
        const segId = Number(resIns.lastInsertRowid);
        db.prepare(
          `INSERT INTO road_segment_history (road_segment_id, change_type, new_data_json, changed_by)
           VALUES (?, 'Impor Awal', ?, ?)`
        ).run(segId, JSON.stringify(r), req.user!.id);
        inserted += 1;
      }
    }

    db.prepare(
      'UPDATE road_segment_imports SET inserted_rows = ?, updated_rows = ?, skipped_rows = ? WHERE id = ?'
    ).run(inserted, updated, skipped, importId);

    writeAuditLog({
      user: req.user,
      activity_type: 'Impor Ruas Jalan Nasional',
      entity_type: 'road_segment_imports',
      entity_id: importId,
      summary: `Impor ruas jalan '${fileName}': ${inserted} ditambah, ${updated} diperbarui, ${skipped} dilewati`,
      ip_address: req.ip,
    });

    res.status(201).json({ importId, inserted, updated, skipped });
  }
);

authAndMasterRouter.patch(
  '/road-segments/:id',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM road_segments WHERE id = ?').get(id) as
      | Record<string, string | number | null>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Ruas jalan tidak ditemukan.' });
      return;
    }

    const segmentName = String(req.body?.segment_name || existing.segment_name).trim();
    const verificationStatus = String(req.body?.verification_status || existing.verification_status);
    const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : Number(existing.is_active);
    const lengthKm =
      req.body?.length_km !== undefined && req.body?.length_km !== '' && req.body?.length_km !== null
        ? Number(req.body.length_km)
        : (existing.length_km as number | null);

    db.prepare(
      `UPDATE road_segments SET
        segment_name = ?, district_id = ?, length_km = ?, start_point = ?, end_point = ?,
        sta_start = ?, sta_end = ?, geometry_json = ?, admin_notes = ?, is_active = ?,
        verification_status = ?, updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      segmentName,
      req.body?.district_id !== undefined ? (req.body.district_id ? Number(req.body.district_id) : null) : existing.district_id,
      lengthKm,
      req.body?.start_point !== undefined ? (req.body.start_point ? String(req.body.start_point) : null) : existing.start_point,
      req.body?.end_point !== undefined ? (req.body.end_point ? String(req.body.end_point) : null) : existing.end_point,
      req.body?.sta_start !== undefined ? (req.body.sta_start ? String(req.body.sta_start) : null) : existing.sta_start,
      req.body?.sta_end !== undefined ? (req.body.sta_end ? String(req.body.sta_end) : null) : existing.sta_end,
      req.body?.geometry_json !== undefined ? (req.body.geometry_json ? String(req.body.geometry_json) : null) : existing.geometry_json,
      req.body?.admin_notes !== undefined ? (req.body.admin_notes ? String(req.body.admin_notes) : null) : existing.admin_notes,
      isActive,
      verificationStatus,
      req.user!.id,
      id
    );

    db.prepare(
      `INSERT INTO road_segment_history (road_segment_id, change_type, previous_data_json, new_data_json, changed_by)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      id,
      verificationStatus !== existing.verification_status ? 'Verifikasi' : 'Pembaruan Data',
      JSON.stringify(existing),
      JSON.stringify(req.body),
      req.user!.id
    );

    writeAuditLog({
      user: req.user,
      activity_type: 'Perbarui Ruas Jalan Nasional',
      entity_type: 'road_segments',
      entity_id: id,
      summary: `Memperbarui ruas '${existing.segment_number}' (${verificationStatus})`,
      ip_address: req.ip,
    });

    res.json({ ok: true });
  }
);

authAndMasterRouter.post(
  '/road-segments/import-gis',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const corridors = Array.isArray(req.body?.corridors) ? req.body.corridors : [];
    const fileName = String(req.body?.file_name || 'koridor_gis.geojson').trim();

    if (corridors.length === 0) {
      res.status(400).json({ error: 'Tidak ada geometri koridor jalan untuk diterapkan.' });
      return;
    }

    const allSegments = db
      .prepare('SELECT id, segment_number, segment_name, geometry_json FROM road_segments')
      .all() as Array<{
      id: number;
      segment_number: string;
      segment_name: string;
      geometry_json: string | null;
    }>;

    const byNumber = new Map<string, typeof allSegments[number]>();
    const byName = new Map<string, typeof allSegments[number]>();
    for (const s of allSegments) {
      byNumber.set(s.segment_number.trim().toUpperCase(), s);
      byName.set(s.segment_name.trim().toUpperCase(), s);
    }

    const updateStmt = db.prepare(
      "UPDATE road_segments SET geometry_json = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?"
    );
    const histStmt = db.prepare(
      `INSERT INTO road_segment_history (road_segment_id, change_type, previous_data_json, new_data_json, changed_by)
       VALUES (?, 'Impor GIS', ?, ?, ?)`
    );

    let updated = 0;
    let unmatched = 0;
    const unmatchedNames: string[] = [];

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const item of corridors) {
        const segNum = item?.segment_number ? String(item.segment_number).trim().toUpperCase() : '';
        const segName = item?.segment_name ? String(item.segment_name).trim().toUpperCase() : '';
        const geomJson = item?.geometry_json ? String(item.geometry_json).trim() : '';

        if (!geomJson) {
          unmatched += 1;
          continue;
        }

        const target =
          (segNum ? byNumber.get(segNum) : undefined) ||
          (segName ? byName.get(segName) : undefined);

        if (!target) {
          unmatched += 1;
          unmatchedNames.push(segNum || segName || 'Koridor tanpa nomor');
          continue;
        }

        updateStmt.run(geomJson, req.user!.id, target.id);
        histStmt.run(
          target.id,
          JSON.stringify({ geometry_json: target.geometry_json ? '[tersedia]' : null }),
          JSON.stringify({ file_name: fileName, source: 'GIS' }),
          req.user!.id
        );
        updated += 1;
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    writeAuditLog({
      user: req.user,
      activity_type: 'Impor Geometri GIS Ruas',
      entity_type: 'road_segments',
      summary: `Impor GIS '${fileName}': ${updated} koridor ruas diperbarui, ${unmatched} tidak cocok`,
      ip_address: req.ip,
    });

    res.json({ updated, unmatched, unmatchedNames: unmatchedNames.slice(0, 15) });
  }
);
