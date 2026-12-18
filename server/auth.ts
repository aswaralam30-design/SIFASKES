import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { getDb } from './db';
import type { UserRole } from '../src/types';

export const ALLOWED_ROLES: readonly UserRole[] = [
  'super_admin',
  'admin',
  'teknisi',
] as const;

export const FILE_TOKEN_MAX_TTL_SECONDS = 60;

export function resolveSessionSecret(
  env: Record<string, string | undefined> = process.env,
  logger: { warn: (msg: string) => void } = console
): string {
  const isProd = env.NODE_ENV === 'production';
  const rawSecret = typeof env.SESSION_SECRET === 'string' ? env.SESSION_SECRET.trim() : '';

  if (isProd) {
    if (rawSecret.length < 32) {
      throw new Error(
        'KONFIGURASI KEAMANAN TIDAK VALID: Variabel lingkungan SESSION_SECRET wajib diisi minimal 32 karakter pada mode production.'
      );
    }
    return rawSecret;
  }

  if (rawSecret.length >= 32) {
    return rawSecret;
  }

  if (rawSecret.length > 0) {
    logger.warn(
      '[PERINGATAN KEAMANAN] SESSION_SECRET pada mode pengembangan kurang dari 32 karakter; menggunakan kunci acak sementara di memori.'
    );
  } else {
    logger.warn(
      '[PERINGATAN KEAMANAN] SESSION_SECRET belum diatur; menggunakan kunci sesi acak sementara di memori (khusus mode pengembangan).'
    );
  }

  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();

export interface AuthenticatedUser {
  id: number;
  username: string;
  full_name: string;
  nip: string | null;
  email: string | null;
  phone: string | null;
  photo_path: string | null;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function isBootstrapTokenConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const expected = typeof env.BOOTSTRAP_TOKEN === 'string' ? env.BOOTSTRAP_TOKEN.trim() : '';
  return expected.length > 0;
}

export function verifyBootstrapToken(
  submittedToken: unknown,
  env: Record<string, string | undefined> = process.env
): { configured: boolean; valid: boolean } {
  const expected = typeof env.BOOTSTRAP_TOKEN === 'string' ? env.BOOTSTRAP_TOKEN.trim() : '';
  if (!expected) {
    return { configured: false, valid: false };
  }
  const submitted = typeof submittedToken === 'string' ? submittedToken.trim() : '';
  if (!submitted) {
    return { configured: true, valid: false };
  }
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const submittedDigest = crypto.createHash('sha256').update(submitted, 'utf8').digest();
  return {
    configured: true,
    valid: crypto.timingSafeEqual(expectedDigest, submittedDigest),
  };
}

export function createAuthToken(userId: number, role: UserRole): string {
  const payload = {
    uid: userId,
    role,
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12 jam sesi kerja kantor
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): { uid: number; role: UserRole } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      uid: number;
      role: string;
      exp: number;
    };
    if (!parsed || typeof parsed.uid !== 'number' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    if (!(ALLOWED_ROLES as readonly string[]).includes(parsed.role)) return null;
    return { uid: parsed.uid, role: parsed.role as UserRole };
  } catch {
    return null;
  }
}

export function extractTokenFromReq(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const trimmed = authHeader.slice(7).trim();
    return trimmed || null;
  }
  return null;
}

