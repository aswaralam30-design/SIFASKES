import fs from 'node:fs';
import path from 'node:path';

export type UploadKind = 'photo' | 'document';

export interface MagicValidationSuccess {
  valid: true;
  mime: string;
  ext: '.jpg' | '.png' | '.webp' | '.pdf' | '.xlsx' | '.docx' | '.csv';
}

export interface MagicValidationFailure {
  valid: false;
  error: string;
}

export type MagicValidationResult = MagicValidationSuccess | MagicValidationFailure;

const JPEG_PREFIX = Buffer.from([0xff, 0xd8, 0xff]);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const RIFF_SIGNATURE = Buffer.from('RIFF', 'ascii');
const WEBP_SIGNATURE = Buffer.from('WEBP', 'ascii');
const PDF_SIGNATURE = Buffer.from('%PDF-', 'ascii');
const ZIP_LOCAL_HEADER = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const OOXML_CONTENT_TYPES = Buffer.from('[Content_Types].xml', 'utf8');
const OOXML_XL_DIR = Buffer.from('xl/', 'utf8');
const OOXML_WORD_DIR = Buffer.from('word/', 'utf8');

function startsWithAt(buf: Buffer, sig: Buffer, offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  return buf.subarray(offset, offset + sig.length).equals(sig);
}

function isLikelySafeCsv(buf: Buffer, originalName: string): boolean {
  if (buf.length === 0) return false;
  if (path.extname(originalName).toLowerCase() !== '.csv') return false;

  // Tolak magic bytes biner yang dikenal agar file biner yang diganti nama .csv ditolak
  if (
    startsWithAt(buf, JPEG_PREFIX) ||
    startsWithAt(buf, PNG_SIGNATURE) ||
    startsWithAt(buf, PDF_SIGNATURE) ||
    startsWithAt(buf, ZIP_LOCAL_HEADER) ||
    (startsWithAt(buf, RIFF_SIGNATURE, 0) && startsWithAt(buf, WEBP_SIGNATURE, 8)) ||
    startsWithAt(buf, Buffer.from('MZ', 'ascii')) ||
    startsWithAt(buf, Buffer.from([0x7f, 0x45, 0x4c, 0x46])) ||
    startsWithAt(buf, Buffer.from('GIF8', 'ascii'))
  ) {
    return false;
  }

  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b === 0x00) return false;
    if ((b < 0x09) || b === 0x0b || b === 0x0c || (b >= 0x0e && b < 0x20)) {
      return false;
    }
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return false;
  }

  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return false;

  const sample = trimmed.slice(0, 2048).toLowerCase();
  if (
    sample.startsWith('<!doctype') ||
    sample.startsWith('<html') ||
    sample.includes('<script') ||
    sample.startsWith('<svg') ||
    sample.startsWith('<?php')
  ) {
    return false;
  }

  return true;
}

export function detectFileMagicFromBuffer(
  buf: Buffer,
  originalName: string,
  kind: UploadKind
): MagicValidationResult {
  if (!buf || buf.length === 0) {
    return { valid: false, error: 'Berkas kosong atau tidak dapat dibaca.' };
  }

  if (kind === 'photo') {
    if (startsWithAt(buf, JPEG_PREFIX)) {
      return { valid: true, mime: 'image/jpeg', ext: '.jpg' };
    }
    if (startsWithAt(buf, PNG_SIGNATURE)) {
      return { valid: true, mime: 'image/png', ext: '.png' };
    }
    if (startsWithAt(buf, RIFF_SIGNATURE, 0) && startsWithAt(buf, WEBP_SIGNATURE, 8)) {
      return { valid: true, mime: 'image/webp', ext: '.webp' };
    }
    return {
      valid: false,
      error: 'Isi berkas foto tidak valid. Hanya berkas JPEG, PNG, atau WebP asli yang diizinkan.',
    };
  }

  // Document validation
  if (startsWithAt(buf, PDF_SIGNATURE)) {
    return { valid: true, mime: 'application/pdf', ext: '.pdf' };
  }

  if (startsWithAt(buf, ZIP_LOCAL_HEADER)) {
    const hasContentTypes = buf.includes(OOXML_CONTENT_TYPES);
    const hasXl = buf.includes(OOXML_XL_DIR);
    const hasWord = buf.includes(OOXML_WORD_DIR);
    const clientExt = path.extname(originalName).toLowerCase();

    if (hasContentTypes && hasXl && clientExt !== '.docx') {
      return {
        valid: true,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ext: '.xlsx',
      };
    }
    if (hasContentTypes && hasWord && clientExt !== '.xlsx') {
      return {
        valid: true,
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ext: '.docx',
      };
    }
    return {
      valid: false,
      error: 'Arsip ZIP bukan dokumen XLSX atau DOCX yang valid.',
    };
  }

  if (isLikelySafeCsv(buf, originalName)) {
    return { valid: true, mime: 'text/csv', ext: '.csv' };
  }

  return {
    valid: false,
    error: 'Isi berkas dokumen tidak sesuai format yang diizinkan (PDF, XLSX, DOCX, atau CSV).',
  };
}

export function inspectUploadedFileMagic(
  filePath: string,
  originalName: string,
  kind: UploadKind
): MagicValidationResult {
  try {
    const buf = fs.readFileSync(filePath);
    return detectFileMagicFromBuffer(buf, originalName, kind);
  } catch {
    return { valid: false, error: 'Gagal membaca berkas unggahan untuk verifikasi tipe.' };
  }
}

export function detectServeMimeFromFile(
  filePath: string,
  bucket: 'photos' | 'documents'
): string | null {
  try {
    const buf = fs.readFileSync(filePath);
    const ext = path.extname(filePath).toLowerCase() || (bucket === 'documents' ? '.csv' : '.jpg');
    const result = detectFileMagicFromBuffer(
      buf,
      `file${ext}`,
      bucket === 'photos' ? 'photo' : 'document'
    );
    if (!result.valid) return null;
    return result.mime === 'text/csv' ? 'text/csv; charset=utf-8' : result.mime;
  } catch {
    return null;
  }
}

export function sanitizeDownloadFilename(rawName: string): string {
  const base = path.basename(String(rawName || 'berkas'));
  const cleaned = base
    .replace(/[\r\n\t\0"/\\]/g, '_')
    .replace(/[^\w.\- ()]/g, '_')
    .trim();
  return cleaned || 'berkas';
}
