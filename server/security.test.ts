import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { Request } from 'express';
import {
  consumeFileDownloadToken,
  createFileDownloadToken,
  extractTokenFromReq,
  FILE_TOKEN_MAX_TTL_SECONDS,
  resolveSessionSecret,
  verifyBootstrapToken,
} from './auth';
import { detectFileMagicFromBuffer, sanitizeDownloadFilename } from './fileValidation';
import { isLargeJsonRoute, parseTrustProxy } from './securityConfig';

function createMemoryAuthDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE roles (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE);
    INSERT INTO roles (id, code) VALUES (1, 'super_admin'), (2, 'admin');
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      role_id INTEGER NOT NULL,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      nip TEXT,
      email TEXT,
      phone TEXT,
      photo_path TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    );
    INSERT INTO users (id, role_id, username, full_name, is_active)
    VALUES (1, 1, 'superadmin', 'Super Admin Uji', 1);
    CREATE TABLE file_download_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      target_path TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );
  `);
  return db;
}

test('resolveSessionSecret enforces >= 32 chars in production and warns in dev', () => {
  assert.throws(
    () => resolveSessionSecret({ NODE_ENV: 'production', SESSION_SECRET: '' }),
    /SESSION_SECRET wajib diisi minimal 32 karakter/
  );
  assert.throws(
    () => resolveSessionSecret({ NODE_ENV: 'production', SESSION_SECRET: 'terlalu-pendek-123' }),
    /SESSION_SECRET wajib diisi minimal 32 karakter/
  );

  const validProdSecret = 'a'.repeat(32);
  assert.equal(
    resolveSessionSecret({ NODE_ENV: 'production', SESSION_SECRET: validProdSecret }),
    validProdSecret
  );

  const warnings: string[] = [];
  const devRandom = resolveSessionSecret(
    { NODE_ENV: 'development' },
    { warn: (msg) => warnings.push(msg) }
  );
  assert.equal(warnings.length, 1);
  assert.ok(devRandom.length >= 32);
});

test('verifyBootstrapToken validates BOOTSTRAP_TOKEN configuration and constant-time match', () => {
  assert.deepEqual(verifyBootstrapToken('anything', {}), {
    configured: false,
    valid: false,
  });
  assert.deepEqual(verifyBootstrapToken('', { BOOTSTRAP_TOKEN: 'rahasia-bptd-2026' }), {
    configured: true,
    valid: false,
  });
  assert.deepEqual(verifyBootstrapToken('salah', { BOOTSTRAP_TOKEN: 'rahasia-bptd-2026' }), {
    configured: true,
    valid: false,
  });
  assert.deepEqual(
    verifyBootstrapToken('rahasia-bptd-2026', { BOOTSTRAP_TOKEN: 'rahasia-bptd-2026' }),
    { configured: true, valid: true }
  );
});

test('extractTokenFromReq accepts Bearer header and rejects ?token= query string', () => {
  const bearerReq = {
    headers: { authorization: 'Bearer abc.def' },
    query: {},
  } as unknown as Request;
  assert.equal(extractTokenFromReq(bearerReq), 'abc.def');

  const queryOnlyReq = {
    headers: {},
    query: { token: 'leaked-query-token' },
  } as unknown as Request;
  assert.equal(extractTokenFromReq(queryOnlyReq), null);
});

test('single-use 60s file download tokens enforce exact path, single use, and expiry', () => {
  const db = createMemoryAuthDb();
  const t0 = 1_700_000_000_000;

  // Clamps TTL to max 60 seconds even if caller asks for longer
  const issued = createFileDownloadToken(1, '/api/files/photos/uji.jpg', 300, db, t0);
  assert.equal(issued.expiresIn, FILE_TOKEN_MAX_TTL_SECONDS);

  // Wrong target path must fail without consuming valid token
  const wrongPath = consumeFileDownloadToken(issued.token, '/api/files/photos/lain.jpg', db, t0 + 1000);
  assert.equal(wrongPath, null);

  // Exact target path succeeds once
  const validUser = consumeFileDownloadToken(issued.token, '/api/files/photos/uji.jpg', db, t0 + 5000);
  assert.ok(validUser);
  assert.equal(validUser.username, 'superadmin');

  // Replay of already-used token fails
  const replay = consumeFileDownloadToken(issued.token, '/api/files/photos/uji.jpg', db, t0 + 6000);
  assert.equal(replay, null);

  // Expired (> 60s) token fails
  const expiredIssued = createFileDownloadToken(1, '/api/files/documents/dok.pdf', 60, db, t0);
  const expiredUse = consumeFileDownloadToken(
    expiredIssued.token,
    '/api/files/documents/dok.pdf',
    db,
    t0 + 61_000
  );
  assert.equal(expiredUse, null);
});

test('detectFileMagicFromBuffer verifies authentic magic bytes and blocks spoofed files', () => {
  // Valid JPEG, PNG, WebP
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x20, 0, 0, 0]), Buffer.from('WEBP')]);

  assert.deepEqual(detectFileMagicFromBuffer(jpg, 'foto.jpg', 'photo'), {
    valid: true,
    mime: 'image/jpeg',
    ext: '.jpg',
  });
  assert.deepEqual(detectFileMagicFromBuffer(png, 'foto.png', 'photo'), {
    valid: true,
    mime: 'image/png',
    ext: '.png',
  });
  assert.deepEqual(detectFileMagicFromBuffer(webp, 'foto.webp', 'photo'), {
    valid: true,
    mime: 'image/webp',
    ext: '.webp',
  });

  // Spoofed photo containing HTML/XSS payload
  const fakePhoto = Buffer.from('<script>alert(1)</script>', 'utf8');
  assert.equal(detectFileMagicFromBuffer(fakePhoto, 'fake.jpg', 'photo').valid, false);

  // Valid PDF
  const pdf = Buffer.from('%PDF-1.7\n1 0 obj', 'ascii');
  assert.deepEqual(detectFileMagicFromBuffer(pdf, 'laporan.pdf', 'document'), {
    valid: true,
    mime: 'application/pdf',
    ext: '.pdf',
  });

  // Valid XLSX and DOCX ZIP containers
  const fakeXlsx = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from('[Content_Types].xml xl/workbook.xml', 'utf8'),
  ]);
  assert.deepEqual(detectFileMagicFromBuffer(fakeXlsx, 'data.xlsx', 'document'), {
    valid: true,
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ext: '.xlsx',
  });

  const fakeDocx = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from('[Content_Types].xml word/document.xml', 'utf8'),
  ]);
  assert.deepEqual(detectFileMagicFromBuffer(fakeDocx, 'surat.docx', 'document'), {
    valid: true,
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ext: '.docx',
  });

  // Plain ZIP disguised as .xlsx without xl/ structure must fail
  const plainZip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('payload.exe')]);
  assert.equal(detectFileMagicFromBuffer(plainZip, 'evil.xlsx', 'document').valid, false);

  // Valid CSV vs disguised HTML/binary .csv
  const validCsv = Buffer.from('kode,nama\nA1,Rambu Peringatan\n', 'utf8');
  assert.deepEqual(detectFileMagicFromBuffer(validCsv, 'data.csv', 'document'), {
    valid: true,
    mime: 'text/csv',
    ext: '.csv',
  });
  const htmlAsCsv = Buffer.from('<html><body><script>alert(1)</script></body></html>', 'utf8');
  assert.equal(detectFileMagicFromBuffer(htmlAsCsv, 'xss.csv', 'document').valid, false);
  const exeAsCsv = Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1');
  assert.equal(detectFileMagicFromBuffer(exeAsCsv, 'bin.csv', 'document').valid, false);
});

test('sanitizeDownloadFilename, parseTrustProxy, and isLargeJsonRoute behave securely', () => {
  assert.equal(sanitizeDownloadFilename('../../etc/passwd"\r\n.pdf'), 'passwd___.pdf');
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('true'), true);
  assert.equal(parseTrustProxy('1'), 1);
  assert.equal(parseTrustProxy('loopback'), 'loopback');

  assert.equal(isLargeJsonRoute('POST', '/api/facilities/import'), true);
  assert.equal(isLargeJsonRoute('POST', '/api/road-segments/import-gis'), true);
  assert.equal(isLargeJsonRoute('POST', '/api/backups/restore'), true);
  assert.equal(isLargeJsonRoute('GET', '/api/facilities/import'), false);
  assert.equal(isLargeJsonRoute('POST', '/api/auth/login'), false);
  assert.equal(isLargeJsonRoute('POST', '/api/facilities'), false);
});