export function loadActiveUserById(
  userId: number,
  db: DatabaseSync = getDb()
): AuthenticatedUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.nip, u.email, u.phone, u.photo_path, u.is_active, r.code AS role
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       WHERE u.id = ? AND u.is_active = 1`
    )
    .get(userId) as (AuthenticatedUser & { is_active: number }) | undefined;

  if (!row) return null;
  if (!(ALLOWED_ROLES as readonly string[]).includes(row.role)) return null;

  return {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    nip: row.nip,
    email: row.email,
    phone: row.phone,
    photo_path: row.photo_path ?? null,
    role: row.role,
  };
}

export function loadUserFromRequest(req: Request): AuthenticatedUser | null {
  const token = extractTokenFromReq(req);
  if (!token) return null;
  const verified = verifyAuthToken(token);
  if (!verified) return null;
  return loadActiveUserById(verified.uid);
}

function hashFileToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function createFileDownloadToken(
  userId: number,
  targetPath: string,
  ttlSeconds = FILE_TOKEN_MAX_TTL_SECONDS,
  db: DatabaseSync = getDb(),
  now = Date.now()
): { token: string; expiresIn: number } {
  const clampedTtl = Math.max(1, Math.min(FILE_TOKEN_MAX_TTL_SECONDS, Math.floor(ttlSeconds)));
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashFileToken(rawToken);
  const expiresAt = now + clampedTtl * 1000;

  db.prepare('DELETE FROM file_download_tokens WHERE expires_at < ? OR used_at IS NOT NULL').run(
    now - 5 * 60 * 1000
  );
  db.prepare(
    `INSERT INTO file_download_tokens (token_hash, user_id, target_path, expires_at, used_at)
     VALUES (?, ?, ?, ?, NULL)`
  ).run(tokenHash, userId, targetPath, expiresAt);

  return { token: rawToken, expiresIn: clampedTtl };
}

export function consumeFileDownloadToken(
  rawToken: string,
  targetPath: string,
  db: DatabaseSync = getDb(),
  now = Date.now()
): AuthenticatedUser | null {
  const cleaned = String(rawToken || '').trim();
  if (!cleaned) return null;
  const tokenHash = hashFileToken(cleaned);

  db.exec('BEGIN IMMEDIATE;');
  let userId: number | null = null;
  try {
    const row = db
      .prepare(
        `SELECT token_hash, user_id, target_path, expires_at, used_at
         FROM file_download_tokens
         WHERE token_hash = ?`
      )
      .get(tokenHash) as
      | {
          token_hash: string;
          user_id: number;
          target_path: string;
          expires_at: number;
          used_at: number | null;
        }
      | undefined;

    if (
      !row ||
      row.used_at !== null ||
      row.expires_at < now ||
      row.target_path !== targetPath
    ) {
      db.exec('ROLLBACK;');
      return null;
    }

    const upd = db
      .prepare(
        `UPDATE file_download_tokens
         SET used_at = ?
         WHERE token_hash = ? AND used_at IS NULL AND expires_at >= ?`
      )
      .run(now, tokenHash, now);

    if (Number(upd.changes) !== 1) {
      db.exec('ROLLBACK;');
      return null;
    }

    userId = Number(row.user_id);
    db.exec('COMMIT;');
  } catch {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    return null;
  }

  if (!userId) return null;
  return loadActiveUserById(userId, db);
}

export function loadFileDownloadUser(
  req: Request,
  expectedTargetPath: string,
  allowedRoles: readonly UserRole[] = ALLOWED_ROLES
): { user: AuthenticatedUser | null; statusCode: 200 | 401 | 403 } {
  const bearerUser = loadUserFromRequest(req);
  if (bearerUser) {
    if (!allowedRoles.includes(bearerUser.role)) {
      return { user: null, statusCode: 403 };
    }
    return { user: bearerUser, statusCode: 200 };
  }

  const ft = typeof req.query.ft === 'string' ? req.query.ft.trim() : '';
  if (!ft) {
    return { user: null, statusCode: 401 };
  }

  const ftUser = consumeFileDownloadToken(ft, expectedTargetPath);
  if (!ftUser) {
    return { user: null, statusCode: 401 };
  }
  if (!allowedRoles.includes(ftUser.role)) {
    return { user: null, statusCode: 403 };
  }
  return { user: ftUser, statusCode: 200 };
}

export function requireAuth(roles: readonly UserRole[] = ALLOWED_ROLES) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = loadUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Autentikasi diperlukan. Silakan masuk kembali.' });
      return;
    }
    if (!roles.includes(user.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk tindakan ini.' });
      return;
    }
    req.user = user;
    next();
  };
}

export function writeAuditLog(params: {
  user?: AuthenticatedUser | null;
  activity_type: string;
  entity_type?: string | null;
  entity_id?: string | number | null;
  summary: string;
  details?: unknown;
  ip_address?: string | null;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_logs (user_id, username, activity_type, entity_type, entity_id, summary, details_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.user?.id ?? null,
    params.user?.username ?? null,
    params.activity_type,
    params.entity_type ?? null,
    params.entity_id !== undefined && params.entity_id !== null ? String(params.entity_id) : null,
    params.summary,
    params.details !== undefined ? JSON.stringify(params.details) : null,
    params.ip_address ?? null
  );
}
